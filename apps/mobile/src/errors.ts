import { createErrorReporter } from '@corecheck/shared';
import { sentryDsn } from '../app.json';

/**
 * Sends JavaScript errors nobody handled to Sentry (NFR-008), then lets React
 * Native deal with them as before. Crashes in native code are reported by
 * App Store Connect and Google Play.
 */
export const startErrorReporting = (): void => {
  if (__DEV__ || !sentryDsn) return;
  const report = createErrorReporter({
    dsn: sentryDsn,
    app: 'mobile',
    environment: 'production',
  });
  const previous = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    report({ error, where: isFatal ? 'fatal' : 'app' });
    previous(error, isFatal);
  });
};
