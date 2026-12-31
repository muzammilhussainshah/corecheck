import { ConsoleLogger } from '@nestjs/common';
import type { ErrorReporter } from '@corecheck/shared';

/**
 * The server log, which also reports every logged error (NFR-008): requests
 * that failed unexpectedly and background work alike, as both log them.
 */
export class ReportingLogger extends ConsoleLogger {
  constructor(private readonly report: ErrorReporter) {
    super();
  }

  override error(message: unknown, ...rest: unknown[]): void {
    super.error(message, ...rest);
    const stack = rest.find(
      (item): item is string =>
        typeof item === 'string' && item.includes('\n    at '),
    );
    const context = rest.at(-1);
    const error =
      message instanceof Error ? message : new Error(String(message));
    if (stack) {
      const [, name, detail] = /^(\w+)(?:: (.*))?/.exec(stack) ?? [];
      error.name = name ?? 'Error';
      // The log line says where; the stack says what went wrong.
      error.message = detail ?? error.message;
      error.stack = stack;
    } else if (!(message instanceof Error)) error.stack = '';
    this.report({
      error,
      where:
        typeof context === 'string' && context !== stack ? context : 'server',
    });
  }
}
