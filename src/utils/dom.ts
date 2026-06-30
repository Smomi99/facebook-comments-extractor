/**
 * DOM helper utilities shared by the scraper.
 *
 * These functions centralize defensive DOM access so the scraper logic stays
 * readable and resilient to Facebook's frequently changing markup.
 */

/**
 * Return the trimmed visible text of an element, or an empty string.
 *
 * @param el - The element to read.
 */
export function getText(el: Element | null | undefined): string {
  return el?.textContent?.trim() ?? '';
}

/**
 * Query a single descendant matching any of the provided selectors (in order).
 *
 * @param root - Root element to search within.
 * @param selectors - Candidate selectors, tried left to right.
 */
export function queryFirst<T extends Element = Element>(
  root: ParentNode,
  selectors: string[],
): T | null {
  for (const selector of selectors) {
    const found = root.querySelector<T>(selector);
    if (found) return found;
  }
  return null;
}

/**
 * Determine whether an element is currently rendered and visible.
 *
 * @param el - The element to test.
 */
export function isVisible(el: Element | null | undefined): boolean {
  if (!el) return false;
  const rect = (el as HTMLElement).getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  const style = window.getComputedStyle(el as HTMLElement);
  return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
}

/**
 * Find **safe-to-click** expansion controls whose visible text matches one of
 * the supplied patterns ("View more comments", "View N replies", "Reply").
 *
 * Only true buttons (`role="button"`) are returned, and any candidate that is a
 * link or lives inside a link/timestamp is excluded — clicking those would
 * navigate Facebook to another post/comment instead of expanding in place.
 *
 * @param root - Root element to search within.
 * @param patterns - Regular expressions to test against each control's text.
 */
export function findControlsByText(
  root: ParentNode,
  patterns: RegExp[],
): HTMLElement[] {
  const candidates = root.querySelectorAll<HTMLElement>('[role="button"]');
  const matches: HTMLElement[] = [];
  candidates.forEach((node) => {
    // Never click links or anything nested inside a link/role=link — those
    // navigate away (this is what was "changing the targeted post").
    if (node.closest('a, [role="link"]')) return;
    const text = getText(node);
    if (!text || text.length > 60) return;
    if (patterns.some((p) => p.test(text)) && isVisible(node)) {
      matches.push(node);
    }
  });
  return matches;
}

/**
 * Parse a compact engagement count such as "1.2K", "3,400", or "2M" into a
 * number. Returns null when no number can be derived.
 *
 * @param raw - The raw count string.
 */
export function parseCount(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const match = raw.replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
  if (!match) return null;
  const value = parseFloat(match[1]);
  if (Number.isNaN(value)) return null;
  const unit = match[2]?.toUpperCase();
  const multiplier = unit === 'K' ? 1e3 : unit === 'M' ? 1e6 : unit === 'B' ? 1e9 : 1;
  return Math.round(value * multiplier);
}

/**
 * Compute a stable, low-collision hash for a string. Used as a fallback comment
 * identifier when no permalink is available.
 *
 * @param input - The string to hash.
 */
export function hashString(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 33) ^ input.charCodeAt(i);
  }
  // Convert to unsigned and base36 for compactness.
  return (hash >>> 0).toString(36);
}

/**
 * Find the first vertically-scrollable element under `root` (used to scroll a
 * post/photo dialog's own comment pane instead of the page behind it).
 *
 * @param root - Root to search within (e.g. a `role="dialog"`).
 */
export function findScrollableContainer(root: ParentNode): HTMLElement | null {
  const els = root.querySelectorAll<HTMLElement>('div');
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    if (el.scrollHeight > el.clientHeight + 80) {
      const overflowY = window.getComputedStyle(el).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll') return el;
    }
  }
  return null;
}

/**
 * Smoothly scroll the page (or a specific scrollable element) toward the bottom
 * to encourage Facebook to lazy-load additional comments.
 *
 * @param target - Optional scroll container; defaults to the window/document.
 */
export function scrollDown(target?: HTMLElement | null): void {
  if (target && target.scrollHeight > target.clientHeight) {
    target.scrollTo({ top: target.scrollHeight, behavior: 'smooth' });
    return;
  }
  window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
}
