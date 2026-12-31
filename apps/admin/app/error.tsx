'use client';

import { useEffect } from 'react';
import { PageFailed } from '@corecheck/ui';

export default function PageError({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  // Next handles the error here, so window never hears of it otherwise.
  useEffect(() => {
    window.dispatchEvent(
      new ErrorEvent('error', { error, message: error.message }),
    );
  }, [error]);
  return <PageFailed onRetry={reset} />;
}
