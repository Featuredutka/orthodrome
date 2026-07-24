/**
 * Lightweight, opt-in logging for process monitoring.
 *
 * Disabled by default (zero overhead). Enable with `debug: true` in config to
 * stream the full pipeline to the console, or pass a custom `logger` sink to
 * route logs anywhere (a file, a crash reporter, your own logger).
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** A log sink receives every emitted log line. */
export type LogSink = (
  level: LogLevel,
  message: string,
  meta?: unknown
) => void;

export interface Logger {
  debug(message: string, meta?: unknown): void;
  info(message: string, meta?: unknown): void;
  warn(message: string, meta?: unknown): void;
  error(message: string, meta?: unknown): void;
}

const noop = (): void => {};

/** Default console sink with an `[orthodrome]` prefix. */
const consoleSink: LogSink = (level, message, meta) => {
  const line = `[orthodrome] ${message}`;

  const fn =
    level === 'error'
      ? console.error
      : level === 'warn'
        ? console.warn
        : console.log;

  if (meta !== undefined) {
    fn(line, meta);
  } else {
    fn(line);
  }
};

export function createLogger(options: {
  enabled: boolean;
  sink?: LogSink;
}): Logger {
  if (!options.enabled) {
    return { debug: noop, info: noop, warn: noop, error: noop };
  }
  const sink = options.sink ?? consoleSink;
  return {
    debug: (message, meta) => sink('debug', message, meta),
    info: (message, meta) => sink('info', message, meta),
    warn: (message, meta) => sink('warn', message, meta),
    error: (message, meta) => sink('error', message, meta),
  };
}
