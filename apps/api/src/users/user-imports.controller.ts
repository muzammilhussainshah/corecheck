import {
  Controller,
  Get,
  Header,
  HttpCode,
  Patch,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import type { z } from 'zod';
import {
  updateImportRowSchema,
  USER_IMPORT_MAX_BYTES,
  type UserImportCommit,
  type UserImportDetail,
  type UserImportSummary,
} from '@corecheck/shared';
import type { CustomerAuth } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { IdParam, ValidBody } from '../common/validation.js';
import type { FileOutput } from '../plants/plant-output.service.js';
import { UserImportsService } from './user-imports.service.js';

const send = (file: FileOutput, res: Response): StreamableFile => {
  res.setHeader('X-Filename', encodeURIComponent(file.filename));
  return new StreamableFile(file.body, {
    type: file.contentType,
    length: file.body.length,
  });
};

/** User import (FRD 19.3), open to whoever may add users. */
@Controller('user-imports')
export class UserImportsController {
  constructor(private readonly imports: UserImportsService) {}

  @Get('template')
  @RequirePermissions('users.manage')
  async template(
    @CurrentAuth() auth: CustomerAuth,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return send(await this.imports.template(auth), res);
  }

  @Get()
  @RequirePermissions('users.manage')
  list(@CurrentAuth() auth: CustomerAuth): Promise<UserImportSummary[]> {
    return this.imports.list(auth);
  }

  @Post()
  @RequirePermissions('users.manage')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: USER_IMPORT_MAX_BYTES + 1, files: 1 },
    }),
  )
  upload(
    @CurrentAuth() auth: CustomerAuth,
    @UploadedFile()
    file: { buffer: Buffer; size: number; originalname?: string } | undefined,
  ): Promise<UserImportDetail> {
    return this.imports.upload(auth, file);
  }

  @Get(':id')
  @RequirePermissions('users.manage')
  get(
    @CurrentAuth() auth: CustomerAuth,
    @IdParam('Import') id: string,
  ): Promise<UserImportDetail> {
    return this.imports.get(auth, id);
  }

  @Patch(':id/rows/:rowId')
  @RequirePermissions('users.manage')
  updateRow(
    @CurrentAuth() auth: CustomerAuth,
    @IdParam('Import') id: string,
    @IdParam('Row', 'rowId') rowId: string,
    @ValidBody(updateImportRowSchema)
    body: z.output<typeof updateImportRowSchema>,
  ): Promise<UserImportDetail> {
    return this.imports.updateRow(auth, id, rowId, body);
  }

  /** Temporary PINs are in this response only, so it must not be cached. */
  @Post(':id/commit')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('users.manage')
  commit(
    @CurrentAuth() auth: CustomerAuth,
    @IdParam('Import') id: string,
  ): Promise<UserImportCommit> {
    return this.imports.commit(auth, id);
  }

  @Get(':id/report')
  @RequirePermissions('users.manage')
  async report(
    @CurrentAuth() auth: CustomerAuth,
    @IdParam('Import') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return send(await this.imports.report(auth, id), res);
  }
}
