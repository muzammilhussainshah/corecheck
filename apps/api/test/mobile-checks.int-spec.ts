import type {
  CheckDetail,
  CheckTemplateDetail,
  MobileSyncResponse,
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

/** The mobile app's side of inspections (FRD 12, FRD 21). */
describe('Mobile inspection execution (CHK, MOB)', () => {
  let t: TestApp;
  let org: OrganisationFixture;
  let siteId: string;
  let plantId: string;
  let qrToken: string;
  let templateId: string;
  let supervisor: { client: ApiClient; id: string };
  let operative: { client: ApiClient; id: string };
  let other: { client: ApiClient; id: string };

  const assign = async (assigneeUserId: string) =>
    (
      await supervisor.client
        .post('/checks', { plantId, templateId, assigneeUserId })
        .expect(201)
    ).body as CheckDetail;

  const sync = async (client: ApiClient, ids: string[] = []) =>
    (
      await client
        .get(`/mobile/checks${ids.length ? `?ids=${ids.join(',')}` : ''}`)
        .expect(200)
    ).body as MobileSyncResponse;

  beforeAll(async () => {
    t = await createTestApp();
    const staff = await staffSession(t, await createStaffAccount(t));
    org = await setUpOrganisation(t, staff);
    siteId = await createSite(org.admin);
    const id = async (url: string, body: object) =>
      ((await org.admin.post(url, body).expect(201)).body as { id: string }).id;
    const typeId = await id('/config/plant-types', { name: `Loader ${uid()}` });
    const companyId = await id('/config/plant-companies', {
      kind: 'hire_company',
      name: `Hire ${uid()}`,
    });
    const meterId = await id('/config/meter-types', {
      name: 'Hours',
      unit: 'hrs',
    });
    const created = (
      (
        await org.admin
          .post('/plants', {
            name: 'Loader L-1',
            plantTypeId: typeId,
            ownership: 'hired',
            companyId,
            siteId,
          })
          .expect(201)
      ).body as PlantSaved
    ).plant;
    plantId = created.id;
    await t.dataSource.query(
      `update corecheck.plants set status = 'approved', approved_at = now() where id = $1`,
      [plantId],
    );
    [{ qrToken }] = (await t.dataSource.query(
      'select qr_token as "qrToken" from corecheck.plants where id = $1',
      [plantId],
    )) as [{ qrToken: string }];
    const template = (
      await org.admin
        .post('/templates', {
          name: `Pre-use ${uid()}`,
          purpose: 'operational',
        })
        .expect(201)
    ).body as CheckTemplateDetail;
    templateId = template.id;
    await org.admin
      .put(`/templates/${templateId}/draft`, {
        questions: [
          { id: 'brakes', text: 'Brakes work', type: 'pass_fail' },
          {
            id: 'why',
            text: 'What is wrong?',
            type: 'text',
            showIf: { questionId: 'brakes', when: 'fail', values: [] },
          },
          { id: 'hours', text: 'Hours', type: 'meter', meterTypeId: meterId },
          { id: 'photo', text: 'Photo', type: 'photo', mandatory: false },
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
    supervisor = await user('supervisor', 'Sid');
    operative = await user('operative', 'Ola');
    other = await user('operative', 'Oz');
  });
  afterAll(() => t.close());

  it('downloads the checks the user can work on, in full, with meter units (MOB-003, CHK-001)', async () => {
    const mine = await assign(operative.id);
    const theirs = await assign(other.id);
    const result = await sync(operative.client);
    const ids = result.checks.map((check) => check.id);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
    const downloaded = result.checks.find((check) => check.id === mine.id)!;
    expect(downloaded.questions.map((q) => q.id)).toEqual([
      'brakes',
      'why',
      'hours',
      'photo',
    ]);
    expect(downloaded.capabilities.answer).toBe(true);
    expect(result.meters.find((meter) => meter.name === 'Hours')?.unit).toBe(
      'hrs',
    );
    // Someone else's check stays off the device even if asked for...
    expect(
      (await sync(operative.client, [theirs.id])).checks.map((c) => c.id),
    ).not.toContain(theirs.id);
    // ...but a Supervisor who opened it from a QR code keeps it.
    expect(
      (await sync(supervisor.client, [theirs.id])).checks.map((c) => c.id),
    ).toContain(theirs.id);
  });

  it('finds plant and its open checks from a scanned QR code (PLT-AC-04)', async () => {
    const check = await assign(operative.id);
    const { id } = (
      await operative.client.get(`/plants/qr/${qrToken}`).expect(200)
    ).body as { id: string };
    expect(id).toBe(plantId);
    const list = (
      await operative.client
        .get(`/checks?plantId=${plantId}&view=due`)
        .expect(200)
    ).body as {
      items: Array<{ id: string }>;
    };
    expect(list.items.map((item) => item.id)).toContain(check.id);
  });

  it('keeps the device time of offline answers and lets the newer answer stand (MOB-005)', async () => {
    const check = await assign(operative.id);
    // Two hours on: both answers were made offline in between.
    t.clock.advanceMinutes(120);
    const created = new Date(check.createdAt).getTime();
    const earlier = new Date(created + 10 * 60_000).toISOString();
    const later = new Date(created + 60 * 60_000).toISOString();
    await operative.client
      .put(`/checks/${check.id}/answers`, {
        answers: [{ questionId: 'hours', value: 120, answeredAt: later }],
      })
      .expect(200);
    // An offline answer made earlier, arriving later, does not replace it.
    const after = (
      await supervisor.client
        .put(`/checks/${check.id}/answers`, {
          answers: [{ questionId: 'hours', value: 99, answeredAt: earlier }],
        })
        .expect(200)
    ).body as CheckDetail;
    const hours = after.answers.find((a) => a.questionId === 'hours')!;
    expect(hours).toMatchObject({ value: 120, answeredBy: 'Ola operative' });
    expect(
      Math.abs(
        new Date(hours.answeredAt).getTime() - new Date(later).getTime(),
      ),
    ).toBeLessThan(1000);
    // A time in the future is never recorded.
    const future = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
    const clamped = (
      await operative.client
        .put(`/checks/${check.id}/answers`, {
          answers: [
            { questionId: 'brakes', value: 'pass', answeredAt: future },
          ],
        })
        .expect(200)
    ).body as CheckDetail;
    expect(
      new Date(
        clamped.answers.find((a) => a.questionId === 'brakes')!.answeredAt,
      ).getTime(),
    ).toBeLessThanOrEqual(t.clock.now().getTime() + 1000);
    t.clock.reset();
  });

  it('stores a resent photo once and keeps it with its question (MOB-AC-02)', async () => {
    const check = await assign(operative.id);
    const send = () =>
      operative.client
        .post(`/checks/${check.id}/questions/photo/evidence`)
        .field('clientId', 'device-photo-0001')
        .attach('file', PNG, { filename: 'p.png' })
        .expect(201);
    await send();
    const again = (await send()).body as CheckDetail;
    expect(again.evidence).toHaveLength(1);
    expect(again.evidence[0]).toMatchObject({
      questionId: 'photo',
      uploadedBy: 'Ola operative',
    });
  });

  it('refuses a later submission and drops checks the user can no longer reach (MOB-AC-03, MOB-AC-04)', async () => {
    const check = await assign(operative.id);
    await operative.client
      .put(`/checks/${check.id}/answers`, {
        answers: [
          { questionId: 'brakes', value: 'pass' },
          { questionId: 'hours', value: 150 },
        ],
      })
      .expect(200);
    await supervisor.client.post(`/checks/${check.id}/submit`).expect(200);
    const late = await operative.client
      .post(`/checks/${check.id}/submit`)
      .expect(409);
    expect(late.body.code).toBe('ALREADY_SUBMITTED');
    expect(late.body.message).toMatch(/Sid supervisor/);
    // Submitted work leaves the device's list.
    expect(
      (await sync(operative.client)).checks.map((c) => c.id),
    ).not.toContain(check.id);

    // Access removed: nothing at that site comes down any more.
    const kept = await assign(operative.id);
    expect((await sync(operative.client)).checks.map((c) => c.id)).toContain(
      kept.id,
    );
    const otherSite = await createSite(org.admin);
    await org.admin
      .patch(`/users/${operative.id}`, { siteIds: [otherSite] })
      .expect(200);
    expect((await sync(operative.client, [kept.id])).checks).toEqual([]);
  });
});
