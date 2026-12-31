import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { UserImportsController } from './user-imports.controller.js';
import { UserImportsService } from './user-imports.service.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [AuthModule],
  controllers: [UsersController, UserImportsController],
  providers: [UsersService, UserImportsService],
})
export class UsersModule {}
