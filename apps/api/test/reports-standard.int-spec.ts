import ExcelJS from 'exceljs';
import type {
  CheckDetail,
  CheckTemplateDetail,
  DashboardSummary,
  DefectDetail,
  PlantDocument,
  PlantReception,
  PlantSaved,
  ReportPage,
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

const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n',
);
/** Today moved by whole days, where the organisation is (Europe/London). */
const day = (offset: number): string => {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
  }).format(new Date());
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};

/** Each of the 16 standard reports against records made through the API. */
describe('Standard reports (FRD 18.1)', () => {
  let t: TestApp;
  let org: OrganisationFixture;
  let siteId: string;
  let otherSite: string;
  let operative: { client: ApiClient; id: string };
  let supervisor: ApiClient;
  const plants = {} as Record<
    'crane' | 'dumper' | 'fresh' | 'far',
    PlantSaved['plant']
  >;
  const checks = {} as Record<
    'failed' | 'passed' | 'late' | 'due' | 'undated' | 'overdue' | 'cancelled' | 'far',
    CheckDetail
  >;
  let defect: DefectDetail;
  let openRef: string;
  let templateId: string;
  let expiring: PlantDocument;
  let insurance: string;

  const id = async (url: string, body: object) =>
    ((await org.admin.post(url, body).expect(201)).body as { id: string }).id;
  const report = async (path: string, client: ApiClient = org.admin) =>
    (await client.get(`/reports/${path}`).expect(200)).body as ReportPage;
  /** Rows as objects by column heading. */
  const rows = (page: ReportPage) =>
    page.items.map((row) =>
      Object.fromEntries(page.columns.map((name, i) => [name, row.cells[i]!])),
    );
  const template = async (body: object, questions: object[]) => {
    const created = (
      await org.admin
        .post('/templates', { approvalMode: 'automatic', ...body })
        .expect(201)
    ).body as CheckTemplateDetail;
    await org.admin
      .put(`/templates/${created.id}/draft`, { questions })
      .expect(200);
    await org.admin.post(`/templates/${created.id}/publish`, {}).expect(200);
    return created.id;
  };
  const submit = async (
    client: ApiClient,
    checkId: string,
    questionId: string,
    value: string,
  ) => {
    await client
      .put(`/checks/${checkId}/answers`, {
        answers: [{ questionId, value, comment: 'Seen' }],
      })
      .expect(200);
    await client.post(`/checks/${checkId}/submit`, {}).expect(200);
  };

  beforeAll(async () => {
    t = await createTestApp();
    org = await setUpOrganisation(
      t,
      await staffSession(t, await createStaffAccount(t)),
    );
    siteId = await createSite(org.admin, 'North Yard');
    otherSite = await createSite(org.admin, 'South Yard');
    const user = (role: 'operative' | 'supervisor', siteIds: string[]) =>
      createActiveUser(t, org.admin, {
        firstName: role === 'operative' ? 'Olga' : 'Sue',
        lastName: 'North',
        roleId: org.roleIds[role],
        siteIds,
      });
    operative = await user('operative', [siteId, otherSite]);
    supervisor = (await user('supervisor', [siteId])).client;

    const typeId = await id('/config/plant-types', { name: 'Crane' });
    const plainType = await id('/config/plant-types', { name: 'Dumper' });
    const companyId = await id('/config/plant-companies', {
      kind: 'hire_company',
      name: 'Hire Co',
    });
    const loler = await id('/config/document-types', {
      name: 'LOLER',
      warningDays: 30,
    });
    insurance = await id('/config/document-types', {
      name: 'Insurance',
      warningDays: 30,
    });
    await org.admin
      .put(`/config/plant-types/${typeId}/required-documents`, {
        documentTypeIds: [loler, insurance],
      })
      .expect(200);
    const plant = async (name: string, plantTypeId: string, site = siteId) =>
      (
        (
          await org.admin
            .post('/plants', {
              name,
              plantTypeId,
              ownership: 'hired',
              companyId,
              siteId: site,
            })
            .expect(201)
        ).body as PlantSaved
      ).plant;
    plants.crane = await plant('Crane', typeId);
    plants.dumper = await plant('Dumper', plainType);
    plants.fresh = await plant('Fresh dumper', plainType);
    plants.far = await plant('Far dumper', plainType, otherSite);

    // Crane: LOLER expires soon, Insurance missing.
    expiring = (
      await org.admin
        .post(`/plants/${plants.crane.id}/documents`)
        .field('documentTypeId', loler)
        .field('reference', 'LOL-1')
        .field('expiresOn', day(10))
        .attach('file', PDF, { filename: 'loler.pdf' })
        .expect(201)
    ).body as PlantDocument;
    await org.admin.post(`/documents/${expiring.id}/verify`).expect(200);

    // Receptions: the crane's waits on its document, the dumpers' pass.
    const receptionId = await template({ name: `Reception ${uid()}` }, [
      { id: 'body', text: 'Body sound', type: 'pass_fail' },
    ]);
    for (const item of [plants.crane, plants.dumper, plants.far]) {
      const { current } = (
        await org.admin
          .post(`/plants/${item.id}/reception`, { templateId: receptionId })
          .expect(201)
      ).body as PlantReception;
      await operative.client
        .put(`/receptions/${current!.id}/answers`, {
          answers: [{ questionId: 'body', value: 'pass' }],
        })
        .expect(200);
      await operative.client
        .post(`/receptions/${current!.id}/submit`)
        .expect(200);
    }

    templateId = await template(
      { name: 'Hydraulic service', purpose: 'maintenance' },
      [
        {
          id: 'hoses',
          text: 'Hoses intact',
          type: 'pass_fail',
          defectSeverity: 'minor',
          offlineOnFail: true,
        },
      ],
    );
    const daily = await template({ name: 'Daily', purpose: 'operational' }, [
      {
        id: 'lights',
        text: 'Lights work',
        type: 'pass_fail',
        defectSeverity: 'major',
      },
    ]);
    const check = async (
      dueOn: string | undefined,
      template = templateId,
      plantId = plants.dumper.id,
    ) =>
      (
        await org.admin
          .post('/checks', {
            plantId,
            templateId: template,
            assigneeUserId: operative.id,
            dueOn,
          })
          .expect(201)
      ).body as CheckDetail;
    checks.passed = await check(day(1), daily);
    checks.late = await check(day(0), daily);
    checks.failed = await check(day(0));
    checks.due = await check(day(3), daily);
    checks.undated = await check(undefined, daily);
    checks.overdue = await check(day(0), daily);
    checks.cancelled = await check(day(0), daily);
    checks.far = await check(day(2), daily, plants.far.id);
    // A due date can pass only with time, so these are moved back.
    await t.dataSource.query(
      `update corecheck.checks set due_on = $1::date where id = any($2::uuid[])`,
      [day(-4), [checks.overdue.id, checks.late.id]],
    );
    await org.admin
      .post(`/checks/${checks.cancelled.id}/cancel`, { reason: 'Not needed' })
      .expect(200);
    await submit(operative.client, checks.passed.id, 'lights', 'pass');
    await submit(operative.client, checks.late.id, 'lights', 'fail');
    await submit(operative.client, checks.failed.id, 'hoses', 'fail');

    // The hose Defect goes through to closure and return to service.
    const raised = (
      await org.admin.get(`/checks/${checks.failed.id}`).expect(200)
    ).body as CheckDetail;
    const url = `/defects/${raised.defectsRaised[0]!.id}`;
    openRef = (
      (await org.admin.get(`/checks/${checks.late.id}`).expect(200))
        .body as CheckDetail
    ).defectsRaised[0]!.ref;
    const verificationId = await template(
      { name: 'Repair check', purpose: 'defect_verification' },
      [{ id: 'fixed', text: 'Repaired', type: 'pass_fail' }],
    );
    await org.admin.post(`${url}/start`).expect(200);
    await org.admin
      .post(`${url}/work`, { correctiveAction: 'Replaced hose' })
      .expect(200);
    const started = (
      await org.admin
        .post(`${url}/verification`, { templateId: verificationId })
        .expect(200)
    ).body as DefectDetail;
    await submit(org.admin, started.verificationCheck!.id, 'fixed', 'pass');
    defect = (await org.admin.post(`${url}/close`, { note: 'Tight' }).expect(200))
      .body as DefectDetail;
    await org.admin
      .post(`/plants/${plants.dumper.id}/return-to-service`, {
        note: 'Hose replaced',
      })
      .expect(200);
  });
  afterAll(() => t.close());

  it('shows reception progress, approver and exceptions, and plant not started', async () => {
    const page = await report('plant-reception');
    const byAsset = Object.fromEntries(
      rows(page).map((row) => [row['System Asset ID'], row]),
    );
    expect(page.total).toBe(4);
    expect(byAsset[plants.crane.assetId]).toMatchObject({
      'Reception status': 'Awaiting approval',
      'Submitted by': 'Olga North',
      Approver: '',
      'Plant status': 'Restricted/Offline',
    });
    expect(byAsset[plants.crane.assetId]!.Exceptions).toContain('Insurance');
    expect(byAsset[plants.dumper.assetId]).toMatchObject({
      'Reception status': 'Approved',
      Approver: 'Automatic',
      Exceptions: '',
    });
    expect(byAsset[plants.fresh.assetId]).toMatchObject({
      'Reception status': 'Not started',
      Assigned: '',
    });
    const waiting = await report('plant-reception?receptionStatus=not_started');
    expect(waiting.items.map((row) => row.record)).toEqual([
      { kind: 'plant_reception', id: plants.fresh.id },
    ]);
    expect((await report('plant-reception?receptionStatus=approved')).total).toBe(2);
  });

  it('shows each plant’s status now and every change behind it', async () => {
    const page = await report(`plant-status?assetId=${plants.dumper.assetId}`);
    const list = rows(page);
    expect(list.map((row) => row['Changed to'])).toEqual([
      'Approved/Online',
      'Restricted/Offline',
      'Approved/Online',
      'Pending Reception',
    ]);
    expect(new Set(list.map((row) => row['Status now']))).toEqual(
      new Set(['Approved/Online']),
    );
    expect(list[0]).toMatchObject({ Note: 'Hose replaced' });
    expect(list[1]!.Note).toContain('Hoses intact');
    expect(new Set(page.items.map((row) => row.id)).size).toBe(4);
    // The newest change is always the status the plant has now.
    const all = rows(await report('plant-status?pageSize=100'));
    for (const plant of Object.values(plants)) {
      const newest = all.find((row) => row['System Asset ID'] === plant.assetId)!;
      expect(newest['Changed to']).toBe(newest['Status now']);
    }
  });

  it('tells a plant’s maintenance story: checks, Defects and return to service', async () => {
    const page = await report(
      `maintenance-history?assetId=${plants.dumper.assetId}`,
    );
    const story = rows(page).map((row) => `${row.Activity}: ${row.Outcome}`);
    // Everything but the daily (operational) checks, which Check History has.
    expect(story.sort()).toEqual(
      [
        'Plant status: Returned to service',
        'Defect: Closed',
        'Defect verification: Passed',
        'Defect: Work recorded',
        'Plant status: Taken out of service',
        'Defect: Raised',
        'Maintenance: Failed',
        'Defect: Raised',
        'Plant status: Approved for use',
      ].sort(),
    );
    const maintenance = await report('maintenance-history?activity=maintenance');
    expect(maintenance.items.map((row) => row.record)).toEqual([
      { kind: 'check', id: checks.failed.id },
    ]);
    const service = await report('maintenance-history?activity=service');
    expect(service.items[0]!.record.kind).toBe('plant_history');
    const defects = await report('maintenance-history?activity=defect');
    expect(defects.items[0]!.record).toEqual({ kind: 'defect', id: defect.id });
  });

  it('separates due from overdue checks, as the dashboard does (SCH-007, DSH-AC-01)', async () => {
    const due = await report('due-checks');
    expect(due.items.map((row) => row.record.id)).toEqual([
      checks.far.id,
      checks.due.id,
      checks.undated.id,
    ]);
    expect(rows(due)[1]).toMatchObject({
      Due: day(3),
      'Days left': '3',
      Progress: 'Not started',
      'Assigned to': 'Olga North',
    });
    expect(
      (await report(`due-checks?from=${day(3)}&to=${day(3)}`)).total,
    ).toBe(1);
    const late = await report('overdue-checks');
    expect(late.items.map((row) => row.record.id)).toEqual([checks.overdue.id]);
    expect(rows(late)[0]).toMatchObject({ Due: day(-4), 'Days overdue': '4' });

    const dashboard = (await org.admin.get('/dashboard').expect(200))
      .body as DashboardSummary;
    expect(late.total).toBe(dashboard.checks!.overdue);
    expect(
      (
        await report(
          `due-checks?from=${dashboard.period.today}&to=${dashboard.period.monthEnd}`,
        )
      ).total,
    ).toBe(dashboard.checks!.dueThisMonth);
  });

  it('counts check compliance so that every count opens the checks behind it', async () => {
    const page = await report('check-compliance');
    const daily = rows(page).find(
      (row) => row.Template === 'Daily' && row.Site === 'North Yard',
    )!;
    expect(daily).toMatchObject({
      'All checks': '6',
      Completed: '2',
      'Completed late': '1',
      Due: '2',
      Overdue: '1',
      Cancelled: '1',
      Failed: '1',
      // 2 of the 3 whose time has come; 1 of the 2 submitted.
      'Completion rate': '67%',
      'Failure rate': '50%',
    });
    expect(page.total).toBe(page.items.length);
    for (const [index, row] of page.items.entries()) {
      expect(row.record.kind).toBe('check_group');
      const [site, template] = row.record.id.split(':');
      const query = `check-history?siteId=${site}&templateId=${template}`;
      expect((await report(query)).total).toBe(
        Number(rows(page)[index]!['All checks']),
      );
    }
    // The same period in both, too.
    const period = `from=${day(0)}&to=${day(0)}`;
    const inPeriod = rows(await report(`check-compliance?${period}`));
    expect(
      inPeriod.reduce((sum, row) => sum + Number(row['All checks']), 0),
    ).toBe((await report(`check-history?${period}`)).total);

    const file = await org.admin
      .get('/reports/check-compliance/export?format=xlsx')
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file.body as never);
    const last = workbook.worksheets[0]!.lastRow!;
    // A number in Excel, so it can be added up.
    expect(typeof last.getCell(page.columns.indexOf('All checks') + 1).value).toBe('number');
  });

  it('lists completed checks with their timing, and failed checks with what followed', async () => {
    const completed = rows(
      await report(`completed-checks?templateId=${templateId}`),
    );
    expect(completed).toHaveLength(1);
    const byRef = Object.fromEntries(
      rows(await report('completed-checks')).map((row) => [row.Check, row]),
    );
    expect(byRef[checks.passed.ref]).toMatchObject({
      Timing: 'On time',
      Result: 'Passed',
      Status: 'Completed',
      'Submitted by': 'Olga North',
    });
    expect(byRef[checks.late.ref]).toMatchObject({ Timing: 'Late' });
    expect(Object.keys(byRef)).not.toContain(checks.due.ref);

    const failed = await report('failed-checks');
    const failures = Object.fromEntries(
      rows(failed).map((row) => [row.Check, row]),
    );
    expect(failed.total).toBe(2);
    expect(failures[checks.failed.ref]).toMatchObject({
      'Failed answers': 'Hoses intact',
      'Defects raised': `${defect.ref} (Minor, closed)`,
      'Took plant Offline': 'Yes',
      'Plant status now': 'Approved/Online',
    });
    expect(failures[checks.late.ref]).toMatchObject({
      'Defects raised': `${openRef} (Major, open)`,
      'Took plant Offline': 'No',
    });
  });

  it('separates open from closed Defects with their verification', async () => {
    const open = await report('open-defects');
    expect(rows(open)).toMatchObject([
      { Defect: openRef, Severity: 'Major', Status: 'Open', 'Days open': '0' },
    ]);
    expect((await report('open-defects?defectStatus=in_progress')).total).toBe(0);
    const closed = await report(`closed-defects?from=${day(0)}&to=${day(0)}`);
    expect(rows(closed)).toMatchObject([
      {
        Defect: defect.ref,
        'Corrective action': 'Replaced hose',
        'Verification check': defect.verificationCheck!.ref,
        'Closing note': 'Tight',
        'Days to close': '0',
      },
    ]);
    expect(rows(closed)[0]!['Verified by']).toBeTruthy();
    expect(open.total + closed.total).toBe(
      (await report('defect-register')).total,
    );
  });

  it('lists documents, those expiring and those missing, as the dashboard counts them', async () => {
    const register = await report('document-register');
    expect(rows(register)).toMatchObject([
      {
        'Document type': 'LOLER',
        Reference: 'LOL-1',
        Status: 'Approaching Expiry',
        Mandatory: 'Yes',
        Verification: 'Verified',
        Expires: day(10),
      },
    ]);
    expect(register.items[0]!.record).toEqual({
      kind: 'plant_documents',
      id: plants.crane.id,
    });
    const soon = await report('expiring-documents');
    expect(rows(soon)).toMatchObject([
      { 'Document type': 'LOLER', 'Days left': '10', 'Warning days': '30' },
    ]);
    const missing = await report('missing-documents');
    expect(rows(missing)).toMatchObject([
      {
        'System Asset ID': plants.crane.assetId,
        'Document type': 'Insurance',
        'Document status': 'Missing',
      },
    ]);
    expect(
      (await report(`missing-documents?documentTypeId=${insurance}&documentState=expired`)).total,
    ).toBe(0);

    const dashboard = (await org.admin.get('/dashboard').expect(200))
      .body as DashboardSummary;
    expect(soon.total).toBe(dashboard.documents!.approachingExpiry);
    expect(new Set(missing.items.map((row) => row.record.id)).size).toBe(
      dashboard.documents!.plantNotValid,
    );
  });

  it('keeps every one of them inside the viewer’s sites (RPT-002)', async () => {
    const all = await org.admin.get('/reports').expect(200);
    expect(all.body).toHaveLength(16);
    const mine = (await supervisor.get('/reports').expect(200)).body as string[];
    expect(mine).toHaveLength(16);
    for (const key of mine) {
      const page = await report(`${key}?pageSize=100`, supervisor);
      const text = JSON.stringify(page.items);
      expect(text).not.toContain('South Yard');
      expect(text).not.toContain(plants.far.assetId);
    }
    expect((await report('due-checks', supervisor)).total).toBe(2);
  });
});
