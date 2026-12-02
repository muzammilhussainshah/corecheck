import type {
  CheckDetail,
  CheckSchedule,
  CheckTemplateDetail,
  DefectDetail,
  PlantSaved,
  SaveTemplateDraftInput,
  TemplatePurpose,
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

type Question = NonNullable<SaveTemplateDraftInput['questions']>[number];
type User = { client: ApiClient; id: string };

/**
 * The Milestone 3 acceptance findings (tracker 9–15 and 210), each replayed
 * the way the customer met it.
 */
describe('Milestone 3 acceptance findings', () => {
  let t: TestApp;
  let org: OrganisationFixture;
  let siteId: string;
  let typeId: string;
  let otherTypeId: string;
  let hireId: string;
  let supervisor: User;
  let operative: User;
  let adminId: string;
  let today: string;

  const id = async (url: string, body: object) =>
    ((await org.admin.post(url, body).expect(201)).body as { id: string }).id;

  const QUESTIONS: Question[] = [
    {
      id: 'brakes',
      text: 'Brakes work',
      type: 'pass_fail',
      defectSeverity: 'critical',
      offlineOnFail: true,
      requireComment: 'on_fail',
    },
  ];

  const template = async (
    purpose: TemplatePurpose = 'operational',
    settings: Partial<SaveTemplateDraftInput> = {},
  ) => {
    const created = (
      await org.admin
        .post('/templates', {
          name: `${purpose} ${uid()}`,
          purpose,
          approvalMode: 'automatic',
        })
        .expect(201)
    ).body as CheckTemplateDetail;
    await org.admin
      .put(`/templates/${created.id}/draft`, {
        questions: QUESTIONS,
        ...settings,
      })
      .expect(200);
    await org.admin.post(`/templates/${created.id}/publish`, {}).expect(200);
    return created.id;
  };

  const plant = async (type = typeId) => {
    const created = (
      (
        await org.admin
          .post('/plants', {
            name: `Excavator ${uid()}`,
            plantTypeId: type,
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

  const schedule = async (plantId: string, templateId: string) =>
    (
      (
        await org.admin
          .post('/schedules', {
            name: `Daily ${uid()}`,
            templateId,
            plantIds: [plantId],
            frequency: 'daily',
            startOn: today,
            assigneeUserId: operative.id,
          })
          .expect(201)
      ).body as CheckSchedule[]
    )[0]!;

  const scheduleById = async (scheduleId: string) =>
    (await org.admin.get(`/schedules/${scheduleId}`).expect(200))
      .body as CheckSchedule;

  /** Fails the brakes question on a manual check, taking the plant Offline. */
  const failCheck = async (plantId: string, templateId: string) => {
    const check = (
      await supervisor.client
        .post('/checks', { plantId, templateId, assigneeUserId: operative.id })
        .expect(201)
    ).body as CheckDetail;
    await operative.client
      .put(`/checks/${check.id}/answers`, {
        answers: [{ questionId: 'brakes', value: 'fail', comment: 'Spongy' }],
      })
      .expect(200);
    await operative.client.post(`/checks/${check.id}/submit`).expect(200);
    return (await org.admin.get(`/checks/${check.id}`).expect(200))
      .body as CheckDetail;
  };

  beforeAll(async () => {
    t = await createTestApp();
    const staff = await staffSession(t, await createStaffAccount(t));
    org = await setUpOrganisation(t, staff);
    siteId = await createSite(org.admin);
    typeId = await id('/config/plant-types', { name: `Excavator ${uid()}` });
    otherTypeId = await id('/config/plant-types', { name: `Crane ${uid()}` });
    hireId = await id('/config/plant-companies', {
      kind: 'hire_company',
      name: `Hire ${uid()}`,
    });
    const user = (role: keyof typeof org.roleIds, name: string) =>
      createActiveUser(t, org.admin, {
        firstName: name,
        lastName: role,
        roleId: org.roleIds[role],
        siteIds: [siteId],
      });
    supervisor = await user('supervisor', 'Sue');
    operative = await user('operative', 'Olga');
    adminId = (
      (await org.admin.get('/auth/me').expect(200)).body as {
        user: { id: string };
      }
    ).user.id;
    const [row] = (await t.dataSource.query(
      `select to_char((now() at time zone 'Europe/London')::date, 'YYYY-MM-DD') as today`,
    )) as [{ today: string }];
    today = row.today;
  });
  afterAll(() => t.close());

  it('9: a schedule made while its plant is out of service says so, and its first check appears the moment the plant returns', async () => {
    const templateId = await template();
    const item = await plant();
    await supervisor.client
      .post(`/plants/${item.id}/restrict`, {
        note: 'Left from earlier testing',
      })
      .expect(200);

    const created = await schedule(item.id, templateId);
    expect(created).toMatchObject({ state: 'plant_offline', openCheck: null });

    await supervisor.client
      .post(`/plants/${item.id}/return-to-service`, { note: 'Repaired' })
      .expect(200);
    const resumed = await scheduleById(created.id);
    // No sweep needed: the first check exists straight away, due today.
    expect(resumed).toMatchObject({
      state: 'active',
      nextDueOn: today,
      openCheck: { status: 'due', dueOn: today },
    });
    const check = (
      await org.admin.get(`/checks/${resumed.openCheck!.id}`).expect(200)
    ).body as CheckDetail;
    expect(check.source).toBe('schedule');
    expect(check.assignee.user?.id).toBe(operative.id);
  });

  it('9: a schedule on a plant in service generates its first check at once, sourced from the schedule', async () => {
    const templateId = await template();
    const item = await plant();
    const created = await schedule(item.id, templateId);
    expect(created).toMatchObject({
      state: 'active',
      openCheck: { status: 'due', dueOn: today },
    });
  });

  it('10: a failed check that takes the plant Offline pauses its schedules, even when the plant was already out of service', async () => {
    const templateId = await template();
    const item = await plant();
    const active = await schedule(item.id, templateId);
    expect(active.state).toBe('active');
    await failCheck(item.id, templateId);
    expect(await scheduleById(active.id)).toMatchObject({
      state: 'plant_offline',
      openCheck: null,
    });

    // Already Restricted before the schedule existed, then failed again.
    const other = await plant();
    await supervisor.client
      .post(`/plants/${other.id}/restrict`, { note: 'Off hire' })
      .expect(200);
    const late = await schedule(other.id, templateId);
    await failCheck(other.id, templateId);
    expect((await scheduleById(late.id)).state).toBe('plant_offline');
  });

  it('210: an Admin with organisation-wide access can be assigned checks and schedules at any site', async () => {
    const templateId = await template();
    const item = await plant();
    await supervisor.client
      .post('/checks', {
        plantId: item.id,
        templateId,
        assigneeUserId: adminId,
      })
      .expect(201);
    await org.admin
      .post('/schedules', {
        name: `Admin ${uid()}`,
        templateId,
        plantIds: [item.id],
        frequency: 'weekly',
        startOn: today,
        assigneeUserId: adminId,
      })
      .expect(201);
  });

  it('11: publishing a new version can move only the waiting checks it applies to', async () => {
    const templateId = await template();
    const fits = await plant();
    const misfit = await plant(otherTypeId);
    const fitting = (
      await supervisor.client
        .post('/checks', {
          plantId: fits.id,
          templateId,
          assigneeUserId: operative.id,
        })
        .expect(201)
    ).body as CheckDetail;
    const other = (
      await supervisor.client
        .post('/checks', {
          plantId: misfit.id,
          templateId,
          assigneeUserId: operative.id,
        })
        .expect(201)
    ).body as CheckDetail;

    // Version 2 applies to excavators only.
    await org.admin
      .put(`/templates/${templateId}/draft`, {
        questions: QUESTIONS,
        eligibility: { plantTypeIds: [typeId] },
      })
      .expect(200);
    const detail = (await org.admin.get(`/templates/${templateId}`).expect(200))
      .body as CheckTemplateDetail;
    expect(detail.unstartedChecks).toBe(1);
    await org.admin
      .post(`/templates/${templateId}/publish`, { applyToUnstarted: true })
      .expect(200);

    const moved = (await org.admin.get(`/checks/${fitting.id}`).expect(200))
      .body as CheckDetail;
    const kept = (await org.admin.get(`/checks/${other.id}`).expect(200))
      .body as CheckDetail;
    expect(moved.template.version).toBe(2);
    expect(kept.template.version).toBe(1);
  });

  it('14: saving empty or unchanged corrective work records nothing', async () => {
    const templateId = await template();
    const item = await plant();
    const failed = await failCheck(item.id, templateId);
    const url = `/defects/${failed.defectsRaised[0]!.id}`;
    await supervisor.client
      .post(`${url}/assign`, { assigneeUserId: supervisor.id })
      .expect(200);
    await supervisor.client.post(`${url}/start`).expect(200);
    const recorded = async () =>
      (
        (await supervisor.client.get(url).expect(200)).body as DefectDetail
      ).history.filter((event) => event.action === 'defect.work_recorded')
        .length;

    const empty = await supervisor.client
      .post(`${url}/work`, { correctiveAction: '  ', repairNotes: '' })
      .expect(400);
    expect(empty.body.fieldErrors?.[0]?.field).toBe('correctiveAction');
    expect(await recorded()).toBe(0);
    expect(
      ((await supervisor.client.get(url)).body as DefectDetail).workRecordedAt,
    ).toBeNull();

    await supervisor.client
      .post(`${url}/work`, { correctiveAction: 'Bled the brakes' })
      .expect(200);
    expect(await recorded()).toBe(1);
    // The same again changes nothing and adds no history.
    await supervisor.client
      .post(`${url}/work`, { correctiveAction: 'Bled the brakes ' })
      .expect(200);
    expect(await recorded()).toBe(1);
  });
});
