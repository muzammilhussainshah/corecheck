import {
  Controller,
  Get,
  HttpCode,
  Param,
  type PipeTransform,
  Post,
  Put,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import {
  COLD_KINDS,
  type ColdKind,
  type ColdRecord,
  exportColdQuerySchema,
  listColdQuerySchema,
  type Paginated,
  retentionQuerySchema,
  retentionSchema,
  type RetentionSettings,
} from '@corecheck/shared';
import type { CustomerAuth } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { notFound } from '../common/errors.js';
import { IdParam, ValidBody, ValidQuery } from '../common/validation.js';
import { RetentionService } from './retention.service.js';

class ColdKindPipe implements PipeTransform<string, ColdKind> {
  transform(value: string): ColdKind {
    const kind = COLD_KINDS.find((item) => item === value);
    if (!kind) throw notFound('Record');
    return kind;
  }
}

/** The retention period, for those who manage settings (AUD-005). */
@Controller('retention')
export class RetentionController {
  constructor(private readonly retention: RetentionService) {}

  @Get()
  @RequirePermissions('org_settings.manage')
  get(
    @ValidQuery(retentionQuerySchema)
    query: z.output<typeof retentionQuerySchema>,
  ): Promise<RetentionSettings> {
    return this.retention.settings(query.years);
  }

  @Put()
  @RequirePermissions('org_settings.manage')
  set(
    @CurrentAuth() auth: CustomerAuth,
    @ValidBody(retentionSchema) body: z.output<typeof retentionSchema>,
  ): Promise<RetentionSettings> {
    return this.retention.setYears(auth, body.years);
  }
}

/** Finding, exporting and retrieving cold records within scope (AUD-007). */
@Controller('cold-storage')
export class ColdStorageController {
  constructor(private readonly retention: RetentionService) {}

  @Get()
  @RequirePermissions('cold_storage.retrieve')
  list(
    @CurrentAuth() auth: CustomerAuth,
    @ValidQuery(listColdQuerySchema)
    query: z.output<typeof listColdQuerySchema>,
  ): Promise<Paginated<ColdRecord>> {
    return this.retention.list(auth, query);
  }

  @Get('export')
  @RequirePermissions('cold_storage.retrieve')
  async export(
    @CurrentAuth() auth: CustomerAuth,
    @ValidQuery(exportColdQuerySchema)
    query: z.output<typeof exportColdQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.retention.export(auth, query);
    // Not Content-Disposition: see plants.controller.ts.
    res.setHeader('X-Filename', encodeURIComponent(file.filename));
    return new StreamableFile(file.body, {
      type: file.contentType,
      length: file.body.length,
    });
  }

  @Post(':kind/:id/retrieve')
  @HttpCode(204)
  @RequirePermissions('cold_storage.retrieve')
  retrieve(
    @CurrentAuth() auth: CustomerAuth,
    @Param('kind', ColdKindPipe) kind: ColdKind,
    @IdParam('Record') id: string,
  ): Promise<void> {
    return this.retention.retrieve(auth, kind, id);
  }
}
