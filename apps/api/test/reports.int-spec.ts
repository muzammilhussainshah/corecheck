import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import {
  type CheckDetail,
  type CheckTemplateDetail,
  type PlantSaved,
  REPORT_EXPORT_LIMITS,
  REPORT_FILTER_KEYS,
  REPORT_KEYS,
  REPORTS,
  type ReportOptions,
  type ReportPage,
} from '@corecheck/shared';
import { parseCsv } from '../src/common/spreadsheet.js';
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

type Staff = Awaited<ReturnType<typeof staffSession>>;

describe('Reports and exports (FRD 18)', () => {
  let t: TestApp;
  let staff: Staff;
  let org: OrganisationFixture;
  let siteA: string;
  let siteB: string;
  let discipline: string;
  let supervisor: ApiClient;
  let operative: { client: ApiClient; id: string };
  const plants: Record<'a1' | 'a2' | 'b1', PlantSaved['plant']> = {} as never;
  let failed: CheckDetail;
  let due: CheckDetail;
  let elsewhere: CheckDetail;

  const id = async (url: string, body: object) =>
    ((await org.admin.post(url, body).expect(201)).body as { id: string }).id;
  const report = async (client: ApiClient, path: string) =>
    (await client.get(`/reports/${path}`).expect(200)).body as ReportPage;
  const refs = (page: ReportPage) => page.items.map((row) => row.cells[0]);
  /** The record rows of a CSV export: those after the column headings. */
  const csvRows = async (client: ApiClient, path: string) => {
    const file = await client.get(`/reports/${path}`).expect(200);
    const lines = parseCsv(file.text.replace(/^\uFEFF/, ''));
    const blank = lines.findIndex((line) => line.every((cell) => !cell));
    return {
      about: Object.fromEntries(lines.slice(0, blank)) as Record<string, string>,
      header: lines[blank + 1]!,
      rows: lines.slice(blank + 2),
    };
  };

  beforeAll(async () => {
    t = await createTestApp();
    staff = await staffSession(t, await createStaffAccount(t));
    org = await setUpOrganisation(t, staff);
    siteA = await createSite(org.admin, 'North Yard');
    siteB = await createSite(org.admin, 'South Yard');
    discipline = await id('/disciplines', { name: `Hydraulics ${uid()}` });
    const typeId = await id('/config/plant-types', { name: `Loader ${uid()}` });
    const companyId = await id('/config/plant-companies', {
      kind: 'hire_company',
      name: 'Hire Co',
    });
    const user = async (role: 'supervisor' | 'operative', siteIds: string[]) =>
      createActiveUser(t, org.admin, {
        firstName: role === 'operative' ? 'Olga' : 'Sue',
        lastName: 'North',
        roleId: org.roleIds[role],
        siteIds,
      });
    supervisor = (await user('supervisor', [siteA])).client;
    operative = await user('operative', [siteA, siteB]);
    const plant = async (name: string, siteId: string, extra: object = {}) => {
      const saved = (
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
      ).body as PlantSaved;
      await t.dataSource.query(
        `update corecheck.plants set status = 'approved', approved_at = now() where id = $1`,
        [saved.plant.id],
      );
      return saved.plant;
    };
    plants.a1 = await plant('=HYPERLINK("x")', siteA, {
      disciplineIds: [discipline],
      serialNumber: '100%_A',
    });
    plants.a2 = await plant('Loader two', siteA, { serialNumber: '100XYA' });
    plants.b1 = await plant('Loader south', siteB, {
      disciplineIds: [discipline],
    });

    const template = (
      await org.admin
        .post('/templates', {
          name: `Daily ${uid()}`,
          purpose: 'operational',
          approvalMode: 'automatic',
        })
        .expect(201)
    ).body as CheckTemplateDetail;
    await org.admin
      .put(`/templates/${template.id}/draft`, {
        questions: [
          {
            id: 'hoses',
            text: 'Hoses intact',
            type: 'pass_fail',
            defectSeverity: 'critical',
          },
        ],
      })
      .expect(200);
    await org.admin.post(`/templates/${template.id}/publish`, {}).expect(200);
    const check = async (plantId: string) =>
      (
        await org.admin
          .post('/checks', {
            plantId,
            templateId: template.id,
            assigneeUserId: operative.id,
          })
          .expect(201)
      ).body as CheckDetail;
    failed = await check(plants.a1.id);
    due = await check(plants.a2.id);
    elsewhere = await check(plants.b1.id);
    await operative.client
      .put(`/checks/${failed.id}/answers`, {
        answers: [{ questionId: 'hoses', value: 'fail', comment: 'Split' }],
      })
      .expect(200);
    await operative.client.post(`/checks/${failed.id}/submit`, {}).expect(200);
  });
  afterAll(() => t.close());

  it('runs every report with every one of its filters, and refuses the others (RPT-001, RPT-003)', async () => {
    const values: Record<string, string> = {
      from: '2020-01-01',
      to: '2099-01-01',
      ownership: 'hired',
      plantStatus: 'approved',
      compliance: 'not_required',
      checkStatus: 'overdue',
      result: 'failed',
      severity: 'critical',
      defectStatus: 'active',
      receptionStatus: 'not_started',
      activity: 'defect',
      documentState: 'expired',
      purpose: 'technical',
      plant: 'x',
      assetId: 'x',
      plantNumber: 'x',
      serialNumber: 'x',
      make: 'x',
      model: 'x',
    };
    for (const key of REPORT_KEYS) {
      for (const filter of REPORT_FILTER_KEYS) {
        const value = values[filter] ?? randomUUID();
        await org.admin
          .get(`/reports/${key}?${filter}=${value}`)
          .expect(REPORTS[key].filters.includes(filter) ? 200 : 400);
      }
      const all = new URLSearchParams(
        REPORTS[key].filters.map((filter) => [
          filter,
          values[filter] ?? randomUUID(),
        ]),
      );
      await org.admin.get(`/reports/${key}?${all.toString()}`).expect(200);
    }
    await org.admin.get('/reports/check-history?sietId=x').expect(400);
    await org.admin
      .get('/reports/check-history?from=2026-02-02&to=2026-02-01')
      .expect(400);
    await org.admin.get('/reports/no-such-report').expect(404);
  });

  it('returns only records satisfying Site, Discipline and Check Status together (RPT-AC-01)', async () => {
    const query = `check-history?siteId=${siteA}&disciplineId=${discipline}&checkStatus=completed`;
    expect(refs(await report(org.admin, query))).toEqual([failed.ref]);
    // Dropping any one of the three lets another check in or keeps it out.
    expect(
      refs(await report(org.admin, `check-history?disciplineId=${discipline}`)).sort(),
    ).toEqual([failed.ref, elsewhere.ref].sort());
    expect(
      refs(await report(org.admin, `check-history?siteId=${siteA}&checkStatus=due`)),
    ).toEqual([due.ref]);
    expect(
      (await report(org.admin, `check-history?siteId=${siteB}&checkStatus=completed`)).total,
    ).toBe(0);
  });

  it('keeps every report and export inside the viewer’s sites (RPT-002, RPT-AC-02)', async () => {
    expect((await report(supervisor, 'plant-register')).total).toBe(2);
    expect((await report(org.admin, 'plant-register')).total).toBe(3);
    expect(refs(await report(supervisor, 'check-history'))).not.toContain(elsewhere.ref);
    expect((await report(supervisor, `check-history?siteId=${siteB}`)).total).toBe(0);
    const file = await csvRows(supervisor, 'check-history/export?format=csv');
    expect(file.rows.map((row) => row[0]).sort()).toEqual([failed.ref, due.ref].sort());
    const options = (await supervisor.get('/reports/check-history/options').expect(200))
      .body as ReportOptions;
    expect(options.siteId!.map((option) => option.label)).toEqual(['North Yard']);
  });

  it('never shows another organisation’s records or options (NFR-001)', async () => {
    const other = await setUpOrganisation(t, staff);
    for (const key of REPORT_KEYS) {
      expect((await report(other.admin, key)).total).toBe(0);
      expect((await report(other.admin, `${key}?siteId=${siteA}`)).total).toBe(0);
    }
    const options = JSON.stringify(
      (await other.admin.get('/reports/check-history/options').expect(200)).body,
    );
    expect(options).not.toContain('North Yard');
    expect(options).not.toContain('Olga');
  });

  it('refuses people without report access by direct URL (RPT-AC-03)', async () => {
    for (const path of ['', '/check-history', '/check-history/options', '/check-history/export'])
      await operative.client.get(`/reports${path}`).expect(403);
    const viewer = await id('/roles', {
      name: `Report reader ${uid()}`,
      permissions: ['reports.view', 'plant.view'],
    });
    const { client } = await createActiveUser(t, org.admin, {
      firstName: 'Vera',
      lastName: 'Viewer',
      roleId: viewer,
      siteIds: [siteA],
    });
    // Only reports on records the role may see, and no exports.
    expect((await client.get('/reports').expect(200)).body).toEqual([
      'plant-register',
      'plant-reception',
      'plant-status',
    ]);
    await client.get('/reports/defect-register').expect(403);
    await client.get('/reports/plant-register/export').expect(403);
  });

  it('describes checks and Defects with their result, people and source', async () => {
    const history = await report(org.admin, 'check-history?result=failed');
    const cell = (page: ReportPage, name: string) =>
      page.items[0]!.cells[page.columns.indexOf(name)];
    expect(history.total).toBe(1);
    expect(cell(history, 'Result')).toBe('Failed');
    expect(cell(history, 'Contributors')).toBe('Olga North');
    expect(history.items[0]!.record).toEqual({ kind: 'check', id: failed.id });
    const defects = await report(org.admin, 'defect-register?severity=critical&defectStatus=active');
    expect(defects.total).toBe(1);
    expect(cell(defects, 'Source')).toBe(failed.ref);
    expect(cell(defects, 'Verification')).toBe('Not started');
    expect((await report(org.admin, 'defect-register?defectStatus=closed')).total).toBe(0);
  });

  it('matches typed text literally, wildcards included', async () => {
    const page = await report(
      org.admin,
      `plant-register?serialNumber=${encodeURIComponent('100%_A')}`,
    );
    expect(refs(page)).toEqual([plants.a1.assetId]);
  });

  it('pages without repeating or losing a record', async () => {
    const seen = [
      ...refs(await report(org.admin, 'plant-register?pageSize=2&page=1')),
      ...refs(await report(org.admin, 'plant-register?pageSize=2&page=2')),
    ];
    expect(new Set(seen).size).toBe(3);
  });

  it('exports the same records to Excel, CSV and PDF, saying what, when and who (RPT-005, RPT-006)', async () => {
    const query = `siteId=${siteA}`;
    const screen = await report(org.admin, `plant-register?${query}`);
    const csv = await csvRows(org.admin, `plant-register/export?format=csv&${query}`);
    expect(csv.about).toMatchObject({
      Report: 'Plant Register',
      Filters: 'Site: North Yard',
      Records: '2',
    });
    expect(csv.about['Generated by']).toContain(org.adminUsername);
    expect(csv.about.Generated).toMatch(/Europe\/London/);
    expect(csv.header).toEqual(screen.columns);
    // Text that would run as a formula is neutralised.
    const safe = (cell: string) => (cell.startsWith('=') ? `'${cell}` : cell);
    const expected = screen.items.map((row) => row.cells.map(safe));
    expect(csv.rows).toEqual(expected);

    const xlsx = await org.admin
      .get(`/reports/plant-register/export?format=xlsx&${query}`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(xlsx.body as never);
    const sheet = workbook.worksheets[0]!;
    const rows: string[][] = [];
    sheet.eachRow({ includeEmpty: true }, (row) =>
      rows.push(screen.columns.map((_, i) => String(row.getCell(i + 1).value ?? ''))),
    );
    expect(rows.slice(-2)).toEqual(expected);
    expect(rows.at(-3)).toEqual(screen.columns);

    const pdf = await org.admin
      .get(`/reports/plant-register/export?format=pdf&${query}`)
      .buffer(true)
      .expect('content-type', 'application/pdf')
      .expect(200);
    expect(decodeURIComponent(pdf.headers['x-filename'] as string)).toMatch(
      /^plant-register-\d{4}-\d\d-\d\d\.pdf$/,
    );
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    const [event] = (await t.dataSource.query(
      `select summary, metadata from corecheck.audit_events
        where org_id = $1 and action = 'report.exported' order by id desc limit 1`,
      [org.orgId],
    )) as [{ summary: string; metadata: object }];
    expect(event.summary).toBe('Exported Plant Register: 2 records (PDF)');
    expect(event.metadata).toMatchObject({ filters: { Site: 'North Yard' } });
  });

  it('refuses an export over its limit instead of shortening it', async () => {
    const big = await setUpOrganisation(t, staff);
    const siteId = await createSite(big.admin, 'Big Yard');
    const create = async (url: string, body: object) =>
      ((await big.admin.post(url, body).expect(201)).body as { id: string }).id;
    const plantTypeId = await create('/config/plant-types', { name: 'Pump' });
    const companyId = await create('/config/plant-companies', {
      kind: 'hire_company',
      name: 'Hire Co',
    });
    await t.dataSource.query(
      `insert into corecheck.plants
         (org_id, asset_id, name, plant_type_id, company_id, ownership, site_id,
          qr_token, created_by)
       select $1, 'BIG-' || n, 'Pump ' || n, $2, $3, 'hired', $4,
              gen_random_uuid()::text,
              (select id from corecheck.users where org_id = $1 limit 1)
         from generate_series(1, $5::int) n`,
      [big.orgId, plantTypeId, companyId, siteId, REPORT_EXPORT_LIMITS.pdf + 1],
    );
    const refused = await big.admin
      .get('/reports/plant-register/export?format=pdf')
      .expect(400);
    // The message people see, not a field error a download cannot show.
    expect((refused.body as { message: string }).message).toContain(
      'more than 2,000 rows',
    );
    const csv = await csvRows(big.admin, 'plant-register/export?format=csv');
    expect(csv.rows).toHaveLength(REPORT_EXPORT_LIMITS.pdf + 1);
  });
});
