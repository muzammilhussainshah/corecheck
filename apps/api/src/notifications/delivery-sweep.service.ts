import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { type AppConfig, InjectConfig } from '../config/app-config.js';
import { enterTenantRole, runInTenantContext } from '../database/db-context.js';
import { DeliveryService } from './delivery.service.js';
import { EmailSender, PushSender } from './senders.js';

const NO_USER = '00000000-0000-0000-0000-000000000000';
/** Key of the session lock that keeps two API instances from both sending. */
const DELIVERY_LOCK = 762_100;

export interface DeliveryRunResult {
  attempted: number;
  escalated: number;
}

/**
 * The delivery worker: every NOTIFICATION_DELIVERY_SECONDS it escalates
 * records left waiting and sends queued email and push notifications,
 * organisation by organisation, each in its own transaction under
 * row-level security like a customer request.
 */
@Injectable()
export class DeliverySweepService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DeliverySweepService.name);
  private timers: NodeJS.Timeout[] = [];
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly delivery: DeliveryService,
    private readonly email: EmailSender,
    private readonly push: PushSender,
    @InjectConfig() private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.NODE_ENV === 'production') {
      if (!this.email.connected)
        this.logger.warn('No email provider configured (EMAIL_DRIVER=log): email notifications are not sent.');
      if (!this.push.connected)
        this.logger.warn('No push provider configured (PUSH_DRIVER=log): push notifications are not sent.');
    }
    const seconds = this.config.NOTIFICATION_DELIVERY_SECONDS;
    if (seconds === 0) return;
    const run = () =>
      void this.sweep().catch((error: unknown) =>
        this.logger.error(`Notification delivery failed: ${String(error)}`),
      );
    this.timers = [setTimeout(run, 15_000), setInterval(run, seconds * 1000)];
    for (const timer of this.timers) timer.unref();
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) clearTimeout(timer);
  }

  async sweep(): Promise<DeliveryRunResult> {
    const total: DeliveryRunResult = { attempted: 0, escalated: 0 };
    if (this.running) return total;
    this.running = true;
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      const [{ locked }] = (await runner.query('select pg_try_advisory_lock($1) as locked', [
        DELIVERY_LOCK,
      ])) as [{ locked: boolean }];
      if (!locked) return total;
      try {
        // Suspended and archived organisations get nothing; their queued
        // deliveries wait in case the organisation is activated again.
        const orgs = (await runner.query(
          `select o.id
             from corecheck.organisations o
            where o.status = 'active'
              and (exists (select 1 from corecheck.notification_deliveries d
                            where d.org_id = o.id and d.status = 'queued')
                   or exists (select 1 from corecheck.notification_rules r
                               where r.org_id = o.id and r.escalate_after_hours is not null))`,
        )) as Array<{ id: string }>;
        for (const { id } of orgs) {
          try {
            const result = await this.sweepOrg(id);
            total.attempted += result.attempted;
            total.escalated += result.escalated;
          } catch (error) {
            // One organisation's failure must not hold up the others.
            this.logger.error(`Notification delivery failed for ${id}: ${String(error)}`);
          }
        }
        return total;
      } finally {
        await runner.query('select pg_advisory_unlock($1)', [DELIVERY_LOCK]);
      }
    } finally {
      await runner.release();
      this.running = false;
    }
  }

  /** One organisation's run; tests call it directly. */
  sweepOrg(orgId: string): Promise<DeliveryRunResult> {
    return this.dataSource.transaction(async (manager) => {
      await enterTenantRole(manager, orgId, NO_USER);
      return runInTenantContext({ manager, orgId, userId: NO_USER }, async () => {
        const escalated = await this.delivery.escalateWaiting();
        const attempted = await this.delivery.deliverQueued();
        return { attempted, escalated };
      });
    });
  }
}
