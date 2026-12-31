import './config/load-env-file.js';
import { NestFactory } from '@nestjs/core';
import { createErrorReporter } from '@corecheck/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { ReportingLogger } from './common/reporting-logger.js';
import { APP_CONFIG, type AppConfig } from './config/app-config.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  logger: new ReportingLogger(
    createErrorReporter({
      dsn: process.env.SENTRY_DSN,
      app: 'api',
      environment: process.env.NODE_ENV ?? 'production',
    }),
  ),
});
const config = app.get<AppConfig>(APP_CONFIG);
configureApp(app, config);
await app.listen(config.PORT);
