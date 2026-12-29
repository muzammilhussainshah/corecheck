import {
  type CheckDetail,
  type CheckTemplateDetail,
  dashboardFigures,
  type DashboardSummary,
  type PlantSaved,
  workloadFigures,
} from '@corecheck/shared';
import {
  type ApiClient,
  createActiveUser,
  createSite,
  createStaffAccount,
  createTeam,
  type OrganisationFixture,
  setUpOrganisation,
  staffSession,
  uid,
} from './support/fixtures.js';
import { createTestApp, type TestApp } from './support/test-app.js';

/** The list API behind each page a figure opens. */
const LISTS: Record<string, string> = {
  '/plant': '/plants',
  '/checks': '/checks',
  '/defects': '/defects',
  '/documents': '/documents',
  '/admin/notification-history': '/notifications/deliveries',
};
const day = (offset: number): string => {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
  }).format(new Date());
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};

describe('Dashboard (FRD 6)', () => {
  let t: TestApp;
  let org: OrganisationFixture;
  let siteA: string;
  let siteB: string;
  let teamId: string;
  let disciplineId: string;
  const people = {} as Record<
    'operative' | 'technician' | 'supervisor' | 'manager' | 'viewer',
    { client: ApiClient; id: string }
  >;
  const plants: Record<string, PlantSaved['plant']> = {};

  const id = async (url: string, body: object) =>
    ((await org.admin.post(url, body).expect(201)).body as { id: string }).id;
  const dashboard = async (client: ApiClient) =>
    (await client.get('/dashboard').expect(200)).body as DashboardSummary;
  /** How many records the list shows when a figure is opened. */
  const listed = async (client: ApiClient, href: string) => {
    const url = new URL(href, 'http://web');
    url.searchParams.delete('label');
    const response = await client
      .get(`${LISTS[url.pathname]}?${url.searchParams.toString()}`)
      .expect(200);
    return (response.body as { total: number }).total;
  };

  beforeAll(async () => {
    t = await createTestApp();
    org = await setUpOrganisation(
      t,
      await staffSession(t, await createStaffAccount(t)),
    );
    siteA = await createSite(org.admin, 'North Yard');
    siteB = await createSite(org.admin, 'South Yard');
    teamId = await createTeam(org.admin, 'Lifting');
    disciplineId = await id('/disciplines', { name: 'Rigging' });
    const viewerRole = await id('/roles', {
      name: `Viewer ${uid()}`,
      permissions: ['plant.view', 'checks.view', 'defects.view', 'documents.view'],
    });
    for (const role of ['operative', 'technician', 'supervisor', 'manager', 'viewer'] as const)
      people[role] = await createActiveUser(t, org.admin, {
        firstName: role,
        lastName: 'Person',
        roleId: role === 'viewer' ? viewerRole : org.roleIds[role],
        siteIds: [siteA],
        ...(role === 'operative' || role === 'supervisor'
          ? { teamIds: [teamId] }
          : {}),
        ...(role === 'technician' ? { disciplineIds: [disciplineId] } : {}),
      });

    const typeId = await id('/config/plant-types', { name: 'Crane' });
    const companyId = await id('/config/plant-companies', {
      kind: 'hire_company',
      name: 'Hire Co',
    });
    const loler = await id('/config/document-types', {
      name: 'LOLER',
      warningDays: 30,
    });
    await org.admin
      .put(`/config/plant-types/${typeId}/required-documents`, {
        documentTypeIds: [loler],
      })
      .expect(200);
    const plant = async (name: string, siteId: string, extra: object = {}) => {
      plants[name] = (
        (
          await org.admin
            .post('/plants', {
              name,
              plantTypeId: typeId,
              ownership: 'hired',
              companyId,
              siteId,
              ...extra,
            })
            .expect(201)
        ).body as PlantSaved
      ).plant;
    };
    // One and two share a number; four is its twin at the other site.
    await plant('one', siteA, { serialNumber: 'SN-1', make: 'JCB' });
    await plant('two', siteA, { serialNumber: 'sn-1' });
    await plant('three', siteA, { serialNumber: 'SN-3', make: 'JCB' });
    await plant('four', siteB, { serialNumber: 'SN-3' });
    await org.admin
      .put('/config/plant-settings', { requiredFields: ['make'] })
      .expect(200);
    for (const [name, expiresOn] of [
      ['one', day(10)],
      ['two', day(200)],
    ] as const) {
      const document = (
        await org.admin
          .post(`/plants/${plants[name]!.id}/documents`)
          .field('documentTypeId', loler)
          .field('expiresOn', expiresOn)
          .attach('file', Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n'), {
            filename: 'loler.pdf',
          })
          .expect(201)
      ).body as { id: string };
      await org.admin.post(`/documents/${document.id}/verify`).expect(200);
    }
    await t.dataSource.query(
      `update corecheck.plants set status = 'approved', approved_at = now() where org_id = $1`,
      [org.orgId],
    );

    const template = (
      await org.admin
        .post('/templates', {
          name: 'Daily',
          purpose: 'operational',
          approvalMode: 'automatic',
        })
        .expect(201)
    ).body as CheckTemplateDetail;
    await org.admin
      .put(`/templates/${template.id}/draft`, {
        questions: [
          {
            id: 'q',
            text: 'Lights work',
            type: 'pass_fail',
            defectSeverity: 'critical',
          },
        ],
      })
      .expect(200);
    await org.admin.post(`/templates/${template.id}/publish`, {}).expect(200);
    const check = async (name: string, dueOn: string, assignee: object, extra: object = {}) =>
      (
        await org.admin
          .post('/checks', {
            plantId: plants[name]!.id,
            templateId: template.id,
            dueOn,
            ...assignee,
            ...extra,
          })
          .expect(201)
      ).body as CheckDetail;
    const operative = { assigneeUserId: people.operative.id };
    const team = { assigneeTeamId: teamId };
    const discipline = { assigneeDisciplineId: disciplineId };
    const submit = async (
      checkId: string,
      value: string,
      client = people.operative.client,
    ) => {
      await client
        .put(`/checks/${checkId}/answers`, {
          answers: [{ questionId: 'q', value, comment: 'Seen' }],
        })
        .expect(200);
      await client.post(`/checks/${checkId}/submit`, {}).expect(200);
    };
    await check('one', day(0), operative);
    await check('one', day(3), { assigneeTeamId: teamId });
    await check('two', day(20), { assigneeDisciplineId: disciplineId });
    await check('four', day(0), { assigneeDisciplineId: disciplineId });
    const late = [
      await check('two', day(0), operative),
      await check('two', day(0), { assigneeTeamId: teamId }),
      await check('two', day(0), { assigneeDisciplineId: disciplineId }),
    ];
    // A due date can pass only with time, so these are moved back.
    await t.dataSource.query(
      `update corecheck.checks set due_on = $1::date where id = any($2::uuid[])`,
      [day(-2), late.map((item) => item.id)],
    );
    await submit((await check('three', day(0), team)).id, 'pass');
    await submit((await check('one', day(0), operative)).id, 'fail');
    await submit(
      (await check('one', day(1), team, { requiresReview: true })).id,
      'pass',
    );
    for (const requiresReview of [false, true])
      await submit(
        (await check('two', day(1), discipline, { requiresReview })).id,
        'pass',
        people.technician.client,
      );
    const [defect] = (
      (await org.admin.get('/defects?status=active').expect(200)).body as {
        items: Array<{ id: string }>;
      }
    ).items;
    await org.admin
      .post(`/defects/${defect!.id}/assign`, {
        assigneeUserId: people.technician.id,
      })
      .expect(200);
    await org.admin
      .post(`/plants/${plants.three!.id}/restrict`, {
        reason: 'quarantined',
        note: 'Under investigation',
      })
      .expect(200);
    await t.dataSource.query(
      `update corecheck.notification_deliveries set status = 'failed'
        where id = (select id from corecheck.notification_deliveries
                     where org_id = $1 limit 1)`,
      [org.orgId],
    );
  });
  afterAll(() => t.close());

  it('shows in every figure exactly what its list shows, for every role (DSH-AC-01, DSH-AC-02)', async () => {
    const seen = new Map<string, number>();
    const everyone = {
      admin: org.admin,
      ...Object.fromEntries(
        Object.entries(people).map(([role, person]) => [role, person.client]),
      ),
    } as Record<string, ApiClient>;
    for (const [role, client] of Object.entries(everyone)) {
      const data = await dashboard(client);
      const figures = dashboardFigures(data);
      expect(figures.length).toBeGreaterThan(15);
      for (const figure of [
        ...figures,
        ...data.workload.flatMap((row) =>
          workloadFigures(row, data.period).map((item) => ({
            ...item,
            label: `${row.kind} ${item.label}`,
          })),
        ),
      ]) {
        expect(
          { role, figure: figure.label, count: await listed(client, figure.href) },
        ).toEqual({ role, figure: figure.label, count: figure.value });
        const key = `${figure.label}`;
        seen.set(key, Math.max(seen.get(key) ?? 0, figure.value));
      }
    }
    // Equal because counted, not because everything is zero.
    const zero = [...seen].filter(([, most]) => most === 0).map(([label]) => label);
    expect(zero.sort()).toEqual(
      ['Awaiting Approval', 'Bounced', 'Expired', 'Major', 'Minor', 'Pending Reception'].sort(),
    );
  });

  it('counts plant with missing information, possible duplicates and missing documents (DSH-001, DSH-007, DSH-010)', async () => {
    const all = await dashboard(org.admin);
    expect(all.plant).toMatchObject({
      missingInformation: 2,
      possibleDuplicates: 4,
    });
    expect(all.documents!.plantMissing).toBe(2);
    const names = async (attention: string, client = org.admin) =>
      (
        (await client.get(`/plants?attention=${attention}`).expect(200)).body as {
          items: Array<{ name: string }>;
        }
      ).items.map((item) => item.name);
    expect((await names('missing_information')).sort()).toEqual(['four', 'two']);
    expect(await names('missing_documents')).toEqual(['three', 'four']);
    // Limited to the viewer's sites, though the twin is elsewhere.
    expect(await names('possible_duplicate', people.manager.client)).toEqual([
      'one',
      'two',
      'three',
    ]);
  });

  it('puts people who do checks first with their own work, and shows others the workload (FRD 6.2)', async () => {
    const operative = await dashboard(people.operative.client);
    expect(operative.personal).toBe(true);
    expect(operative.workload).toEqual([]);
    expect(operative.deliveries).toBeNull();
    expect(operative.checks).toMatchObject({ mine: 4, mineOverdue: 2 });
    expect(operative.recentlyCompleted).toHaveLength(2);
    const technician = await dashboard(people.technician.client);
    expect(technician.personal).toBe(true);
    expect(technician.checks).toMatchObject({ mine: 2, mineOverdue: 1 });
    expect(technician.defects!.assignedToMe).toBe(1);
    // Their own only; the operative's two are not theirs.
    expect(technician.recentlyCompleted).toHaveLength(1);

    const supervisor = await dashboard(people.supervisor.client);
    expect(supervisor.personal).toBe(false);
    expect(supervisor.recentlyCompleted).toHaveLength(3);
    expect(supervisor.workload).toEqual([
      expect.objectContaining({ kind: 'site', name: 'North Yard', overdue: 3 }),
      expect.objectContaining({ kind: 'team', name: 'Lifting', due: 1, overdue: 1 }),
      // In no discipline, so every one with work at their sites.
      expect.objectContaining({ kind: 'discipline', name: 'Rigging', overdue: 1 }),
    ]);
    const admin = await dashboard(org.admin);
    expect(
      admin.workload.filter((row) => row.kind === 'site').map((row) => row.name),
    ).toEqual(['North Yard', 'South Yard']);
    // A read-only role does no checks: it sees the overview.
    expect((await dashboard(people.viewer.client)).personal).toBe(false);
  });

  it('says when plant was quarantined, not only restricted (DSH-008)', async () => {
    const [latest] = (await dashboard(org.admin)).statusChanges;
    expect(latest).toMatchObject({
      action: 'plant.restricted',
      restrictionReason: 'quarantined',
    });
  });
});
