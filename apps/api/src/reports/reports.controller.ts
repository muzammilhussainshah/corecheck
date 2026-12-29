import {
  Controller,
  Get,
  Param,
  type PipeTransform,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import {
  exportReportQuerySchema,
  isReportKey,
  type ReportKey,
  type ReportOptions,
  type ReportPage,
  reportQuerySchema,
} from '@corecheck/shared';
import type { CustomerAuth } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { notFound } from '../common/errors.js';
import { ValidQuery } from '../common/validation.js';
import { ReportsService } from './reports.service.js';

class ReportKeyPipe implements PipeTransform<string, ReportKey> {
  transform(value: string): ReportKey {
    if (!isReportKey(value)) throw notFound('Report');
    return value;
  }
}

/** Standard reports (FRD 18), for those with report access (RPT-AC-03). */
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @RequirePermissions('reports.view')
  catalogue(@CurrentAuth() auth: CustomerAuth): ReportKey[] {
    return this.reports.catalogue(auth);
  }

  @Get(':key')
  @RequirePermissions('reports.view')
  page(
    @CurrentAuth() auth: CustomerAuth,
    @Param('key', ReportKeyPipe) key: ReportKey,
    @ValidQuery(reportQuerySchema) query: z.output<typeof reportQuerySchema>,
  ): Promise<ReportPage> {
    return this.reports.page(auth, key, query);
  }

  @Get(':key/options')
  @RequirePermissions('reports.view')
  options(
    @CurrentAuth() auth: CustomerAuth,
    @Param('key', ReportKeyPipe) key: ReportKey,
  ): Promise<ReportOptions> {
    return this.reports.options(auth, key);
  }

  @Get(':key/export')
  @RequirePermissions('reports.view', 'reports.export')
  async export(
    @CurrentAuth() auth: CustomerAuth,
    @Param('key', ReportKeyPipe) key: ReportKey,
    @ValidQuery(exportReportQuerySchema)
    query: z.output<typeof exportReportQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.reports.export(auth, key, query);
    // Not Content-Disposition: see plants.controller.ts.
    res.setHeader('X-Filename', encodeURIComponent(file.filename));
    return new StreamableFile(file.body, {
      type: file.contentType,
      length: file.body.length,
    });
  }
}
