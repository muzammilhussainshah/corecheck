import { Module } from '@nestjs/common';
import { RetentionSweepService } from './retention-sweep.service.js';
import {
  ColdStorageController,
  RetentionController,
} from './retention.controller.js';
import { RetentionService } from './retention.service.js';

/** Data retention and cold storage (FRD 20). */
@Module({
  controllers: [RetentionController, ColdStorageController],
  providers: [RetentionService, RetentionSweepService],
})
export class RetentionModule {}
