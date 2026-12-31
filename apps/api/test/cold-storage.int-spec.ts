import {
  type CheckDetail,
  type CheckTemplateDetail,
  type ColdKind,
  type ColdRecord,
  type DefectDetail,
  ERROR_CODES,
  type Paginated,
  type PlantDetail,
  type PlantDocument,
  type PlantSaved,
  type RetentionSettings,
} from '@corecheck/shared';
import { RetentionSweepService } from '../src/retention/retention-sweep.service.js';
import {
  type ApiClient,
  createActiveUser,
  createSite,
  createStaffAccount,
  type OrganisationFixture,
  setUpOrganisation,
  staffSession,
} from './support/fixtures.js';
import { createTestApp, type TestApp } from './support/test-app.js';

const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n',
);
const NONE = { check: 0, defect: 0, plant: 0, document: 0 };

describe('Retention and cold storage (AUD-005 to AUD-008)', () => {
  let t: TestApp;
  let org: OrganisationFixture;
  let other: OrganisationFixture;
  let manager: ApiClient;
  let farManager: ApiClient;
  let operative: ApiClient;
  let plantId: string;
  let archivedId: string;
  let documentId: string;
  let versions: PlantDocument['versions'];
  let passed: string;
  let failed: string;
  let failedOpen: string;
  let openCheck: string;
  let closedDefect: string;
  let openDefect: string;

  const sweep = (orgId = org.orgId) =>
    t.app.get(RetentionSweepService).sweepOrg(orgId);
  const cold = async (client: ApiClient, kind: ColdKind, extra = '') =>
    (
      (await client.get(`/cold-storage?kind=${kind}${extra}`).expect(200))
        .body as Paginated<ColdRecord>
    ).items;
  const ids = async (client: ApiClient, url: string) =>
    (
      (await client.get(url).expect(200)).body as Paginated<{ id: string }>
    ).items.map((item) => item.id);
  /** Records become old only with time, so their dates are moved back. */
  const age = async (years: number) => {
    const shift = `- interval '${years} years'`;
    await t.dataSource.query(
      `update corecheck.checks set completed_at = completed_at ${shift},
              reviewed_at = reviewed_at ${shift} where org_id = $1`,
      [org.orgId],
    );
    await t.dataSource.query(
      `update corecheck.defects set closed_at = closed_at ${shift},
              created_at = created_at ${shift} where org_id = $1`,
      [org.orgId],
    );
    await t.dataSource.query(
      `update corecheck.plants set archived_at = archived_at ${shift},
              created_at = created_at ${shift} where org_id = $1`,
      [org.orgId],
    );
    await t.dataSource.query(
      `update corecheck.plant_document_versions
          set uploaded_at = uploaded_at ${shift} where org_id = $1`,
      [org.orgId],
    );
  };

  beforeAll(async () => {
    t = await createTestApp();
    const staff = await staffSession(t, await createStaffAccount(t));
    org = await setUpOrganisation(t, staff);
    other = await setUpOrganisation(t, staff);
    const site = await createSite(org.admin, 'North Yard');
    const far = await createSite(org.admin, 'Far Yard');
    const person = async (role: 'manager' | 'operative', siteId: string) =>
      createActiveUser(t, org.admin, {
        firstName: role,
        lastName: 'Person',
        roleId: org.roleIds[role],
        siteIds: [siteId],
      });
    manager = (await person('manager', site)).client;
    farManager = (await person('manager', far)).client;
    const operator = await person('operative', site);
    operative = operator.client;

    const id = async (url: string, body: object) =>
      ((await org.admin.post(url, body).expect(201)).body as { id: string }).id;
    const typeId = await id('/config/plant-types', { name: 'Crane' });
    const companyId = await id('/config/plant-companies', {
      kind: 'hire_company',
      name: 'Hire Co',
    });
    const documentTypeId = await id('/config/document-types', {
      name: 'LOLER',
      warningDays: 30,
    });
    const plant = async (name: string) =>
      (
        (
          await org.admin
            .post('/plants', {
              name,
              plantTypeId: typeId,
              ownership: 'hired',
              companyId,
              siteId: site,
            })
            .expect(201)
        ).body as PlantSaved
      ).plant.id;
    plantId = await plant('Working crane');
    archivedId = await plant('Old crane');
    const upload = async (on: string) =>
      (
        await org.admin
          .post(`/plants/${on}/documents`)
          .field('documentTypeId', documentTypeId)
          .field('expiresOn', '2099-01-01')
          .attach('file', PDF, { filename: 'first.pdf' })
          .expect(201)
      ).body as PlantDocument;
    await upload(archivedId);
    documentId = (await upload(plantId)).id;
    versions = (
      (
        await org.admin
          .post(`/documents/${documentId}/versions`)
          .field('expiresOn', '2099-06-01')
          .attach('file', PDF, { filename: 'second.pdf' })
          .expect(201)
      ).body as PlantDocument
    ).versions;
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
            defectSeverity: 'minor',
          },
        ],
      })
      .expect(200);
    await org.admin.post(`/templates/${template.id}/publish`, {}).expect(200);
    const today = new Date().toISOString().slice(0, 10);
    const check = async (value?: string) => {
      const created = (
        await org.admin
          .post('/checks', {
            plantId,
            templateId: template.id,
            dueOn: today,
            assigneeUserId: operator.id,
          })
          .expect(201)
      ).body as CheckDetail;
      if (value) {
        await operative
          .put(`/checks/${created.id}/answers`, {
            answers: [{ questionId: 'q', value, comment: 'Seen' }],
          })
          .expect(200);
        await operative.post(`/checks/${created.id}/submit`, {}).expect(200);
      }
      return created.id;
    };
    passed = await check('pass');
    failed = await check('fail');
    closedDefect = (await ids(org.admin, '/defects?status=active'))[0]!;
    // Closed directly: how a Defect closes has its own tests.
    await t.dataSource.query(
      `update corecheck.defects set status = 'closed', closed_at = now() where id = $1`,
      [closedDefect],
    );
    failedOpen = await check('fail');
    openDefect = (await ids(org.admin, '/defects?status=active'))[0]!;
    openCheck = await check();
    await org.admin.post(`/plants/${archivedId}/archive`, {}).expect(200);
  });
  afterAll(() => t.close());

  it('keeps records in use until the period has passed (AUD-005)', async () => {
    const settings = (await org.admin.get('/retention').expect(200))
      .body as RetentionSettings;
    expect(settings).toEqual({ years: 2, due: NONE, stored: NONE });
    expect(await sweep()).toEqual(NONE);
  });

  it('lets an Admin set and preview the period, within limits, and records it (AUD-005)', async () => {
    await age(3);
    const preview = async (years: number) =>
      (
        (await org.admin.get(`/retention?years=${years}`).expect(200))
          .body as RetentionSettings
      ).due;
    expect(await preview(4)).toEqual(NONE);
    // The archived plant's document, and the working plant's first version.
    expect(await preview(2)).toEqual({
      check: 2,
      defect: 1,
      plant: 1,
      document: 2,
    });
    await manager.get('/retention').expect(403);
    await manager.put('/retention', { years: 1 }).expect(403);
    for (const years of [0, 11, 1.5])
      await org.admin.put('/retention', { years }).expect(400);
    await org.admin.put('/retention', { years: 4 }).expect(200);
    expect(await sweep()).toEqual(NONE);
    await org.admin.put('/retention', { years: 2 }).expect(200);
    const [{ years }] = await t.dataSource.query(
      'select retention_years as years from corecheck.organisations where id = $1',
      [other.orgId],
    );
    expect(years).toBe(2);
    const events = (
      await org.admin
        .get('/audit-events?view=security&category=retention')
        .expect(200)
    ).body as { items: Array<{ before: object; after: object }> };
    expect(events.items.map(({ before, after }) => [before, after])).toEqual([
      [{ years: 4 }, { years: 2 }],
      [{ years: 2 }, { years: 4 }],
    ]);
  });

  it('moves only finished records, once, and records the run (AUD-006)', async () => {
    expect(await sweep(other.orgId)).toEqual(NONE);
    const moved = await sweep();
    expect(moved).toMatchObject({ check: 2, defect: 1, plant: 1 });
    expect(await sweep()).toEqual(NONE);
    const found = async (kind: ColdKind) =>
      (await cold(org.admin, kind)).map((item) => item.id).sort();
    expect(await found('check')).toEqual([passed, failed].sort());
    expect(await found('defect')).toEqual([closedDefect]);
    expect(await found('plant')).toEqual([archivedId]);
    const runs = (
      await org.admin
        .get('/audit-events?view=operational&category=cold_storage')
        .expect(200)
    ).body as { items: Array<{ action: string; metadata: object }> };
    expect(runs.items).toHaveLength(1);
    expect(runs.items[0]).toMatchObject({
      action: 'cold_storage.moved',
      metadata: moved,
    });
  });

  it('leaves everyday lists and reports without them, and open work in place (AUD-006)', async () => {
    expect((await ids(org.admin, '/checks?view=all')).sort()).toEqual(
      [failedOpen, openCheck].sort(),
    );
    expect(await ids(org.admin, '/defects')).toEqual([openDefect]);
    expect(await ids(org.admin, '/plants?status=archived')).toEqual([]);
    expect(await ids(org.admin, '/plants')).toEqual([plantId]);
    for (const [report, total] of [
      ['check-history', 2],
      ['defect-register', 1],
    ] as const) {
      const page = (await org.admin.get(`/reports/${report}`).expect(200))
        .body as { total: number };
      expect({ report, total: page.total }).toEqual({ report, total });
    }
  });

  it('tells an Operative where the record went, and lets a Manager read all of it (AUD-007, AUD-008, FRD 24.1)', async () => {
    const refused = await operative.get(`/checks/${passed}`).expect(409);
    expect(refused.body).toMatchObject({
      code: ERROR_CODES.RECORD_IN_COLD_STORAGE,
      message: expect.stringContaining('A Manager or Admin can retrieve it'),
    });
    await operative.get('/cold-storage?kind=check').expect(403);
    await operative.post(`/cold-storage/check/${passed}/retrieve`).expect(403);

    const check = (await manager.get(`/checks/${failed}`).expect(200))
      .body as CheckDetail;
    expect(check.coldStoredAt).not.toBeNull();
    expect(check.answers).toEqual([
      expect.objectContaining({ questionId: 'q', value: 'fail' }),
    ]);
    const { export: exportable, ...actions } = check.capabilities as Record<
      string,
      boolean
    >;
    expect(exportable).toBe(true);
    expect(Object.values(actions).some(Boolean)).toBe(false);
    const defect = (await manager.get(`/defects/${closedDefect}`).expect(200))
      .body as DefectDetail;
    expect(Object.values(defect.capabilities).some(Boolean)).toBe(false);
    const plant = (await org.admin.get(`/plants/${archivedId}`).expect(200))
      .body as PlantDetail;
    expect(Object.values(plant.capabilities).some(Boolean)).toBe(false);
  });

  it('refuses any change to a cold record until it is retrieved', async () => {
    for (const send of [
      () =>
        org.admin.post(`/checks/${passed}/reopen`, { reason: 'Look again' }),
      () =>
        org.admin.post(`/defects/${closedDefect}/reopen`, {
          reason: 'Look again',
        }),
      () => org.admin.post(`/plants/${archivedId}/restore`, {}),
    ]) {
      const response = await send();
      expect(response.status).toBe(409);
      expect((response.body as { code: string }).code).toBe(
        ERROR_CODES.RECORD_IN_COLD_STORAGE,
      );
    }
    await expect(
      t.dataSource.query(
        `update corecheck.check_answers set comment = 'x' where check_id = $1`,
        [passed],
      ),
    ).rejects.toMatchObject({ code: 'CC004' });
  });

  it('shows cold records only within scope and organisation (AUD-007)', async () => {
    expect(await cold(manager, 'check')).toHaveLength(2);
    expect(await cold(farManager, 'check')).toEqual([]);
    expect(await cold(other.admin, 'check')).toEqual([]);
    for (const client of [farManager, other.admin])
      await client.post(`/cold-storage/check/${passed}/retrieve`).expect(404);
    await org.admin
      .post(`/cold-storage/check/${openCheck}/retrieve`)
      .expect(404);
    await org.admin
      .post(`/cold-storage/nonsense/${passed}/retrieve`)
      .expect(404);
    expect(await cold(manager, 'check', '&search=nothing%25')).toEqual([]);
    const file = await manager
      .get('/cold-storage/export?kind=check&format=csv')
      .expect(200);
    expect(decodeURIComponent(file.headers['x-filename'] as string)).toMatch(
      /^cold-storage-checks-.*\.csv$/,
    );
  });

  it('brings a record back whole, and keeps it in use for 90 days (AUD-007, AUD-AC-02)', async () => {
    await manager.post(`/cold-storage/check/${passed}/retrieve`).expect(204);
    await manager.post(`/cold-storage/check/${passed}/retrieve`).expect(404);
    expect(await ids(operative, '/checks?view=all')).toContain(passed);
    const check = (await operative.get(`/checks/${passed}`).expect(200))
      .body as CheckDetail;
    expect(check.coldStoredAt).toBeNull();
    expect(check.answers).toHaveLength(1);
    expect(await sweep()).toEqual(NONE);
    await t.dataSource.query(
      `update corecheck.checks set cold_retrieved_at = now() - interval '91 days' where id = $1`,
      [passed],
    );
    expect(await sweep()).toEqual({ ...NONE, check: 1 });
  });

  it('moves an earlier document version but never the current one, and retrieves plant with its documents (AUD-008)', async () => {
    const [current, earlier] = versions;
    // The first version was replaced three years ago.
    const open = (client: ApiClient, id: string) =>
      client.get(`/documents/${documentId}/versions/${id}/file`);
    expect((await cold(org.admin, 'document')).map((v) => v.id)).toContain(
      earlier!.id,
    );
    await open(operative, current!.id).expect(200);
    await open(operative, earlier!.id).expect(409);
    await open(manager, earlier!.id).expect(200);

    await org.admin
      .post(`/cold-storage/plant/${archivedId}/retrieve`)
      .expect(204);
    const [{ count }] = await t.dataSource.query(
      `select count(*)::int as count from corecheck.plant_document_versions v
         join corecheck.plant_documents d on d.id = v.document_id
        where d.plant_id = $1 and v.cold_stored_at is not null`,
      [archivedId],
    );
    expect(count).toBe(0);
    await org.admin.post(`/plants/${archivedId}/restore`, {}).expect(200);
  });

  it('applies to an archived organisation too (IAD-009)', async () => {
    await t.dataSource.query(
      `update corecheck.checks set cold_stored_at = null, cold_retrieved_at = null where org_id = $1`,
      [org.orgId],
    );
    await t.dataSource.query(
      `update corecheck.organisations set status = 'archived' where id = $1`,
      [org.orgId],
    );
    await t.app.get(RetentionSweepService).sweep();
    const [{ count }] = await t.dataSource.query(
      `select count(*)::int as count from corecheck.checks
        where org_id = $1 and cold_stored_at is not null`,
      [org.orgId],
    );
    expect(count).toBe(2);
  });
});
