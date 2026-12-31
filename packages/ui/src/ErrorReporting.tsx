'use client';

import { Button, Center, Stack, Text, Title } from '@mantine/core';
import { useEffect } from 'react';
import { createErrorReporter } from '@corecheck/shared';

// Next puts the value in at build time; this package has no Node types.
declare const process: { env: { NODE_ENV?: string } };

/** Sends unexpected browser errors to Sentry when a DSN is set (NFR-008). */
export const ErrorReporting = ({
  app,
  dsn,
}: {
  app: 'web' | 'admin';
  dsn: string | undefined;
}) => {
  useEffect(() => {
    const report = createErrorReporter({
      dsn,
      app,
      environment: process.env.NODE_ENV ?? 'production',
    });
    const onError = (event: ErrorEvent) =>
      report({ error: event.error ?? event.message, where: 'window' });
    const onRejection = (event: PromiseRejectionEvent) =>
      report({ error: event.reason, where: 'promise' });
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [app, dsn]);
  return null;
};

/** Shown in place of a page that failed, with a way to carry on. */
export const PageFailed = ({ onRetry }: { onRetry: () => void }) => (
  <Center mih={320} p="md">
    <Stack align="center" gap="sm" role="alert">
      <Title order={2}>This page stopped working</Title>
      <Text c="dimmed" ta="center">
        Nothing you saved is lost. Try again, or open another page.
      </Text>
      <Button onClick={onRetry}>Try again</Button>
    </Stack>
  </Center>
);

/** Shown for an address that leads nowhere. */
export const PageMissing = () => (
  <Center mih="60vh" p="md">
    <Stack align="center" gap="sm">
      <Title order={2}>Page not found</Title>
      <Text c="dimmed" ta="center">
        The address may be mistyped, or the page may have moved.
      </Text>
      <Button component="a" href="/">
        Go to the home page
      </Button>
    </Stack>
  </Center>
);
