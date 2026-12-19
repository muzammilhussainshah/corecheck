import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { DeliverySweepService } from './delivery-sweep.service.js';
import { DeliveryService } from './delivery.service.js';
import { DevicesService } from './devices.service.js';
import { EmailEventsService } from './email-events.service.js';
import { EmailWebhookController } from './email-webhook.controller.js';
import { NoticesService } from './notices.service.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { PeopleService } from './people.service.js';
import {
  createEmailSender,
  createPushSender,
  EmailSender,
  PushSender,
} from './senders.js';

/**
 * Notifications (FRD 17): raising them with the event, delivering them by
 * email and push, escalation, preferences, settings and history; and
 * recipient lookup, used by plant, check and Defect work.
 */
@Global()
@Module({
  controllers: [NotificationsController, EmailWebhookController],
  providers: [
    {
      provide: EmailSender,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => createEmailSender(config),
    },
    {
      provide: PushSender,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => createPushSender(config),
    },
    NotificationsService,
    PeopleService,
    NoticesService,
    DeliveryService,
    DevicesService,
    DeliverySweepService,
    EmailEventsService,
  ],
  exports: [
    NotificationsService,
    PeopleService,
    NoticesService,
    DeliveryService,
    DevicesService,
    DeliverySweepService,
    EmailSender,
    PushSender,
  ],
})
export class NotificationsModule {}
