import type supertest from 'supertest';
import type {
  CheckDetail,
  CheckTemplateDetail,
  DefectDetail,
  NotificationDelivery,
  NotificationList,
  NotificationPreferences,
  NotificationRule,
  NotificationSettings,
  Paginated,
  PlantSaved,
  SaveTemplateDraftInput,
} from '@corecheck/shared';
import { ComplianceSweepService } from '../src/plants/compliance-sweep.service.js';
import { DeliverySweepService } from '../src/notifications/delivery-sweep.service.js';
import { MAX_DELIVERY_ATTEMPTS } from '../src/notifications/delivery.service.js';
import {
  EmailSender,
  LogEmailSender,
  LogPushSender,
  PushSender,
} from '../src/notifications/senders.js';
import {
  type ApiClient,
  createActiveUser,
  createSite,
  createStaffAccount,
  type OrganisationFixture,
  setUpOrganisation,
  signIn,
  staffSession,
  uid,
} from './support/fixtures.js';
import {
  createTestApp,
  TEST_BREVO_WEBHOOK_SECRET,
  type TestApp,
} from './support/test-app.js';

type Agent = ReturnType<typeof supertest.agent>;
type Question = NonNullable<SaveTemplateDraftInput['questions']>[number];
type User = { client: ApiClient; id: string; username: string; pin: string };

const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');
const TOKEN = (label: string) => `fcm-token-${label}-${uid()}-0123456789abcdef`;

/** Notifications by email, push and in the app (FRD 17, NTF-001..007). */
describe('Notifications (FRD 17)', () => {
  let t: TestApp;
  let staff: Agent;
  let org: OrganisationFixture;
  let siteId: string;
  let otherSiteId: string;
  let typeId: string;
  let hireId: string;
  let supervisor: User;
  let manager: User;
  let otherManager: User;
  let technician: User;
  let operative: User;
  let email: LogEmailSender;
  let push: LogPushSender;
  let delivery: DeliverySweepService;
  let templateId: string;

  const id = async (url: string, body: object) =>
    ((await org.admin.post(url, body).expect(201)).body as { id: string }).id;

  const deliver = () => delivery.sweepOrg(org.orgId);

  const plant = async (site = siteId) => {
    const created = (
      (
        await org.admin
          .post('/plants', {
            name: `Dumper ${uid()}`,
            plantTypeId: typeId,
            ownership: 'hired',
            companyId: hireId,
            siteId: site,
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

  const publish = async (questions: Question[]) => {
    const created = (
      await org.admin
        .post('/templates', { name: `Daily ${uid()}`, purpose: 'operational' })
        .expect(201)
    ).body as CheckTemplateDetail;
    await org.admin.put(`/templates/${created.id}/draft`, { questions }).expect(200);
    await org.admin.post(`/templates/${created.id}/publish`, {}).expect(200);
    return created.id;
  };

  /** A failed check that raises a Critical Defect on new plant at the site. */
  const raiseDefect = async (site = siteId, by?: User) => {
    const inspector = by ?? operative;
    const item = await plant(site);
    const check = (
      await org.admin
        .post('/checks', { plantId: item.id, templateId, assigneeUserId: inspector.id })
        .expect(201)
    ).body as CheckDetail;
    await inspector.client
      .put(`/checks/${check.id}/answers`, {
        answers: [{ questionId: 'brakes', value: 'fail', comment: 'Pedal sinks' }],
      })
      .expect(200);
    const submitted = (await inspector.client.post(`/checks/${check.id}/submit`).expect(200))
      .body as CheckDetail;
    return { item, defectId: submitted.defectsRaised[0]!.id };
  };

  const inbox = async (client: ApiClient) =>
    (await client.get('/notifications').expect(200)).body as NotificationList;

  const history = async (client: ApiClient, query = '') =>
    (await client.get(`/notifications/deliveries?pageSize=100${query}`).expect(200))
      .body as Paginated<NotificationDelivery>;

  const deliveriesFor = async (userId: string, title: string) =>
    (
      (await t.dataSource.query(
        `select d.channel, d.status, d.detail, d.attempts
           from corecheck.notification_deliveries d
           join corecheck.notifications n on n.id = d.notification_id
          where d.user_id = $1 and n.title = $2
          order by d.channel`,
        [userId, title],
      )) as Array<{ channel: string; status: string; detail: string | null; attempts: number }>
    );

  const setRule = (kind: string, rule: object) =>
    org.admin.put(`/notifications/settings/${kind}`, {
      channels: ['in_app', 'email', 'push'],
      mandatory: false,
      ...rule,
    });

  beforeAll(async () => {
    t = await createTestApp();
    email = t.app.get(EmailSender) as LogEmailSender;
    push = t.app.get(PushSender) as LogPushSender;
    delivery = t.app.get(DeliverySweepService);
    staff = await staffSession(t, await createStaffAccount(t));
    org = await setUpOrganisation(t, staff);
    siteId = await createSite(org.admin);
    otherSiteId = await createSite(org.admin);
    typeId = await id('/config/plant-types', { name: `Dumper ${uid()}` });
    hireId = await id('/config/plant-companies', {
      kind: 'hire_company',
      name: `Hire ${uid()}`,
    });
    const user = async (
      role: keyof typeof org.roleIds,
      name: string,
      sites = [siteId],
    ): Promise<User> => {
      const created = await createActiveUser(t, org.admin, {
        firstName: name,
        lastName: role,
        email: `${name.toLowerCase()}.${uid()}@example.com`,
        roleId: org.roleIds[role],
        siteIds: sites,
      });
      return created;
    };
    supervisor = await user('supervisor', 'Sam');
    manager = await user('manager', 'Mia');
    otherManager = await user('manager', 'Mo', [otherSiteId]);
    technician = await user('technician', 'Tia');
    operative = await user('operative', 'Oli');
    templateId = await publish([
      {
        id: 'brakes',
        text: 'Brakes work',
        type: 'pass_fail',
        defectSeverity: 'critical',
        requireComment: 'on_fail',
      },
    ]);
  });
  afterAll(() => t.close());

  it('tells people in the app, by email and by push, naming the record, urgency and action (NTF-001, NTF-002, NTF-005)', async () => {
    const token = TOKEN('sup');
    await supervisor.client
      .post('/mobile/devices', { token, platform: 'android' })
      .expect(200);
    const { item, defectId } = await raiseDefect();

    // In the app at once, with what it is about and what to do.
    const mine = await inbox(supervisor.client);
    const raised = mine.items.find((n) => n.link === `/defects/${defectId}`)!;
    expect(raised).toMatchObject({
      kind: 'defect_raised',
      urgency: 'critical',
      escalated: false,
      action: 'Classify the Defect and assign it to someone to repair.',
    });
    expect(raised.title).toContain(item.assetId);

    // Email and push are queued, then sent by the delivery worker.
    expect(await deliveriesFor(supervisor.id, raised.title)).toEqual([
      expect.objectContaining({ channel: 'email', status: 'queued' }),
      expect.objectContaining({ channel: 'in_app', status: 'sent' }),
      expect.objectContaining({ channel: 'push', status: 'queued' }),
    ]);
    const sentBefore = email.sent.length;
    await deliver();
    const sent = await deliveriesFor(supervisor.id, raised.title);
    expect(sent.every((row) => row.status === 'sent')).toBe(true);
    const message = email.sent.slice(sentBefore).find((m) => m.subject.includes(item.assetId))!;
    expect(message.subject).toMatch(/^Critical: /);
    expect(message.text).toContain('What to do: Classify the Defect');
    expect(message.text).toContain('Urgency: Critical');
    expect(message.text).toContain(`/defects/${defectId}`);
    expect(message.html).toContain('Open in CoreCheck');
    const sentPush = push.sent.find((p) => p.token === token && p.data.link === `/defects/${defectId}`);
    expect(sentPush?.data).toMatchObject({ kind: 'defect_raised', entityId: defectId });

    // The operative who raised it is not told about their own answer.
    expect((await inbox(operative.client)).items.some((n) => n.link === `/defects/${defectId}`)).toBe(
      false,
    );
  });

  it('only Admins configure triggers; settings are validated and audited (NTF-003)', async () => {
    await supervisor.client.get('/notifications/settings').expect(403);
    await manager.client
      .put('/notifications/settings/check_overdue', { channels: ['in_app'], mandatory: true })
      .expect(403);
    const settings = (await org.admin.get('/notifications/settings').expect(200))
      .body as NotificationSettings;
    expect(settings.rules.map((rule) => rule.kind)).toContain('document_expired');
    expect(settings.rules.find((rule) => rule.kind === 'check_overdue')).toMatchObject({
      channels: ['in_app', 'email', 'push'],
      mandatory: false,
      escalatable: true,
    });
    // The log drivers are not real providers.
    expect(settings.delivery).toEqual({ in_app: true, email: false, push: false });

    const noChannel = await setRule('check_overdue', { channels: [] }).expect(400);
    expect(noChannel.body.fieldErrors[0].field).toBe('channels');
    const halfEscalation = await setRule('check_overdue', { escalateAfterHours: 4 }).expect(400);
    expect(halfEscalation.body.fieldErrors[0].field).toBe('escalateRoleIds');
    const cannotEscalate = await setRule('defect_closed', {
      escalateAfterHours: 4,
      escalateRoleIds: [org.roleIds.manager],
    }).expect(400);
    expect(cannotEscalate.body.fieldErrors[0].field).toBe('escalateAfterHours');
    await setRule('check_overdue', { recipientRoleIds: [crypto.randomUUID()] }).expect(400);
    await org.admin.put('/notifications/settings/not_a_trigger', { channels: ['in_app'], mandatory: false }).expect(404);

    const saved = (
      await setRule('check_returned', { channels: ['in_app', 'email'], mandatory: true }).expect(200)
    ).body as NotificationRule;
    expect(saved).toMatchObject({ channels: ['in_app', 'email'], mandatory: true });
    expect(saved.updatedBy).toBeTruthy();
    const events = (
      await org.admin.get('/audit-events?category=notification').expect(200)
    ).body as Paginated<{ action: string; summary: string }>;
    expect(events.items.some((event) => event.action === 'notification.rule_changed')).toBe(true);
  });

  it('lets users turn off optional notifications but never mandatory ones (NTF-004)', async () => {
    await setRule('defect_raised', { channels: ['in_app', 'email'], mandatory: false }).expect(200);
    await setRule('plant_status_changed', { mandatory: true }).expect(200);

    const prefs = (await supervisor.client.get('/notifications/preferences').expect(200))
      .body as NotificationPreferences;
    expect(prefs.items.find((item) => item.kind === 'defect_raised')).toMatchObject({
      mandatory: false,
      channels: [
        { channel: 'in_app', enabled: true },
        { channel: 'email', enabled: true },
      ],
    });
    const refused = await supervisor.client
      .put('/notifications/preferences', {
        kind: 'plant_status_changed',
        channel: 'email',
        enabled: false,
      })
      .expect(409);
    expect(refused.body.code).toBe('NOTIFICATION_MANDATORY');
    // A channel the organisation does not use for it cannot be chosen.
    await supervisor.client
      .put('/notifications/preferences', { kind: 'defect_raised', channel: 'push', enabled: false })
      .expect(400);
    const updated = (
      await supervisor.client
        .put('/notifications/preferences', { kind: 'defect_raised', channel: 'email', enabled: false })
        .expect(200)
    ).body as NotificationPreferences;
    expect(
      updated.items.find((item) => item.kind === 'defect_raised')!.channels,
    ).toContainEqual({ channel: 'email', enabled: false });

    // The next Defect reaches them in the app only; the Manager still gets email.
    const { defectId } = await raiseDefect();
    const title = (await inbox(supervisor.client)).items.find(
      (n) => n.link === `/defects/${defectId}`,
    )!.title;
    expect((await deliveriesFor(supervisor.id, title)).map((row) => row.channel)).toEqual(['in_app']);
    expect((await deliveriesFor(manager.id, title)).map((row) => row.channel)).toEqual([
      'email',
      'in_app',
    ]);

    // Turning everything off leaves nothing for them at all.
    await supervisor.client
      .put('/notifications/preferences', { kind: 'defect_raised', channel: 'in_app', enabled: false })
      .expect(200);
    const next = await raiseDefect();
    expect(
      (await inbox(supervisor.client)).items.some((n) => n.link === `/defects/${next.defectId}`),
    ).toBe(false);

    // Made mandatory, the Admin's rule wins over the earlier preference.
    await setRule('defect_raised', { channels: ['in_app', 'email'], mandatory: true }).expect(200);
    const third = await raiseDefect();
    const thirdTitle = (await inbox(supervisor.client)).items.find(
      (n) => n.link === `/defects/${third.defectId}`,
    )!.title;
    expect((await deliveriesFor(supervisor.id, thirdTitle)).map((row) => row.channel)).toEqual([
      'email',
      'in_app',
    ]);
    await setRule('defect_raised', {}).expect(200);
    await setRule('plant_status_changed', {}).expect(200);
  });

  it('adds mandatory recipient roles within the record’s site (NTF-003)', async () => {
    await setRule('defect_raised', { recipientRoleIds: [org.roleIds.technician] }).expect(200);
    const { defectId } = await raiseDefect();
    expect(
      (await inbox(technician.client)).items.some((n) => n.link === `/defects/${defectId}`),
    ).toBe(true);
    // A Technician at another site is not told about this site's plant.
    const elsewhere = await createActiveUser(t, org.admin, {
      firstName: 'Ted',
      lastName: 'Away',
      roleId: org.roleIds.technician,
      siteIds: [otherSiteId],
    });
    expect(
      (await inbox(elsewhere.client)).items.some((n) => n.link === `/defects/${defectId}`),
    ).toBe(false);
    await setRule('defect_raised', {}).expect(200);
  });

  it('checks the recipient’s access again before sending (NTF-006)', async () => {
    const watcher = await createActiveUser(t, org.admin, {
      firstName: 'Wes',
      lastName: 'Watcher',
      email: `wes.${uid()}@example.com`,
      roleId: org.roleIds.supervisor,
      siteIds: [siteId],
    });
    const leaver = await createActiveUser(t, org.admin, {
      firstName: 'Lee',
      lastName: 'Leaver',
      email: `lee.${uid()}@example.com`,
      roleId: org.roleIds.supervisor,
      siteIds: [siteId],
    });
    const { defectId } = await raiseDefect();
    const title = (await inbox(watcher.client)).items.find(
      (n) => n.link === `/defects/${defectId}`,
    )!.title;
    // Before the worker runs, one loses the site and one is deactivated.
    await org.admin.patch(`/users/${watcher.id}`, { siteIds: [otherSiteId] }).expect(200);
    await org.admin.post(`/users/${leaver.id}/deactivate`).expect(200);
    await deliver();
    expect(await deliveriesFor(watcher.id, title)).toContainEqual(
      expect.objectContaining({
        channel: 'email',
        status: 'cancelled',
        detail: 'The recipient no longer has access to this record’s site.',
      }),
    );
    expect(await deliveriesFor(leaver.id, title)).toContainEqual(
      expect.objectContaining({
        channel: 'email',
        status: 'cancelled',
        detail: 'The recipient’s account is no longer active.',
      }),
    );
    // Nor is it shown in the app any longer (MOB-008): access is current.
    const after = await inbox(watcher.client);
    expect(after.items.some((n) => n.link === `/defects/${defectId}`)).toBe(false);
    await org.admin.patch(`/users/${watcher.id}`, { siteIds: [siteId] }).expect(200);
    expect(
      (await inbox(watcher.client)).items.some((n) => n.link === `/defects/${defectId}`),
    ).toBe(true);
  });

  it('retries a failed email with back-off and gives up after the limit', async () => {
    const send = vi
      .spyOn(email, 'send')
      .mockResolvedValue({ status: 'retry', detail: 'Provider unavailable' });
    try {
      const { defectId } = await raiseDefect();
      const title = (await inbox(manager.client)).items.find(
        (n) => n.link === `/defects/${defectId}`,
      )!.title;
      for (let attempt = 1; attempt <= MAX_DELIVERY_ATTEMPTS; attempt += 1) {
        await deliver();
        const [row] = (await deliveriesFor(manager.id, title)).filter((r) => r.channel === 'email');
        expect(row!.attempts).toBe(attempt);
        expect(row!.status).toBe(attempt < MAX_DELIVERY_ATTEMPTS ? 'queued' : 'failed');
        // Not tried again until its back-off has passed.
        await deliver();
        expect(
          (await deliveriesFor(manager.id, title)).find((r) => r.channel === 'email')!.attempts,
        ).toBe(attempt);
        t.clock.advanceMinutes(61);
      }
      const [failed] = (await deliveriesFor(manager.id, title)).filter((r) => r.channel === 'email');
      expect(failed!.detail).toMatch(/^Gave up after 5 attempts/);
    } finally {
      send.mockRestore();
      t.clock.reset();
    }
  });

  it('pushes only to devices whose session is still live; signing out removes them', async () => {
    const token = TOKEN('mgr');
    await manager.client.post('/mobile/devices', { token, platform: 'ios' }).expect(200);
    // Registering the same token again is harmless.
    await manager.client.post('/mobile/devices', { token, platform: 'ios' }).expect(200);
    // A browser session cannot register a phone.
    const web = await t.http
      .post('/auth/login')
      .send({ username: manager.username, pin: manager.pin, client: 'web' })
      .expect(200);
    const cookies = web.headers['set-cookie'] as unknown as string[];
    expect(
      (
        await t.http
          .post('/mobile/devices')
          .set('Cookie', cookies)
          .send({ token: TOKEN('web'), platform: 'ios' })
      ).status,
    ).toBeGreaterThanOrEqual(400);
    // Signing in on the web replaced the mobile session: no more pushes to it.
    const { defectId } = await raiseDefect();
    const title = (
      (await t.dataSource.query(
        `select title from corecheck.notifications where user_id = $1 and link = $2`,
        [manager.id, `/defects/${defectId}`],
      )) as Array<{ title: string }>
    )[0]!.title;
    await deliver();
    expect((await deliveriesFor(manager.id, title)).find((r) => r.channel === 'push')).toMatchObject({
      status: 'skipped',
      detail: 'No signed-in mobile device.',
    });

    // Signed in on the phone again: a token the provider has dropped is removed.
    const phone = new (manager.client.constructor as typeof ApiClient)(
      t.http,
      await signIn(t, manager.username, manager.pin),
    );
    const stale = TOKEN('stale');
    await phone.post('/mobile/devices', { token: stale, platform: 'android' }).expect(200);
    push.invalidTokens.add(stale);
    const second = await raiseDefect();
    await deliver();
    const pushRow = (
      (await t.dataSource.query(
        `select d.status, d.detail from corecheck.notification_deliveries d
           join corecheck.notifications n on n.id = d.notification_id
          where d.user_id = $1 and n.link = $2 and d.channel = 'push'`,
        [manager.id, `/defects/${second.defectId}`],
      )) as Array<{ status: string; detail: string }>
    )[0]!;
    expect(pushRow).toMatchObject({ status: 'skipped' });
    expect(
      await t.dataSource.query('select 1 from corecheck.device_push_tokens where token = $1', [stale]),
    ).toHaveLength(0);

    // Signing out removes the device.
    const fresh = TOKEN('fresh');
    await phone.post('/mobile/devices', { token: fresh, platform: 'android' }).expect(200);
    await phone.post('/auth/logout').expect(204);
    expect(
      await t.dataSource.query('select 1 from corecheck.device_push_tokens where token = $1', [fresh]),
    ).toHaveLength(0);
    manager.client = new (manager.client.constructor as typeof ApiClient)(
      t.http,
      await signIn(t, manager.username, manager.pin),
    );
  });

  it('escalates a record still waiting after the rule’s hours, once (NTF-003)', async () => {
    // Raised Defects reach those who assign them; Technicians are told only
    // if the Defect is still unassigned two hours on.
    await setRule('defect_raised', {
      escalateAfterHours: 2,
      escalateRoleIds: [org.roleIds.technician],
    }).expect(200);
    const waiting = await raiseDefect();
    const handled = await raiseDefect();
    await supervisor.client
      .post(`/defects/${handled.defectId}/assign`, { assigneeUserId: technician.id })
      .expect(200);
    const escalations = async () =>
      (await inbox(technician.client)).items.filter((n) => n.escalated);
    try {
      await deliver();
      expect(await escalations()).toHaveLength(0);

      t.clock.advanceMinutes(3 * 60);
      const result = await deliver();
      expect(result.escalated).toBeGreaterThanOrEqual(1);
      const links = (await escalations()).map((n) => n.link);
      expect(links).toContain(`/defects/${waiting.defectId}`);
      expect(links).not.toContain(`/defects/${handled.defectId}`);
      const notice = (await escalations()).find((n) => n.link === `/defects/${waiting.defectId}`)!;
      expect(notice.urgency).toBe('critical');
      expect(notice.body).toMatch(/Still waiting after 2 hours/);
      const audit = (
        await org.admin.get(`/audit-events?category=notification&pageSize=100`).expect(200)
      ).body as Paginated<{ action: string; entityId: string }>;
      expect(
        audit.items.some(
          (event) => event.action === 'notification.escalated' && event.entityId === waiting.defectId,
        ),
      ).toBe(true);

      // Once only.
      t.clock.advanceMinutes(3 * 60);
      await deliver();
      expect(
        (await escalations()).filter((n) => n.link === `/defects/${waiting.defectId}`),
      ).toHaveLength(1);
    } finally {
      t.clock.reset();
      await setRule('defect_raised', {}).expect(200);
    }
  });

  it('shows Managers and Admins delivery history within their sites (NTF-007)', async () => {
    await raiseDefect();
    const away = await createActiveUser(t, org.admin, {
      firstName: 'Ola',
      lastName: 'operative',
      email: `ola.${uid()}@example.com`,
      roleId: org.roleIds.operative,
      siteIds: [otherSiteId],
    });
    await raiseDefect(otherSiteId, away);
    await deliver();
    await supervisor.client.get('/notifications/deliveries').expect(403);
    const mine = await history(manager.client);
    expect(mine.total).toBeGreaterThan(0);
    const siteTitles = new Set(
      (
        (await t.dataSource.query(
          `select id from corecheck.notifications where site_id = $1`,
          [otherSiteId],
        )) as Array<{ id: string }>
      ).map((row) => row.id),
    );
    expect(mine.items.some((item) => siteTitles.has(item.notificationId))).toBe(false);
    const theirs = await history(otherManager.client);
    expect(theirs.items.every((item) => siteTitles.has(item.notificationId))).toBe(true);
    const all = await history(org.admin, '&channel=email&status=sent');
    expect(all.items.length).toBeGreaterThan(0);
    expect(all.items.every((item) => item.channel === 'email' && item.status === 'sent')).toBe(true);
    expect(all.items[0]).toMatchObject({
      recipient: { id: expect.any(String), name: expect.any(String) },
      attempts: 1,
      sentAt: expect.any(String),
    });
    const inApp = await history(org.admin, `&channel=in_app&userId=${manager.id}`);
    expect(inApp.items.every((item) => item.recipient.id === manager.id)).toBe(true);
  });

  it('tells those who return plant to service when plant goes Offline or comes back (NTF-002)', async () => {
    const item = await plant();
    await org.admin
      .post(`/plants/${item.id}/restrict`, { reason: 'quarantined', note: 'Fuel leak' })
      .expect(200);
    const offline = (await inbox(supervisor.client)).items.find(
      (n) => n.kind === 'plant_status_changed' && n.link === `/plant/${item.id}`,
    )!;
    expect(offline).toMatchObject({
      title: `${item.assetId} is now Restricted/Offline`,
      urgency: 'high',
    });
    expect(offline.body).toContain('Fuel leak');
    await supervisor.client
      .post(`/plants/${item.id}/return-to-service`, { note: 'Leak fixed' })
      .expect(200);
    expect(
      (await inbox(manager.client)).items.some(
        (n) => n.title === `${item.assetId} is now Approved/Online`,
      ),
    ).toBe(true);
    // The Supervisor did it, so is not told of their own change.
    expect(
      (await inbox(supervisor.client)).items.some(
        (n) => n.title === `${item.assetId} is now Approved/Online`,
      ),
    ).toBe(false);
  });

  it('tells document managers once when a document nears expiry or expires (NTF-002)', async () => {
    const docType = await id('/config/document-types', {
      name: `Insurance ${uid()}`,
      warningDays: 30,
    });
    const item = await plant();
    const day = (offset: number) => {
      const date = new Date();
      date.setUTCDate(date.getUTCDate() + offset);
      return date.toISOString().slice(0, 10);
    };
    const upload = (expiresOn: string) =>
      org.admin
        .post(`/plants/${item.id}/documents`)
        .field('documentTypeId', docType)
        .field('expiresOn', expiresOn)
        .attach('file', PDF, { filename: 'policy.pdf' })
        .expect(201);
    await upload(day(10));
    const sweep = t.app.get(ComplianceSweepService);
    await sweep.sweepOrg(org.orgId);
    await sweep.sweepOrg(org.orgId);
    const expiring = (await inbox(supervisor.client)).items.filter(
      (n) => n.kind === 'document_expiring' && n.link === `/plant/${item.id}?tab=documents`,
    );
    expect(expiring).toHaveLength(1);
    expect(expiring[0]!.title).toContain(day(10));
    expect(expiring[0]!.action).toBe('Upload the renewed document and have it verified.');

    // Weeks on, it has expired: told again, once, more urgently.
    t.clock.reset();
    await t.dataSource.query(
      `update corecheck.plant_document_versions set expires_on = $1
        where document_id in (select id from corecheck.plant_documents where plant_id = $2)`,
      [day(-1), item.id],
    );
    await sweep.sweepOrg(org.orgId);
    await sweep.sweepOrg(org.orgId);
    const expired = (await inbox(supervisor.client)).items.filter(
      (n) => n.kind === 'document_expired' && n.link === `/plant/${item.id}?tab=documents`,
    );
    expect(expired).toHaveLength(1);
    expect(expired[0]!.urgency).toBe('high');
  });

  it('tells user managers when the account nears expiry or seats run out (IAD-005, IAD-006)', async () => {
    const small = await setUpOrganisation(t, staff, { seatLimit: 2 });
    await small.admin
      .post('/users', { firstName: 'Seat', lastName: 'One', roleId: small.roleIds.operative })
      .expect(201);
    const refused = await small.admin
      .post('/users', { firstName: 'Seat', lastName: 'Two', roleId: small.roleIds.operative })
      .expect(409);
    expect(refused.body.code).toBe('SEAT_LIMIT_REACHED');
    const seats = (await inbox(small.admin)).items.filter((n) => n.kind === 'seat_limit_reached');
    expect(seats).toHaveLength(1);
    expect(seats[0]).toMatchObject({ title: 'All 2 licensed seats are in use', urgency: 'high' });
    // Not repeated for every refused attempt the same day.
    await small.admin
      .post('/users', { firstName: 'Seat', lastName: 'Three', roleId: small.roleIds.operative })
      .expect(409);
    expect(
      (await inbox(small.admin)).items.filter((n) => n.kind === 'seat_limit_reached'),
    ).toHaveLength(1);

    await t.dataSource.query(
      `update corecheck.organisations set expires_on = (now() at time zone time_zone)::date + 20
        where id = $1`,
      [small.orgId],
    );
    const sweep = t.app.get(ComplianceSweepService);
    await sweep.sweepOrg(small.orgId);
    await sweep.sweepOrg(small.orgId);
    const expiring = (await inbox(small.admin)).items.filter(
      (n) => n.kind === 'organisation_expiring',
    );
    expect(expiring).toHaveLength(1);
    expect(expiring[0]!.title).toMatch(/expires in 20 days/);
  });

  it('keeps notification data within the organisation', async () => {
    const other = await setUpOrganisation(t, staff);
    const theirs = await history(other.admin);
    const ours = new Set((await history(org.admin)).items.map((item) => item.id));
    expect(theirs.items.some((item) => ours.has(item.id))).toBe(false);
    const settings = (await other.admin.get('/notifications/settings').expect(200))
      .body as NotificationSettings;
    // Our Admin's changes are not theirs.
    expect(settings.rules.every((rule) => rule.updatedBy === null)).toBe(true);
    // Our roles cannot be used in their rules.
    await other.admin
      .put('/notifications/settings/defect_raised', {
        channels: ['in_app'],
        mandatory: false,
        recipientRoleIds: [org.roleIds.manager],
      })
      .expect(400);
    for (const table of [
      'notification_rules',
      'notification_preferences',
      'notification_deliveries',
      'device_push_tokens',
    ]) {
      const [{ rls }] = (await t.dataSource.query(
        `select relrowsecurity as rls from pg_class
          where oid = ('corecheck.' || $1)::regclass`,
        [table],
      )) as [{ rls: boolean }];
      expect(rls).toBe(true);
    }
    // A Defect link from one organisation is a 404 in the other.
    const { defectId } = await raiseDefect();
    await other.admin.get(`/defects/${defectId}`).expect(404);
    const detail = (await org.admin.get(`/defects/${defectId}`).expect(200)).body as DefectDetail;
    expect(detail.id).toBe(defectId);
  });

  it('stops emailing an address the provider reports as bounced or spam, and says so in the history (NTF-007)', async () => {
    // A Supervisor of their own, so the suppression does not touch the others.
    const bouncy = await createActiveUser(t, org.admin, {
      firstName: 'Bea',
      lastName: 'supervisor',
      email: `Bea.${uid()}@Example.com`,
      roleId: org.roleIds.supervisor,
      siteIds: [siteId],
    });
    const address = (
      (await t.dataSource.query('select email from corecheck.users where id = $1', [
        bouncy.id,
      ])) as [{ email: string }]
    )[0].email;
    const webhook = () => t.http.post('/webhooks/brevo');
    const bearer = `Bearer ${TEST_BREVO_WEBHOOK_SECRET}`;

    // The first message goes out and the provider gives it an id.
    const first = await raiseDefect();
    await deliver();
    const [sent] = (await t.dataSource.query(
      `select d.id, d.provider_id as "providerId", n.title
         from corecheck.notification_deliveries d
         join corecheck.notifications n on n.id = d.notification_id
        where d.user_id = $1 and d.channel = 'email' and n.link = $2`,
      [bouncy.id, `/defects/${first.defectId}`],
    )) as [{ id: string; providerId: string; title: string }];
    expect(sent.providerId).toBeTruthy();

    // Only Brevo, holding the shared secret, may report.
    const event = {
      event: 'hard_bounce',
      email: address.toUpperCase(),
      'message-id': `<${sent.providerId}>`,
      reason: 'mailbox does not exist',
      date: '2026-12-19 10:00:00',
    };
    await webhook().send(event).expect(401);
    await webhook().set('Authorization', 'Bearer wrong-secret-0123456789abcdef').send(event).expect(401);
    expect(
      await t.dataSource.query('select 1 from corecheck.email_suppressions where email = $1', [
        address.toLowerCase(),
      ]),
    ).toEqual([]);

    // A soft bounce is the provider's to retry: nothing is suppressed.
    const soft = await webhook()
      .set('Authorization', bearer)
      .send({ ...event, event: 'soft_bounce' })
      .expect(200);
    expect(soft.body).toEqual({ received: 1, suppressed: 0 });

    // A hard bounce suppresses the address and marks that message bounced.
    const hard = await webhook().set('Authorization', bearer).send(event).expect(200);
    expect(hard.body).toEqual({ received: 1, suppressed: 1 });
    const bounced = (await history(manager.client, `&userId=${bouncy.id}&channel=email`)).items.find(
      (row) => row.id === sent.id,
    )!;
    expect(bounced.status).toBe('bounced');
    expect(bounced.detail).toContain('mailbox does not exist');
    // Batched events with basic authentication are accepted too; junk is ignored.
    const basic = Buffer.from(`brevo:${TEST_BREVO_WEBHOOK_SECRET}`).toString('base64');
    const batch = await webhook()
      .set('Authorization', `Basic ${basic}`)
      .send([{ ...event, event: 'spam', 'message-id': undefined }, { event: 'delivered' }, 'junk'])
      .expect(200);
    expect(batch.body).toEqual({ received: 1, suppressed: 1 });

    // From now on email to that address is not sent; the app and push still are.
    const emailsBefore = email.sent.length;
    const second = await raiseDefect();
    await deliver();
    const later = (await t.dataSource.query(
      `select d.channel, d.status, d.detail
         from corecheck.notification_deliveries d
         join corecheck.notifications n on n.id = d.notification_id
        where d.user_id = $1 and n.link = $2
        order by d.channel`,
      [bouncy.id, `/defects/${second.defectId}`],
    )) as Array<{ channel: string; status: string; detail: string | null }>;
    expect(later.find((row) => row.channel === 'email')).toMatchObject({ status: 'failed' });
    expect(later.find((row) => row.channel === 'email')!.detail).toMatch(
      /is blocked after a spam report.*Correct the user’s email address/,
    );
    expect(later.find((row) => row.channel === 'in_app')!.status).toBe('sent');
    expect(email.sent.slice(emailsBefore).some((m) => m.to.toLowerCase() === address.toLowerCase())).toBe(
      false,
    );
    // Others told of the same Defect are still emailed.
    const others = (await t.dataSource.query(
      `select d.status, d.detail from corecheck.notification_deliveries d
         join corecheck.notifications n on n.id = d.notification_id
        where d.user_id <> $1 and d.channel = 'email' and n.link = $2`,
      [bouncy.id, `/defects/${second.defectId}`],
    )) as Array<{ status: string; detail: string | null }>;
    expect(others.filter((row) => row.status === 'sent').length).toBeGreaterThan(0);
    expect(others.some((row) => row.status === 'failed' || row.status === 'bounced')).toBe(false);
    // The customer role cannot list suppressed addresses.
    await expect(
      t.dataSource.transaction(async (manager) => {
        await manager.query(`select set_config('role', 'corecheck_app', true)`);
        await manager.query('select * from corecheck.email_suppressions');
      }),
    ).rejects.toThrow(/permission denied/);
  });
});
