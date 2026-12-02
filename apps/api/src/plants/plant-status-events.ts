import { Injectable } from '@nestjs/common';
import type { AuditActor } from '../audit/audit.service.js';

type Listener = (actor: AuditActor, plantId: string) => Promise<void>;

/**
 * Tells other modules that a plant is back in service (Approved/Online), in
 * the same transaction as the change. Schedules use it to generate their
 * next check at once rather than at the next run (SCH-010), without the
 * plant module depending on the checks module.
 */
@Injectable()
export class PlantStatusEvents {
  private readonly listeners: Listener[] = [];

  onInService(listener: Listener): void {
    this.listeners.push(listener);
  }

  async inService(actor: AuditActor, plantId: string): Promise<void> {
    for (const listener of this.listeners) await listener(actor, plantId);
  }
}
