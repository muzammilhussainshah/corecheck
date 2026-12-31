import type {
  AuditEvent,
  Paginated,
  PlantSaved,
  PlantSummary,
} from '@corecheck/shared';
import type { ApiClient } from './support/fixtures.js';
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

describe('Operational audit and export (FRD 20, Appendix C)', () => {
  let t: TestApp;
  let org: OrganisationFixture;
  let other: OrganisationFixture;
  let manager: ApiClient;
  let near: PlantSummary;
  let far: PlantSummary;

  const id = async (agent: ApiClient, url: string, body: object) =>
    ((await agent.post(url, body).expect(201)).body as { id: string }).id;
  const events = async (agent: ApiClient, query = '') =>
    (await agent.get(`/audit-events?pageSize=100${query}`).expect(200))
      .body as Paginated<AuditEvent>;

  beforeAll(async () => {
    t = await createTestApp();
    const staff = await staffSession(t, await createStaffAccount(t));
    org = await setUpOrganisation(t, staff);
    other = await setUpOrganisation(t, staff);
    const mine = await createSite(org.admin);
    const theirs = await createSite(org.admin);
    manager = (
      await createActiveUser(t, org.admin, {
        firstName: 'Mo',
        lastName: 'Manager',
        roleId: org.roleIds.manager,
        siteIds: [mine],
      })
    ).client;
    const plantTypeId = await id(org.admin, '/config/plant-types', {
      name: 'Crane',
    });
    const companyId = await id(org.admin, '/config/plant-companies', {
      kind: 'hire_company',
      name: 'Hire Co',
    });
    const plant = async (siteId: string) =>
      (
        (
          await org.admin
            .post('/plants', {
              name: `Crane ${uid()}`,
              plantTypeId,
              ownership: 'hired',
              companyId,
              siteId,
            })
            .expect(201)
        ).body as PlantSaved
      ).plant;
    near = await plant(mine);
    far = await plant(theirs);
    await org.admin.get('/plants/export?format=csv').expect(200);
  });
  afterAll(() => t.close());

  it('shows a Manager the work at their own sites and no security entries', async () => {
    const seen = await events(manager);
    const ids = seen.items.map((event) => event.entityId);
    expect(ids).toContain(near.id);
    expect(ids).not.toContain(far.id);
    expect(
      seen.items.filter((event) =>
        /^(auth|user|site|role)\./.test(event.action),
      ),
    ).toEqual([]);
    // Someone else's export covers other sites; the Manager's own is theirs.
    expect(seen.items.some((e) => e.action === 'plant.exported')).toBe(false);
    await manager.get('/plants/export?format=csv').expect(200);
    expect(
      (await events(manager)).items.some((e) => e.action === 'plant.exported'),
    ).toBe(true);
    // Asking for a security activity by name does not get round it.
    expect((await events(manager, '&category=user')).total).toBe(0);
    await manager.get('/audit-events?view=security').expect(403);
    await manager.get('/audit-events/export?view=security').expect(403);
  });

  it('separates the two views for an Admin, across every site', async () => {
    const operational = await events(org.admin, '&view=operational');
    expect(operational.items.map((event) => event.entityId)).toEqual(
      expect.arrayContaining([near.id, far.id]),
    );
    expect(operational.items.some((e) => e.action === 'user.created')).toBe(
      false,
    );
    const security = await events(org.admin, '&view=security');
    expect(security.items.some((e) => e.action === 'user.created')).toBe(true);
    expect(security.items.some((e) => e.action === 'plant.created')).toBe(
      false,
    );
    expect((await events(other.admin, '&view=operational')).total).toBe(0);
  });

  it('exports what the user may see, with who and when, and records it', async () => {
    const mine = await manager
      .get('/audit-events/export?format=csv&category=plant')
      .expect(200);
    expect(mine.text).toContain('Operational audit');
    expect(mine.text).toContain('Activity: Plant');
    expect(mine.text).toContain(near.assetId);
    expect(mine.text).not.toContain(far.assetId);
    expect(mine.headers['x-filename']).toMatch(/^operational-audit-.*\.csv$/);

    const all = await org.admin
      .get('/audit-events/export?format=csv&view=security')
      .expect(200);
    expect(all.text).toContain('User created');
    await org.admin.get('/audit-events/export').expect(200);
    const logged = await events(org.admin, '&category=audit');
    expect(logged.total).toBe(3);
  });

  it('is closed to roles without an audit permission', async () => {
    const supervisor = await createActiveUser(t, org.admin, {
      firstName: 'Su',
      lastName: 'Pervisor',
      roleId: org.roleIds.supervisor,
    });
    await supervisor.client.get('/audit-events').expect(403);
    await supervisor.client.get('/audit-events/export').expect(403);
  });
});
