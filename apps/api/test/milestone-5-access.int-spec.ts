import {
  type AuditEvent,
  COLD_KINDS,
  type Paginated,
  type PlantSaved,
  REPORT_FORMATS,
  REPORT_KEYS,
  type ReportPage,
  type UserImportDetail,
} from '@corecheck/shared';
import {
  createActiveUser,
  createSite,
  createStaffAccount,
  type OrganisationFixture,
  setUpOrganisation,
  staffSession,
  uid,
} from './support/fixtures.js';
import { createTestApp, type TestApp } from './support/test-app.js';

const USERS = 'First Name,Last Name,Role,Assigned Sites\n';

describe('Milestone 5 screens: tenant isolation and expired organisations', () => {
  let t: TestApp;
  let staff: Awaited<ReturnType<typeof staffSession>>;
  let mine: OrganisationFixture & { marker: string; plantId: string };
  let theirs: typeof mine;

  const importUsers = async (org: OrganisationFixture, name: string) =>
    (
      await org.admin
        .post('/user-imports')
        .attach('file', Buffer.from(`${USERS}${name},Import,Operative,\n`), {
          filename: `${name}.csv`,
          contentType: 'text/csv',
        })
        .expect(201)
    ).body as UserImportDetail;

  const organisation = async () => {
    const org = await setUpOrganisation(t, staff);
    // In every name, so any leak shows whatever column it is in.
    const marker = `Mark${uid()}`;
    const siteId = await createSite(org.admin, `${marker} yard`);
    const id = async (url: string, body: object) =>
      ((await org.admin.post(url, body).expect(201)).body as { id: string }).id;
    const plant = (
      await org.admin
        .post('/plants', {
          name: `${marker} crane`,
          plantTypeId: await id('/config/plant-types', {
            name: `${marker} type`,
          }),
          ownership: 'hired',
          companyId: await id('/config/plant-companies', {
            kind: 'hire_company',
            name: `${marker} hire`,
          }),
          siteId,
        })
        .expect(201)
    ).body as PlantSaved;
    await t.dataSource.query(
      `update corecheck.plants set archived_at = now() - interval '3 years', cold_stored_at = now()
        where id = $1`,
      [
        (
          (
            await org.admin
              .post('/plants', {
                name: `${marker} cold`,
                plantTypeId: plant.plant.plantType.id,
                ownership: 'hired',
                companyId: plant.plant.company.id,
                siteId,
              })
              .expect(201)
          ).body as PlantSaved
        ).plant.id,
      ],
    );
    return { ...org, marker, plantId: plant.plant.id };
  };

  beforeAll(async () => {
    t = await createTestApp();
    staff = await staffSession(t, await createStaffAccount(t));
    mine = await organisation();
    theirs = await organisation();
  });
  afterAll(() => t.close());

  it('keeps every report and its exports to the organisation (NFR-001, REL-003)', async () => {
    for (const key of REPORT_KEYS) {
      const page = await mine.admin.get(`/reports/${key}`).expect(200);
      expect(page.text).not.toContain(theirs.marker);
      const options = await mine.admin
        .get(`/reports/${key}/options`)
        .expect(200);
      expect(options.text).not.toContain(theirs.marker);
      const csv = await mine.admin
        .get(`/reports/${key}/export?format=csv`)
        .expect(200);
      expect(String(csv.text)).not.toContain(theirs.marker);
      // Naming the other organisation's plant finds nothing.
      const named = await mine.admin.get(
        `/reports/${key}?plantId=${theirs.plantId}`,
      );
      if (named.status === 200)
        expect((named.body as ReportPage).total).toBe(0);
      else expect(named.status).toBe(400);
    }
    const register = await mine.admin
      .get('/reports/plant-register')
      .expect(200);
    expect(register.text).toContain(mine.marker);
  });

  it('keeps user imports, cold storage and the audit history to the organisation (NFR-001, REL-003)', async () => {
    const batch = await importUsers(theirs, theirs.marker);
    for (const request of [
      () => mine.admin.get(`/user-imports/${batch.id}`),
      () => mine.admin.get(`/user-imports/${batch.id}/report`),
      () => mine.admin.post(`/user-imports/${batch.id}/commit`),
      () =>
        mine.admin.patch(
          `/user-imports/${batch.id}/rows/${batch.rows[0]!.id}`,
          {
            'First Name': 'Taken',
          },
        ),
    ])
      expect([400, 404]).toContain((await request()).status);
    expect(
      (await mine.admin.get('/user-imports').expect(200)).text,
    ).not.toContain(batch.id);

    for (const kind of COLD_KINDS) {
      const list = await mine.admin
        .get(`/cold-storage?kind=${kind}`)
        .expect(200);
      expect(list.text).not.toContain(theirs.marker);
      const csv = await mine.admin
        .get(`/cold-storage/export?kind=${kind}&format=csv`)
        .expect(200);
      expect(String(csv.text)).not.toContain(theirs.marker);
    }
    const [cold] = (
      (await theirs.admin.get('/cold-storage?kind=plant').expect(200))
        .body as Paginated<{ id: string }>
    ).items;
    await mine.admin
      .post(`/cold-storage/plant/${cold!.id}/retrieve`)
      .expect(404);

    for (const view of ['security', 'operational']) {
      const events = (
        await mine.admin
          .get(`/audit-events?view=${view}&pageSize=100`)
          .expect(200)
      ).body as Paginated<AuditEvent>;
      expect(JSON.stringify(events)).not.toContain(theirs.marker);
      const csv = await mine.admin
        .get(`/audit-events/export?view=${view}&format=csv`)
        .expect(200);
      expect(String(csv.text)).not.toContain(theirs.marker);
    }
  });

  it("shows an Admin their own organisation's details, and nobody else (NAV-003, NFR-001)", async () => {
    for (const org of [mine, theirs]) {
      const [row] = (await t.dataSource.query(
        `select name, time_zone as "timeZone" from corecheck.organisations where id = $1`,
        [org.orgId],
      )) as [{ name: string; timeZone: string }];
      const { body } = await org.admin.get('/organisation').expect(200);
      expect(body).toMatchObject(row);
      expect(body).not.toHaveProperty('id');
    }
    const manager = await createActiveUser(t, mine.admin, {
      firstName: 'Mel',
      lastName: 'Manager',
      roleId: mine.roleIds.manager,
      siteIds: [],
      teamIds: [],
      disciplineIds: [],
    });
    await manager.client.get('/organisation').expect(403);
  });

  it('lets an expired organisation view and export, but not import, retrieve or change settings (IAD-007)', async () => {
    const batch = await importUsers(mine, 'Waiting');
    await t.dataSource.query(
      `update corecheck.organisations
          set starts_on = current_date - 10, expires_on = current_date - 2 where id = $1`,
      [mine.orgId],
    );
    await mine.admin.get('/dashboard').expect(200);
    for (const format of REPORT_FORMATS) {
      await mine.admin
        .get(`/reports/plant-register/export?format=${format}`)
        .expect(200);
      await mine.admin
        .get(`/cold-storage/export?kind=plant&format=${format}`)
        .expect(200);
    }
    await mine.admin.get('/audit-events/export?format=xlsx').expect(200);
    await mine.admin.get('/retention').expect(200);
    const [cold] = (
      (await mine.admin.get('/cold-storage?kind=plant').expect(200))
        .body as Paginated<{ id: string }>
    ).items;
    for (const request of [
      () =>
        mine.admin.post('/user-imports').attach('file', Buffer.from(USERS), {
          filename: 'users.csv',
          contentType: 'text/csv',
        }),
      () => mine.admin.post(`/user-imports/${batch.id}/commit`),
      () => mine.admin.put('/retention', { years: 5 }),
      () => mine.admin.post(`/cold-storage/plant/${cold!.id}/retrieve`),
    ]) {
      const response = await request();
      expect(response.status).toBe(403);
      expect((response.body as { code: string }).code).toBe('ORG_READ_ONLY');
    }
  });
});
