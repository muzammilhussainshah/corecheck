import type {
  AuditEvent,
  Paginated,
  UserDetail,
  UserImportCommit,
  UserImportDetail,
  UserImportSummary,
} from '@corecheck/shared';
import { USER_IMPORT_BATCH } from '@corecheck/shared';
import ExcelJS from 'exceljs';
import type { ApiClient } from './support/fixtures.js';
import {
  activate,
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

const HEADER =
  'First Name,Last Name,Role,Assigned Sites,Assigned Teams,Disciplines,Account Status,Email';

describe('User import (FRD 19.3)', () => {
  let t: TestApp;
  let staff: Awaited<ReturnType<typeof staffSession>>;
  let org: OrganisationFixture;
  let siteId: string;
  let siteName: string;
  let otherSite: string;
  let teamName: string;
  let manager: Awaited<ReturnType<typeof createActiveUser>>;

  const upload = async (agent: ApiClient, ...lines: string[]) =>
    (
      await agent
        .post('/user-imports')
        .attach('file', Buffer.from([HEADER, ...lines].join('\n')), {
          filename: 'users.csv',
          contentType: 'text/csv',
        })
        .expect(201)
    ).body as UserImportDetail;
  const commit = async (agent: ApiClient, id: string) =>
    (await agent.post(`/user-imports/${id}/commit`).expect(200))
      .body as UserImportCommit;
  const open = async (agent: ApiClient, id: string) =>
    (await agent.get(`/user-imports/${id}`).expect(200))
      .body as UserImportDetail;

  beforeAll(async () => {
    t = await createTestApp();
    staff = await staffSession(t, await createStaffAccount(t));
    org = await setUpOrganisation(t, staff, { seatLimit: 100 });
    siteName = `Site ${uid()}`;
    otherSite = `Other ${uid()}`;
    teamName = `Team, ${uid()}`;
    siteId = await createSite(org.admin, siteName);
    await createSite(org.admin, otherSite);
    await createTeam(org.admin, teamName);
    manager = await createActiveUser(t, org.admin, {
      firstName: 'Mia',
      lastName: 'Manager',
      roleId: org.roleIds.manager,
      siteIds: [siteId],
    });
  });
  afterAll(() => t.close());

  it('offers a template with only the values the user may assign (IMP-002)', async () => {
    const allowed = async (agent: ApiClient) => {
      const response = await agent
        .get('/user-imports/template')
        .buffer(true)
        .parse((res, done) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(response.body as ExcelJS.Buffer);
      const column = (index: number) =>
        (
          workbook.getWorksheet('Allowed values')!.getColumn(index)
            .values as string[]
        )
          .slice(2)
          .filter(Boolean);
      return { roles: column(1), sites: column(2) };
    };
    const admin = await allowed(org.admin);
    expect(admin.roles).toContain('Admin');
    expect(admin.sites).toEqual(expect.arrayContaining([siteName, otherSite]));
    const mine = await allowed(manager.client);
    expect(mine.roles).toContain('Operative');
    expect(mine.roles).not.toContain('Admin');
    expect(mine.sites).toEqual([siteName]);
  });

  it('previews, creates usernames and PINs once, and keeps the rest for correction (IUS-001, IUS-002, IMP-003 to IMP-007)', async () => {
    const preview = await upload(
      org.admin,
      `Ola,Import,operative,"${siteName}, ${otherSite}","${teamName}",Electrical,,ola.${uid()}@example.com`,
      'Ines,Inactive,Technician,,,,Inactive,',
      ',Nameless,Pilot,Nowhere,No team,No trade,Locked,not-an-email',
    );
    expect(preview.rows.map((row) => [row.rowNumber, row.status])).toEqual([
      [2, 'valid'],
      [3, 'valid'],
      [4, 'invalid'],
    ]);
    expect(preview.rows[2]!.problems).toEqual([
      'First name is required.',
      'Enter a valid email address.',
      'Role "Pilot" was not found.',
      'Site "Nowhere" was not found.',
      'Team "No team" was not found.',
      'Discipline "No trade" was not found.',
      'Account Status must be Active or Inactive.',
    ]);
    const search = async (term: string) =>
      (await org.admin.get(`/users?search=${term}`).expect(200))
        .body as Paginated<UserDetail>;
    expect((await search('Ola Import')).total).toBe(0);

    const first = await commit(org.admin, preview.id);
    expect(first).toMatchObject({
      remaining: 0,
      created: [
        { rowNumber: 2, name: 'Ola Import' },
        { rowNumber: 3, name: 'Ines Inactive' },
      ],
    });
    const { client } = await activate(t, first.created[0]!.credentials);
    await client.get('/auth/me').expect(200);
    const ola = (await search('Ola Import')).items[0]!;
    expect(ola).toMatchObject({
      status: 'active',
      role: { name: 'Operative' },
    });
    expect(ola.sites.map((site) => site.name).sort()).toEqual(
      [siteName, otherSite].sort(),
    );
    expect(ola.teams.map((team) => team.name)).toEqual([teamName]);
    expect(ola.disciplines.map((item) => item.name)).toEqual(['Electrical']);
    expect((await search('Ines Inactive')).items[0]!.status).toBe('inactive');

    // The PINs are nowhere to be read again.
    const after = await open(org.admin, preview.id);
    expect(after.rows[0]).toMatchObject({
      status: 'imported',
      user: { id: ola.id, username: ola.username },
    });
    const stored = JSON.stringify(
      await t.dataSource.query(
        'select r.*, i.* from corecheck.user_import_rows r join corecheck.user_imports i on i.id = r.import_id where i.id = $1',
        [preview.id],
      ),
    );
    for (const { credentials } of first.created)
      expect(stored + JSON.stringify(after)).not.toContain(
        `"${credentials.temporaryPin}"`,
      );

    const report = await org.admin
      .get(`/user-imports/${preview.id}/report`)
      .expect(200);
    expect(report.text).toContain('Role ""Pilot"" was not found.');
    expect(report.text).not.toContain('Ola');

    const corrected = (
      await org.admin
        .patch(`/user-imports/${preview.id}/rows/${after.rows[2]!.id}`, {
          data: { firstName: 'Nia', lastName: 'Fixed', role: 'Supervisor' },
        })
        .expect(200)
    ).body as UserImportDetail;
    expect(corrected.rows[2]).toMatchObject({ status: 'valid', problems: [] });
    expect((await commit(org.admin, preview.id)).created).toHaveLength(1);
    // Committing again creates nobody twice.
    expect(await commit(org.admin, preview.id)).toEqual({
      created: [],
      remaining: 0,
    });

    const imports = (await org.admin.get('/user-imports').expect(200))
      .body as UserImportSummary[];
    expect(imports.find((item) => item.id === preview.id)).toMatchObject({
      fileName: 'users.csv',
      counts: { imported: 3, invalid: 0 },
    });
    const audit = (
      await org.admin.get('/audit-events?category=user').expect(200)
    ).body as Paginated<AuditEvent>;
    expect(
      audit.items.filter((event) => event.action === 'user.imported'),
    ).toHaveLength(2);
  });

  it('warns about a repeated name and rejects a repeated email', async () => {
    const email = `dup.${uid()}@example.com`;
    const last = `Twin${uid()}`;
    const preview = await upload(
      org.admin,
      `Sam,${last},Operative,,,,,${email}`,
      `sam,${last},Operative,,,,,`,
      `Alex,${last},Operative,,,,,${email.toUpperCase()}`,
      'Mia,Manager,Operative,,,,,',
    );
    expect(preview.rows.map((row) => row.status)).toEqual([
      'valid',
      'warning',
      'invalid',
      'warning',
    ]);
    expect(preview.rows[3]!.warnings[0]).toContain(manager.username);
    const change = async (index: number, body: object) =>
      (
        await org.admin
          .patch(
            `/user-imports/${preview.id}/rows/${preview.rows[index]!.id}`,
            body,
          )
          .expect(200)
      ).body as UserImportDetail;
    // Leaving out the first row frees its email and name for the others.
    const without = await change(0, { skipped: true });
    expect(without.rows.map((row) => row.status)).toEqual([
      'skipped',
      'valid',
      'valid',
      'warning',
    ]);
    const back = await change(0, { skipped: false });
    expect(back.rows[0]!.status).toBe('valid');
    expect(back.rows[2]!.status).toBe('invalid');
    await change(1, { confirmed: true });
    expect((await commit(org.admin, preview.id)).created).toHaveLength(2);
    const after = await open(org.admin, preview.id);
    expect(after.counts).toMatchObject({ imported: 2, invalid: 1, warning: 1 });
  });

  it('holds a Manager to their own sites and non-privileged roles (IUS-003, IUS-004)', async () => {
    const preview = await upload(
      manager.client,
      `Priv,One,Admin,${siteName},,,,`,
      `Out,Side,Operative,${otherSite},,,,`,
      'No,Site,Operative,,,,,',
      `Fine,Person,Operative,${siteName},,,,`,
    );
    expect(preview.rows.map((row) => row.problems)).toEqual([
      ['Only an Admin can assign the privileged role Admin.'],
      [`Site "${otherSite}" is outside the sites you are assigned to.`],
      ['Assigned Sites must have at least one of your sites.'],
      [],
    ]);
    expect((await commit(manager.client, preview.id)).created).toMatchObject([
      { name: 'Fine Person' },
    ]);

    // An Admin's file is not theirs to read, nor another organisation's.
    const adminFile = await upload(org.admin, 'Al,Pha,Admin,,,,,');
    const list = (await manager.client.get('/user-imports').expect(200))
      .body as UserImportSummary[];
    expect(list.map((item) => item.id)).toEqual([preview.id]);
    await manager.client.get(`/user-imports/${adminFile.id}`).expect(404);
    await manager.client
      .post(`/user-imports/${adminFile.id}/commit`)
      .expect(404);
    const stranger = await setUpOrganisation(t, staff);
    await stranger.admin.get(`/user-imports/${adminFile.id}`).expect(404);
    await stranger.admin
      .post(`/user-imports/${adminFile.id}/commit`)
      .expect(404);
    expect(
      (await stranger.admin.get('/user-imports').expect(200)).body,
    ).toEqual([]);

    const operative = await createActiveUser(t, org.admin, {
      firstName: 'Opal',
      lastName: 'Operative',
      roleId: org.roleIds.operative,
      siteIds: [siteId],
    });
    await operative.client.get('/user-imports').expect(403);
    await operative.client.get('/user-imports/template').expect(403);
  });

  it('never exceeds the licensed seats; the rest wait (IAD-005)', async () => {
    const small = await setUpOrganisation(t, staff, { seatLimit: 2 });
    const preview = await upload(
      small.admin,
      'First,Seat,Operative,,,,,',
      'Second,Seat,Operative,,,,,',
      'Third,Seat,Operative,,,,,',
      'Spare,Person,Operative,,,,Inactive,',
    );
    expect(preview.seats).toEqual({ available: 1, needed: 3 });
    const result = await commit(small.admin, preview.id);
    expect(result.created.map((user) => user.name)).toEqual([
      'First Seat',
      'Spare Person',
    ]);
    expect(result.remaining).toBe(0);
    const after = await open(small.admin, preview.id);
    expect(after.counts).toMatchObject({ imported: 2, valid: 2 });
    expect(after.rows[1]!.problems[0]).toContain('All licensed seats');

    // Trying again while still full changes nothing and is not logged twice.
    expect((await commit(small.admin, preview.id)).created).toEqual([]);
    const events = (
      await small.admin.get('/audit-events?category=seat_limit').expect(200)
    ).body as Paginated<AuditEvent>;
    expect(events.total).toBe(1);

    await small.admin
      .post(`/users/${after.rows[0]!.user!.id}/deactivate`)
      .expect(200);
    expect((await commit(small.admin, preview.id)).created).toMatchObject([
      { name: 'Second Seat' },
    ]);
  });

  it('creates a large file over several requests', async () => {
    const count = USER_IMPORT_BATCH + 3;
    const preview = await upload(
      org.admin,
      ...Array.from(
        { length: count },
        (_, index) => `Bulk,Person${index},Operative,,,,,`,
      ),
    );
    const first = await commit(org.admin, preview.id);
    expect(first.created).toHaveLength(USER_IMPORT_BATCH);
    expect(first.remaining).toBe(3);
    const second = await commit(org.admin, preview.id);
    expect(second.created).toHaveLength(3);
    expect(second.remaining).toBe(0);
  });

  it('refuses files it cannot use', async () => {
    const refused = async (csv: string, filename = 'users.csv') =>
      (
        await org.admin
          .post('/user-imports')
          .attach('file', Buffer.from(csv), filename)
          .expect(400)
      ).body.fieldErrors[0].message as string;
    expect(await refused('First Name,Role\nA,Operative')).toContain(
      'no Last Name column',
    );
    expect(await refused(HEADER)).toBe('The file has no user rows.');
    expect(await refused('x', 'users.pdf')).toContain('.xlsx');
    expect(
      await refused(
        [HEADER, ...Array.from({ length: 501 }, () => 'A,B,Operative')].join(
          '\n',
        ),
      ),
    ).toContain('up to 500 users');
  });
});
