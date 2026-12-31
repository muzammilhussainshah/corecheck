import { Controller, Get, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import {
  type AuditEvent,
  exportAuditQuerySchema,
  listAuditQuerySchema,
  type Paginated,
} from '@corecheck/shared';
import type { CustomerAuth } from '../auth/auth-context.js';
import { CurrentAuth } from '../auth/decorators.js';
import { ValidQuery } from '../common/validation.js';
import { AuditHistoryService } from './audit-history.service.js';

/** Either audit permission opens this; the service decides how much is shown. */
@Controller('audit-events')
export class AuditController {
  constructor(private readonly history: AuditHistoryService) {}

  @Get()
  list(
    @CurrentAuth() auth: CustomerAuth,
    @ValidQuery(listAuditQuerySchema)
    query: z.output<typeof listAuditQuerySchema>,
  ): Promise<Paginated<AuditEvent>> {
    return this.history.list(auth, query);
  }

  @Get('export')
  async export(
    @CurrentAuth() auth: CustomerAuth,
    @ValidQuery(exportAuditQuerySchema)
    query: z.output<typeof exportAuditQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.history.export(auth, query);
    // Not Content-Disposition: see plants.controller.ts.
    res.setHeader('X-Filename', encodeURIComponent(file.filename));
    return new StreamableFile(file.body, {
      type: file.contentType,
      length: file.body.length,
    });
  }
}
