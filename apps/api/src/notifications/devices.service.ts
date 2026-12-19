import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { DevicePlatform, RegisteredDevice } from '@corecheck/shared';
import { AuditService, userActor } from '../audit/audit.service.js';
import type { CustomerAuth } from '../auth/auth-context.js';
import { Clock } from '../common/clock.js';
import { fieldError } from '../common/errors.js';
import { DevicePushTokenEntity } from '../database/entities.js';
import { SystemDb, TenantDb } from '../database/db-context.js';

/**
 * Mobile devices that receive native push (NTF-001). A token is tied to the
 * session it was registered in: when that session ends (sign-out, a new
 * sign-in elsewhere, deactivation, PIN reset) nothing more is pushed to it,
 * and signing out removes it. A device token belongs to one person at a
 * time, across organisations: registering it moves it.
 */
@Injectable()
export class DevicesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly systemDb: SystemDb,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  private get db(): EntityManager {
    return this.tenantDb.manager;
  }

  async register(
    auth: CustomerAuth,
    input: { token: string; platform: DevicePlatform },
  ): Promise<RegisteredDevice> {
    if (auth.client !== 'mobile')
      throw fieldError('token', 'Push notifications are for the CoreCheck mobile app.');
    const now = this.clock.now();
    const existing = await this.db.findOneBy(DevicePushTokenEntity, {
      token: input.token,
      sessionId: auth.sessionId,
    });
    if (existing) {
      await this.db.update(DevicePushTokenEntity, { id: existing.id }, { lastSeenAt: now });
      return this.toDevice(existing);
    }
    // The token may still be registered to someone who used this phone
    // before, possibly in another organisation: it is theirs no longer.
    // Row-level security hides those rows, so this runs as the table owner,
    // matching on the token alone.
    await this.systemDb.manager.query(
      'delete from corecheck.device_push_tokens where token = $1',
      [input.token],
    );
    // One token per session: a refreshed token replaces the old one.
    await this.db.delete(DevicePushTokenEntity, { sessionId: auth.sessionId });
    const result = await this.db.insert(DevicePushTokenEntity, {
      orgId: this.tenantDb.orgId,
      userId: auth.userId,
      sessionId: auth.sessionId,
      platform: input.platform,
      token: input.token,
      lastSeenAt: now,
    });
    await this.audit.record(this.db, {
      scope: 'tenant',
      orgId: this.tenantDb.orgId,
      actor: userActor(auth),
      action: 'device.registered',
      entityType: 'user',
      entityId: auth.userId,
      summary: `Registered a ${input.platform === 'ios' ? 'iOS' : 'Android'} device for push notifications`,
      metadata: { platform: input.platform },
    });
    const saved = await this.db.findOneByOrFail(DevicePushTokenEntity, {
      id: (result.identifiers[0] as { id: string }).id,
    });
    return this.toDevice(saved);
  }

  async remove(auth: CustomerAuth, token: string): Promise<void> {
    const result = await this.db.delete(DevicePushTokenEntity, {
      token,
      userId: auth.userId,
    });
    if (result.affected)
      await this.audit.record(this.db, {
        scope: 'tenant',
        orgId: this.tenantDb.orgId,
        actor: userActor(auth),
        action: 'device.removed',
        entityType: 'user',
        entityId: auth.userId,
        summary: 'Removed a device from push notifications',
      });
  }

  private toDevice(row: DevicePushTokenEntity): RegisteredDevice {
    return {
      id: row.id,
      platform: row.platform,
      registeredAt: row.createdAt.toISOString(),
    };
  }
}
