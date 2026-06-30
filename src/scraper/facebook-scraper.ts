/**
 * Facebook page facade.
 *
 * Page-level detection (is this a supported post? what's the canonical URL?) and
 * convenience re-exports of the detection/parsing pipeline. The heavy lifting
 * lives in `comment-detector.ts`, `candidate-scoring.ts`, and `comment-parser.ts`.
 */

import { SUPPORTED_PATH_PATTERNS } from './selectors';
import { isTimeText } from './dom-utils';
import { getText } from '@/utils/dom';

/**
 * Determine whether the current page is a supported Facebook post likely to
 * contain comments. Uses URL shape plus the presence of article-like content.
 */
export function isSupportedFacebookPage(): boolean {
  const { hostname, href } = window.location;
  const isFacebookHost = /(^|\.)facebook\.com$/i.test(hostname);
  if (!isFacebookHost) return false;

  const matchesPostUrl = SUPPORTED_PATH_PATTERNS.some((p) => p.test(href));
  return matchesPostUrl || quickHasComments();
}

/**
 * Cheap predicate for "are there comments on screen yet?" — used to poll while
 * the page hydrates, without running the full (heavier) detection pipeline.
 */
export function quickHasComments(): boolean {
  if (document.querySelector('[role="article"]')) return true;
  // Fall back to spotting any relative/absolute timestamp link.
  const timeish = document.querySelectorAll('a[role="link"], abbr, time');
  for (let i = 0; i < timeish.length && i < 200; i++) {
    if (isTimeText(getText(timeish[i]))) return true;
  }
  return false;
}

/**
 * Best-effort resolution of the canonical post URL for the current page.
 */
export function getCurrentPostUrl(): string {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonical?.href) return canonical.href;
  const og = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
  if (og?.content) return og.content;
  return window.location.href;
}

// Convenience re-exports so callers can import from one place.
export { detectComments, detectInNodes } from './comment-detector';
export { parseComment } from './comment-parser';
