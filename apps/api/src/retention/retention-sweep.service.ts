import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { COLD_KINDS, type ColdCounts } from '@corecheck/shared';
import { type AppConfig, InjectConfig } from '../config/app-config.js';
import { enterTenantRole, runInTenantContext } from '../database/db-context.js';
import { RetentionService } from './retention.service.js';

const NO_USER = '00000000-0000-0000-0000-000000000000';
/** Key of the session lock that keeps two API instances from both running. */
const SWEEP_LOCK = 762_400;

/**
 * Moves finished records past their organisation's retention period to cold
 * storage once a day (AUD-006). Suspended and archived organisations are
 * included: their data follows the same policy (IAD-009).
 */
@Injectable()
export class RetentionSweepService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(RetentionSweepService.name);
  private timers: NodeJS.Timeout[] = [];
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly retention: RetentionService,
    @InjectConfig() private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    const hours = this.config.RETENTION_SWEEP_HOURS;
    if (hours === 0) return;
    const run = () =>
      void this.sweep().catch((error: unknown) =>
        this.logger.error(`Retention run failed: ${String(error)}`),
      );
    // Soon after a start too: a server that restarts often would otherwise
    // never reach the daily run.
    this.timers = [
      setTimeout(run, 120_000),
      setInterval(run, hours * 3_600_000),
    ];
    for (const timer of this.timers) timer.unref();
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) clearTimeout(timer);
  }

  async sweep(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      const [{ locked }] = (await runner.query(
        'select pg_try_advisory_lock($1) as locked',
        [SWEEP_LOCK],
      )) as [{ locked: boolean }];
      if (!locked) return;
      try {
        const orgs = (await runner.query(
          'select id from corecheck.organisations',
        )) as Array<{ id: string }>;
        for (const { id } of orgs) {
          try {
            await this.sweepOrg(id);
          } catch (error) {
            // One organisation's failure must not stop the others.
            this.logger.error(
              `Retention run failed for ${id}: ${String(error)}`,
            );
          }
        }
      } finally {
        await runner.query('select pg_advisory_unlock($1)', [SWEEP_LOCK]);
      }
    } finally {
      await runner.release();
      this.running = false;
    }
  }

  /** One organisation's run, a transaction per batch; tests call it. */
  async sweepOrg(orgId: string): Promise<ColdCounts> {
    const total: ColdCounts = { check: 0, defect: 0, plant: 0, document: 0 };
    const sum = (counts: ColdCounts) =>
      COLD_KINDS.reduce((all, kind) => all + counts[kind], 0);
    for (;;) {
      const moved = await this.inOrg(orgId, async () => {
        const batch = await this.retention.moveBatch();
        // Recorded with the move, so neither is saved without the other.
        if (sum(batch) > 0) await this.retention.recordRun(batch);
        return batch;
      });
      if (sum(moved) === 0) return total;
      for (const kind of COLD_KINDS) total[kind] += moved[kind];
    }
  }

  private inOrg<T>(orgId: string, work: () => Promise<T>): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      await enterTenantRole(manager, orgId, NO_USER);
      return runInTenantContext({ manager, orgId, userId: NO_USER }, work);
    });
  }
}
