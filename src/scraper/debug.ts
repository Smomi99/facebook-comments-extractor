/**
 * Debug logging for the detection pipeline.
 *
 * Enable in three ways:
 *   1. Pass `debug: true` in the extraction settings (wired through the engine).
 *   2. Set `localStorage.FBCE_DEBUG = '1'` in the page console.
 *   3. Call {@link setDebug} programmatically.
 *
 * When enabled, the detector prints per-strategy candidate/accepted counts and
 * grouped rejection reasons so you can see exactly why a node was kept or
 * dropped — invaluable when Facebook changes its DOM.
 */

const PREFIX = '[FBCE:detect]';

let debugEnabled = false;

// Auto-enable from localStorage if present (best-effort; ignore failures).
try {
  if (typeof localStorage !== 'undefined' && localStorage.getItem('FBCE_DEBUG') === '1') {
    debugEnabled = true;
  }
} catch {
  /* storage may be inaccessible in some frames — ignore. */
}

/** Toggle debug logging. */
export function setDebug(value: boolean): void {
  debugEnabled = value;
}

/** Whether debug logging is currently enabled. */
export function isDebug(): boolean {
  return debugEnabled;
}

/** Log a debug line (no-op unless debug is enabled). */
export function dlog(...args: unknown[]): void {
  if (debugEnabled) console.log(PREFIX, ...args);
}

/** Open a collapsible debug group (no-op unless enabled). */
export function dgroup(label: string): void {
  if (debugEnabled) console.group(`${PREFIX} ${label}`);
}

/** Close a debug group (no-op unless enabled). */
export function dgroupEnd(): void {
  if (debugEnabled) console.groupEnd();
}

/** Pretty-print a table (no-op unless enabled). */
export function dtable(data: unknown): void {
  if (debugEnabled) console.table(data);
}
