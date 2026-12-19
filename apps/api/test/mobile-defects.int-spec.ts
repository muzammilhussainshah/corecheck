import type {
  CheckDetail,
  CheckTemplateDetail,
  DefectDetail,
  MobileDefectsResponse,
  PlantSaved,
} from '@corecheck/shared';
import {
  type ApiClient,
  createActiveUser,
  createSite,
  createStaffAccount,
  type OrganisationFixture,
  setUpOrganisation,
  staffSession,
  uid,
} from './support/fixtures.js';
import { createTestApp, type TestApp } from './support/test-app.js';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('0000000d49484452000000010000000108060000001f15c489', 'hex'),
  Buffer.from('0000000049454e44ae426082', 'hex'),
]);

type User = { client: ApiClient; id: string };

/** Defect work on the mobile app, offline first (FRD 21, MOB, DFW). */
describe('Mobile offline Defect work (MOB, DFW)', () => {
  let t: TestApp;
  let org: OrganisationFixture;
  let siteId: string;
  let otherSiteId: string;
  let typeId: string;
  let hireId: string;
  let templateId: string;
  let operative: User;
  let manager: User;
  let tech: User;
  let otherTech: User;

  const plant = async () => {
    const created = (
      (
        await org.admin
          .post('/plants', {
            name: `Dumper ${uid()}`,
            plantTypeId: typeId,
            ownership: 'hired',
            companyId: hireId,
            siteId,
          })
          .expect(201)
      ).body as PlantSaved
    ).plant;
    await t.dataSource.query(
      `update corecheck.plants set status = 'approved', approved_at = now() where id = $1`,
      [created.id],
    );
    return created;
  };

  /** A failed check raises a Defect, assigned by the Manager when given. */
  const defectFor = async (assignee?: User): Promise<DefectDetail> => {
    const item = await plant();
    const check = (
      await org.admin
        .post('/checks', { plantId: item.id, templateId, assigneeUserId: operative.id })
        .expect(201)
    ).body as CheckDetail;
    await operative.client
      .put(`/checks/${check.id}/answers`, {
        answers: [{ questionId: 'brakes', value: 'fail', comment: 'Pedal sinks' }],
      })
      .expect(200);
    const submitted = (await operative.client.post(`/checks/${check.id}/submit`).expect(200))
      .body as CheckDetail;
    const id = submitted.defectsRaised[0]!.id;
    if (!assignee) return (await manager.client.get(`/defects/${id}`).expect(200)).body;
    return (
      await manager.client.post(`/defects/${id}/assign`, { assigneeUserId: assignee.id }).expect(200)
    ).body as DefectDetail;
  };

  const download = async (client: ApiClient, ids: string[] = []) =>
    (
      (
        await client
          .get(`/mobile/defects${ids.length ? `?ids=${ids.join(',')}` : ''}`)
          .expect(200)
      ).body as MobileDefectsResponse
    ).defects.map((defect) => defect.id);

  const started = async (user: User, defectId: string, startedAt?: string) =>
    (
      await user.client
        .post(`/defects/${defectId}/start`, startedAt ? { startedAt } : {})
        .expect(200)
    ).body as DefectDetail;

  beforeAll(async () => {
    t = await createTestApp();
    const staff = await staffSession(t, await createStaffAccount(t));
    org = await setUpOrganisation(t, staff);
    siteId = await createSite(org.admin);
    otherSiteId = await createSite(org.admin);
    const id = async (url: string, body: object) =>
      ((await org.admin.post(url, body).expect(201)).body as { id: string }).id;
    typeId = await id('/config/plant-types', { name: `Dumper ${uid()}` });
    hireId = await id('/config/plant-companies', { kind: 'hire_company', name: `Hire ${uid()}` });
    const template = (
      await org.admin
        .post('/templates', { name: `Daily ${uid()}`, purpose: 'operational' })
        .expect(201)
    ).body as CheckTemplateDetail;
    templateId = template.id;
    await org.admin
      .put(`/templates/${templateId}/draft`, {
        questions: [
          {
            id: 'brakes',
            text: 'Brakes work',
            type: 'pass_fail',
            defectSeverity: 'major',
            requireComment: 'on_fail',
          },
        ],
      })
      .expect(200);
    await org.admin.post(`/templates/${templateId}/publish`, {}).expect(200);
    const user = (role: keyof typeof org.roleIds, name: string) =>
      createActiveUser(t, org.admin, {
        firstName: name,
        lastName: role,
        roleId: org.roleIds[role],
        siteIds: [siteId],
      });
    operative = await user('operative', 'Ola');
    manager = await user('manager', 'Mia');
    tech = await user('technician', 'Tia');
    otherTech = await user('technician', 'Tom');
  });
  afterAll(() => t.close());
  afterEach(() => t.clock.reset());

  it('downloads the Defects assigned to the user, and forgets those no longer theirs (MOB-003, MOB-AC-03)', async () => {
    const mine = await defectFor(tech);
    const theirs = await defectFor(otherTech);
    const unassigned = await defectFor();

    const first = await download(tech.client);
    expect(first).toContain(mine.id);
    expect(first).not.toContain(theirs.id);
    expect(first).not.toContain(unassigned.id);
    // Held ids the user cannot work on are not handed back.
    expect(await download(tech.client, [theirs.id, unassigned.id])).not.toContain(theirs.id);
    // Those who assign work keep any open Defect they opened.
    expect(await download(manager.client, [unassigned.id])).toContain(unassigned.id);
    // The full record travels, for work without a signal.
    const full = (
      (await tech.client.get('/mobile/defects').expect(200)).body as MobileDefectsResponse
    ).defects.find((defect) => defect.id === mine.id)!;
    expect(full).toMatchObject({ status: 'open', answerComment: 'Pedal sinks' });

    // Reassigned: gone from the device, even when it asks for it.
    await manager.client
      .post(`/defects/${mine.id}/assign`, { assigneeUserId: otherTech.id })
      .expect(200);
    expect(await download(tech.client, [mine.id])).not.toContain(mine.id);
    expect(await download(otherTech.client)).toEqual(
      expect.arrayContaining([mine.id, theirs.id]),
    );

    // Closed: gone too.
    await t.dataSource.query(
      `update corecheck.defects set status = 'closed', closed_at = now() where id = $1`,
      [theirs.id],
    );
    expect(await download(otherTech.client, [theirs.id])).not.toContain(theirs.id);

    // Site access revoked: enforced the next time the device connects.
    await org.admin.patch(`/users/${otherTech.id}`, { siteIds: [otherSiteId] }).expect(200);
    expect(await download(otherTech.client, [mine.id])).not.toContain(mine.id);
    await otherTech.client.get(`/defects/${mine.id}`).expect(404);
    await org.admin.patch(`/users/${otherTech.id}`, { siteIds: [siteId] }).expect(200);
  });

  it('starts a Defect at the time it was started offline, once (MOB-005, DFW-001)', async () => {
    const defect = await defectFor(tech);
    const raised = new Date(defect.raisedAt).getTime();
    t.clock.advanceMinutes(60);

    await otherTech.client.post(`/defects/${defect.id}/start`, {}).expect(403);
    const offlineAt = new Date(raised + 20 * 60_000).toISOString();
    const first = await started(tech, defect.id, offlineAt);
    expect(first.status).toBe('in_progress');
    expect(first.startedAt).toBe(offlineAt);
    // The reply was lost and the device sends it again: no second start.
    const again = await started(tech, defect.id, offlineAt);
    expect(again.startedAt).toBe(offlineAt);
    const history = (await t.dataSource.query(
      `select count(*)::int as n from corecheck.audit_events
        where action = 'defect.started' and entity_id = $1`,
      [defect.id],
    )) as [{ n: number }];
    expect(history[0].n).toBe(1);

    // A device clock that is wrong is kept within what is possible.
    const early = await defectFor(tech);
    const beforeRaised = new Date(new Date(early.raisedAt).getTime() - 86_400_000).toISOString();
    expect((await started(tech, early.id, beforeRaised)).startedAt).toBe(early.raisedAt);
    const late = await defectFor(tech);
    const future = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const lateStart = await started(tech, late.id, future);
    expect(new Date(lateStart.startedAt!).getTime()).toBeLessThan(new Date(future).getTime());

    await tech.client.post(`/defects/${defect.id}/start`, { startedAt: 'yesterday' }).expect(400);
  });

  it('refuses offline work that would overwrite someone else’s newer work, unless the user chooses theirs (MOB-007)', async () => {
    const defect = await defectFor(tech);
    await started(tech, defect.id);
    t.clock.advanceMinutes(10);
    const work = (body: object, user = tech) => user.client.post(`/defects/${defect.id}/work`, body);

    const firstAt = t.clock.now().toISOString();
    const first = (
      await work({
        correctiveAction: 'Bled the brakes',
        recordedAt: firstAt,
        baseRecordedAt: null,
      }).expect(200)
    ).body as DefectDetail;
    expect(first.workRecordedAt).toBe(firstAt);

    // The Manager changes it online, from what the technician recorded.
    t.clock.advanceMinutes(5);
    const managers = (
      await work(
        { correctiveAction: 'Replaced the master cylinder', baseRecordedAt: firstAt },
        manager,
      ).expect(200)
    ).body as DefectDetail;

    // The technician's offline edit, made from the first version, arrives.
    t.clock.advanceMinutes(5);
    const mine = {
      correctiveAction: 'Bled the brakes twice',
      repairNotes: 'Road tested',
      recordedAt: new Date(t.clock.now().getTime() - 60_000).toISOString(),
      baseRecordedAt: firstAt,
    };
    const refused = await work(mine).expect(409);
    expect(refused.body).toMatchObject({
      code: 'WORK_CONFLICT',
      details: {
        theirs: {
          correctiveAction: 'Replaced the master cylinder',
          repairNotes: null,
          recordedBy: 'Mia manager',
          recordedAt: managers.workRecordedAt,
        },
      },
    });
    expect(
      ((await tech.client.get(`/defects/${defect.id}`).expect(200)).body as DefectDetail)
        .correctiveAction,
    ).toBe('Replaced the master cylinder');

    // Keeping theirs needs no call; keeping the user's is a choice.
    const kept = (await work({ ...mine, force: true }).expect(200)).body as DefectDetail;
    expect(kept).toMatchObject({
      correctiveAction: 'Bled the brakes twice',
      repairNotes: 'Road tested',
      workRecordedAt: mine.recordedAt,
    });

    // The same work sent again changes nothing and raises no conflict.
    await work({ ...mine, baseRecordedAt: firstAt }).expect(200);

    // The user's own newer work from another device is never replaced by
    // an older edit of theirs.
    t.clock.advanceMinutes(5);
    const newer = t.clock.now().toISOString();
    await work({ correctiveAction: 'Final fix', recordedAt: newer, baseRecordedAt: kept.workRecordedAt }).expect(200);
    const stale = (
      await work({
        correctiveAction: 'Old draft',
        recordedAt: new Date(t.clock.now().getTime() - 3 * 60_000).toISOString(),
        baseRecordedAt: kept.workRecordedAt,
      }).expect(200)
    ).body as DefectDetail;
    expect(stale).toMatchObject({ correctiveAction: 'Final fix', workRecordedAt: newer });

    // Web saves carry no base and are unaffected.
    expect(
      ((await work({ correctiveAction: 'Web edit' }, manager).expect(200)).body as DefectDetail)
        .correctiveAction,
    ).toBe('Web edit');
  });

  it('keeps a repair photo sent again after a lost reply only once, within the organisation (MOB-006, DFW-002)', async () => {
    const defect = await defectFor(tech);
    await started(tech, defect.id);
    const send = (clientId?: string) => {
      const request = tech.client
        .post(`/defects/${defect.id}/evidence`)
        .attach('file', PNG, { filename: 'fixed.png' });
      return (clientId ? request.field('clientId', clientId) : request).expect(201);
    };
    const clientId = `photo-${uid()}-${uid()}`;
    await send(clientId);
    const resent = (await send(clientId)).body as DefectDetail;
    expect(resent.evidence).toHaveLength(1);
    // Another photo, or one sent without an id, is new.
    await send(`photo-${uid()}-${uid()}`);
    const plain = (await send()).body as DefectDetail;
    expect(plain.evidence).toHaveLength(3);
    // A malformed id is ignored rather than refusing the photo.
    expect(((await send('../bad')).body as DefectDetail).evidence).toHaveLength(4);

    // Another organisation cannot reach it, even by id.
    const staff = await staffSession(t, await createStaffAccount(t));
    const other = await setUpOrganisation(t, staff);
    expect(await download(other.admin, [defect.id])).toEqual([]);
    await other.admin
      .post(`/defects/${defect.id}/evidence`)
      .attach('file', PNG, { filename: 'x.png' })
      .field('clientId', clientId)
      .expect(404);

    // Someone else cannot add to it.
    await otherTech.client
      .post(`/defects/${defect.id}/evidence`)
      .attach('file', PNG, { filename: 'x.png' })
      .field('clientId', `photo-${uid()}-${uid()}`)
      .expect(403);
  });
});
