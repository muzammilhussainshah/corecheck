import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/decorators.js';
import { notFound, unauthenticated } from '../common/errors.js';
import { EmailEventsService } from './email-events.service.js';

/**
 * Brevo's transactional webhook (hard bounces, invalid addresses, blocks,
 * spam reports). Not a customer request: it carries no session, so it is
 * public and authenticated by the shared BREVO_WEBHOOK_SECRET instead, and
 * exempt from the per-client rate limit because the provider sends in bursts.
 */
@Controller('webhooks')
export class EmailWebhookController {
  constructor(private readonly events: EmailEventsService) {}

  @Public()
  @SkipThrottle()
  @Post('brevo')
  @HttpCode(200)
  async brevo(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
  ): Promise<{ received: number; suppressed: number }> {
    if (!this.events.enabled) throw notFound('Webhook');
    if (!this.events.authorised(authorization))
      throw unauthenticated(undefined, 'Webhook credentials are missing or wrong.');
    const events = this.events.parse(body);
    const suppressed = await this.events.handle(events);
    return { received: events.length, suppressed };
  }
}
