/**
 * Timing utilities used to pace DOM interactions politely.
 *
 * Using human-scale, slightly randomized delays keeps the extension responsive
 * while avoiding tight loops that hammer the page or the browser.
 */

/**
 * Resolve after `ms` milliseconds.
 *
 * @param ms - Delay duration in milliseconds.
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Resolve after a random duration between `min` and `max` milliseconds.
 * Helps spread out interactions so they feel natural and avoid bursts.
 *
 * @param min - Minimum delay in milliseconds.
 * @param max - Maximum delay in milliseconds.
 */
export function randomDelay(min: number, max: number): Promise<void> {
  const span = Math.max(0, max - min);
  return sleep(min + Math.floor(Math.random() * span));
}

/**
 * Poll a predicate until it returns true or a timeout elapses.
 *
 * @param predicate - Condition to wait for.
 * @param options - Timeout and polling interval configuration.
 * @returns `true` if the predicate passed, `false` on timeout.
 */
export async function waitFor(
  predicate: () => boolean,
  options: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<boolean> {
  const { timeoutMs = 8000, intervalMs = 250 } = options;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await sleep(intervalMs);
  }
  return predicate();
}
