/**
 * Minimal namespaced logger so all extension logs are easy to filter in the
 * DevTools console (search for "[FBCE]").
 */

const PREFIX = '[FBCE]';

export const logger = {
  info(...args: unknown[]): void {
    console.info(PREFIX, ...args);
  },
  warn(...args: unknown[]): void {
    console.warn(PREFIX, ...args);
  },
  error(...args: unknown[]): void {
    console.error(PREFIX, ...args);
  },
  debug(...args: unknown[]): void {
    console.debug(PREFIX, ...args);
  },
};
