import { Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import {
  listNotificationDeliveriesQuerySchema,
  type NotificationDelivery,
  notificationKindParamSchema,
  type NotificationKind,
  type NotificationList,
  notificationPreferenceSchema,
  type NotificationPreferences,
  type NotificationRule,
  notificationRuleSchema,
  type NotificationSettings,
  type Paginated,
  registerDeviceSchema,
  type RegisteredDevice,
  removeDeviceSchema,
} from '@corecheck/shared';
import type { CustomerAuth } from '../auth/auth-context.js';
import {
  AllowReadOnlyOrg,
  CurrentAuth,
  RequirePermissions,
} from '../auth/decorators.js';
import { notFound } from '../common/errors.js';
import { ValidBody, ValidQuery } from '../common/validation.js';
import { DeliveryService } from './delivery.service.js';
import { DevicesService } from './devices.service.js';
import { NotificationsService } from './notifications.service.js';

const markReadSchema = z.object({
  ids: z.union([z.literal('all'), z.array(z.uuid()).min(1).max(100)]),
});

const kindOf = (value: string): NotificationKind => {
  const parsed = notificationKindParamSchema.safeParse(value);
  if (!parsed.success) throw notFound('Notification trigger');
  return parsed.data;
};

@Controller()
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly delivery: DeliveryService,
    private readonly devices: DevicesService,
  ) {}

  @Get('notifications')
  @RequirePermissions('notifications.view_own')
  list(@CurrentAuth() auth: CustomerAuth): Promise<NotificationList> {
    return this.notifications.list(auth);
  }

  @Post('notifications/read')
  @HttpCode(200)
  @AllowReadOnlyOrg()
  @RequirePermissions('notifications.view_own')
  markRead(
    @CurrentAuth() auth: CustomerAuth,
    @ValidBody(markReadSchema) body: z.output<typeof markReadSchema>,
  ): Promise<NotificationList> {
    return this.notifications.markRead(auth, body.ids);
  }

  /** The user's own choices for what is not mandatory (NTF-004). */
  @Get('notifications/preferences')
  @RequirePermissions('notifications.view_own')
  preferences(@CurrentAuth() auth: CustomerAuth): Promise<NotificationPreferences> {
    return this.notifications.preferences(auth);
  }

  @Put('notifications/preferences')
  @AllowReadOnlyOrg()
  @RequirePermissions('notifications.view_own')
  setPreference(
    @CurrentAuth() auth: CustomerAuth,
    @ValidBody(notificationPreferenceSchema)
    body: z.output<typeof notificationPreferenceSchema>,
  ): Promise<NotificationPreferences> {
    return this.notifications.setPreference(auth, body);
  }

  /** Triggers, channels, mandatory recipients and escalation (NTF-003). */
  @Get('notifications/settings')
  @RequirePermissions('notifications.configure')
  settings(): Promise<NotificationSettings> {
    return this.notifications.settings();
  }

  @Put('notifications/settings/:kind')
  @RequirePermissions('notifications.configure')
  updateRule(
    @CurrentAuth() auth: CustomerAuth,
    @Param('kind') kind: string,
    @ValidBody(notificationRuleSchema) body: z.output<typeof notificationRuleSchema>,
  ): Promise<NotificationRule> {
    return this.notifications.updateRule(auth, kindOf(kind), body);
  }

  /** Who was told what, how, and whether it arrived (NTF-007). */
  @Get('notifications/deliveries')
  @RequirePermissions('audit.view_operational')
  deliveries(
    @CurrentAuth() auth: CustomerAuth,
    @ValidQuery(listNotificationDeliveriesQuerySchema)
    query: z.output<typeof listNotificationDeliveriesQuerySchema>,
  ): Promise<Paginated<NotificationDelivery>> {
    return this.delivery.history(auth, query);
  }

  /** The mobile app's push token for this session (NTF-001). */
  @Post('mobile/devices')
  @HttpCode(200)
  @AllowReadOnlyOrg()
  @RequirePermissions('notifications.view_own')
  registerDevice(
    @CurrentAuth() auth: CustomerAuth,
    @ValidBody(registerDeviceSchema) body: z.output<typeof registerDeviceSchema>,
  ): Promise<RegisteredDevice> {
    return this.devices.register(auth, body);
  }

  @Post('mobile/devices/remove')
  @HttpCode(204)
  @AllowReadOnlyOrg()
  @RequirePermissions('notifications.view_own')
  removeDevice(
    @CurrentAuth() auth: CustomerAuth,
    @ValidBody(removeDeviceSchema) body: z.output<typeof removeDeviceSchema>,
  ): Promise<void> {
    return this.devices.remove(auth, body.token);
  }
}
