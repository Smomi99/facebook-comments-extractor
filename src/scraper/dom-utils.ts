/**
 * DOM inspection helpers for heuristic comment detection.
 *
 * These are the reusable, single-responsibility "atoms" the detector, scorer,
 * and parser compose. They never depend on obfuscated class names — only on
 * structure, ARIA semantics, and human-readable text/URL patterns.
 *
 * Nesting awareness: a parent comment's DOM subtree contains its replies (also
 * comment articles). To avoid a parent stealing a reply's author/text/time,
 * every field detector operates over the node's **own** content via
 * {@link ownDescendants}, which excludes anything inside a nested comment
 * article.
 */

import { getText, isVisible, parseCount } from '@/utils/dom';
import {
  ABSOLUTE_TIME_PATTERNS,
  AUTHOR_BADGE_PATTERNS,
  COMPOSER_SELECTOR,
  NEGATIVE_REGION_SELECTOR,
  NON_PROFILE_HREF_PATTERN,
  PINNED_PATTERNS,
  PROFILE_URL_PATTERNS,
  RELATIVE_TIME_PATTERN,
  RESERVED_ROUTE_PATTERN,
  REPLY_BUTTON_PATTERN,
  SPONSORED_PATTERN,
  UI_STOPWORDS,
  VIEW_REPLIES_PATTERNS,
} from './selectors';

/** Information about a detected timestamp. */
export interface TimestampInfo {
  element: Element;
  text: string;
  iso: string | null;
}

/* -------------------------------------------------------------------------- */
/* Generic helpers                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Return visible elements under `root` matching `selector`.
 *
 * @param root - Root to search within.
 * @param selector - CSS selector.
 */
export function findVisibleNodes<T extends Element = Element>(
  root: ParentNode,
  selector: string,
): T[] {
  return Array.from(root.querySelectorAll<T>(selector)).filter((el) => isVisible(el));
}

/**
 * True when `el`'s nearest comment-article ancestor (within `node`) is `node`
 * itself — i.e. `el` is `node`'s own content, not content of a nested reply.
 *
 * @param node - The candidate container.
 * @param el - A descendant element being considered.
 */
function isOwnContent(node: Element, el: Element): boolean {
  const article = el.closest('[role="article"]');
  if (!article) return true; // no article boundary at all → treat as own
  if (article === node) return true; // node is the article and owns el
  if (node.contains(article) && article !== node) return false; // el is in a nested reply
  return true; // article is an ancestor of node, not nested → fine
}

/**
 * Descendants of `node` matching `selector`, excluding anything inside a nested
 * comment article (so parents don't absorb their replies' fields).
 *
 * @param node - Container element.
 * @param selector - CSS selector.
 */
export function ownDescendants<T extends Element = Element>(
  node: Element,
  selector: string,
): T[] {
  const out: T[] = [];
  node.querySelectorAll<T>(selector).forEach((el) => {
    if (isOwnContent(node, el)) out.push(el);
  });
  return out;
}

/** Number of nested comment articles directly contained by `node`. */
export function nestedArticleCount(node: Element): number {
  let count = 0;
  node.querySelectorAll('[role="article"]').forEach((a) => {
    if (a !== node) count += 1;
  });
  return count;
}

/** True if `node` sits inside a navigation/banner/sidebar region. */
export function isInNegativeRegion(node: Element): boolean {
  return node.closest(NEGATIVE_REGION_SELECTOR) != null;
}

/** True if `node` contains a comment composer/input. */
export function hasComposer(node: Element): boolean {
  return node.querySelector(COMPOSER_SELECTOR) != null;
}

/** True if the node's leading text looks like sponsored/suggested content. */
export function looksSponsored(node: Element): boolean {
  return SPONSORED_PATTERN.test(getText(node).slice(0, 200));
}

/** Find the nearest ancestor of `node` that is a member of `set`. */
export function closestAncestorIn(
  node: Element,
  set: Set<HTMLElement>,
  maxDepth = 16,
): HTMLElement | null {
  let cur = node.parentElement;
  let depth = 0;
  while (cur && depth < maxDepth) {
    if (set.has(cur)) return cur;
    cur = cur.parentElement;
    depth += 1;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Text classification                                                        */
/* -------------------------------------------------------------------------- */

/** True when `text` is UI chrome (a control label, count, or timestamp). */
export function isUiText(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (t.length < 2) return true;
  if (UI_STOPWORDS.has(t)) return true;
  if (/^\d[\d,.]*$/.test(t)) return true; // bare numbers (counts)
  if (RELATIVE_TIME_PATTERN.test(text)) return true;
  if (/^\d[\d,.]*\s+repl(y|ies)$/i.test(text)) return true;
  if (/^(like|reply|share)(\s*[·•|]\s*(like|reply|share))*$/i.test(text)) return true;
  return false;
}

/* -------------------------------------------------------------------------- */
/* Field detectors                                                            */
/* -------------------------------------------------------------------------- */

/** True when `href` looks like a user profile rather than a post/media link. */
export function isProfileHref(href: string | null | undefined): boolean {
  if (!href || href === '#') return false;
  if (NON_PROFILE_HREF_PATTERN.test(href)) return false;
  // Absolute profile patterns.
  if (PROFILE_URL_PATTERNS.some((p) => p.test(href))) return true;
  // Vanity username as a root-relative path ("/john.doe").
  if (/^\/[A-Za-z0-9.]+\/?(\?|$)/.test(href) && !RESERVED_ROUTE_PATTERN.test(href)) {
    return true;
  }
  // Absolute vanity username.
  if (/^https?:\/\/(www\.|m\.|web\.)?facebook\.com\/[A-Za-z0-9.]+\/?(\?|$)/i.test(href)) {
    const path = href.replace(/^https?:\/\/[^/]+/i, '');
    return !RESERVED_ROUTE_PATTERN.test(path);
  }
  return false;
}

/**
 * Detect the author profile link inside `node`. Prefers a link bearing the
 * author's visible name; falls back to a bare avatar link.
 *
 * @param node - Comment container.
 */
export function detectProfileLink(node: Element): HTMLAnchorElement | null {
  const anchors = ownDescendants<HTMLAnchorElement>(node, 'a[href]');
  let fallback: HTMLAnchorElement | null = null;
  for (const a of anchors) {
    if (!isProfileHref(a.getAttribute('href'))) continue;
    const text = getText(a);
    if (text && text.length <= 60 && !isTimeText(text)) return a; // named link
    if (!fallback) fallback = a; // avatar (no text)
  }
  return fallback;
}

/** True when text matches a relative or absolute time pattern. */
export function isTimeText(text: string): boolean {
  if (!text || text.length > 40) return false;
  return RELATIVE_TIME_PATTERN.test(text) || ABSOLUTE_TIME_PATTERNS.some((p) => p.test(text));
}

/**
 * Detect the comment's timestamp element/text/iso inside `node`.
 *
 * @param node - Comment container.
 */
export function detectTimestamp(node: Element): TimestampInfo | null {
  const candidates = ownDescendants(node, 'a[role="link"], a, abbr, time');
  for (const el of candidates) {
    const text = getText(el);
    if (isTimeText(text)) {
      const iso =
        el.getAttribute('title') ||
        el.querySelector('[title]')?.getAttribute('title') ||
        el.getAttribute('datetime') ||
        null;
      return { element: el, text, iso };
    }
  }
  // Fallback: an element with a date-like title attribute.
  const titled = ownDescendants(node, '[title]').find((el) => {
    const t = el.getAttribute('title') ?? '';
    return ABSOLUTE_TIME_PATTERNS.some((p) => p.test(t));
  });
  if (titled) {
    const t = titled.getAttribute('title') ?? '';
    return { element: titled, text: getText(titled) || t, iso: t };
  }
  return null;
}

/**
 * Detect the comment body text inside `node`, excluding the author name, the
 * timestamp, and UI chrome. Returns the longest plausible block.
 *
 * @param node - Comment container.
 * @param exclude - Strings to exclude (e.g. author name, timestamp text).
 */
export function detectCommentText(node: Element, exclude: string[] = []): string {
  const ex = new Set(exclude.map((s) => s.trim()).filter(Boolean));
  const blocks = ownDescendants(node, 'div[dir="auto"], span[dir="auto"]');
  let best = '';
  for (const block of blocks) {
    const text = getText(block);
    if (!text || ex.has(text) || isUiText(text)) continue;
    if (text.length > best.length) best = text;
  }
  return best;
}

/**
 * Detect the author avatar image URL inside `node`.
 *
 * @param node - Comment container.
 */
export function detectAvatar(node: Element): string | null {
  for (const selector of ['image', 'svg image', 'img[referrerpolicy]', 'img']) {
    const el = ownDescendants(node, selector)[0];
    if (!el) continue;
    const href =
      el.getAttribute('xlink:href') || el.getAttribute('href') || el.getAttribute('src');
    if (href) return href;
  }
  return null;
}

/**
 * Detect the reaction/like count inside `node` (when shown).
 *
 * @param node - Comment container.
 */
export function detectReactionCount(node: Element): number | null {
  const el = ownDescendants(node, '[aria-label]').find((n) =>
    /reaction|likes?\b/i.test(n.getAttribute('aria-label') ?? ''),
  );
  if (el) {
    const count = parseCount(el.getAttribute('aria-label'));
    if (count != null) return count;
  }
  return null;
}

/**
 * Detect whether `node` exposes a bare "Reply" action control.
 *
 * @param node - Comment container.
 */
export function detectReplyButton(node: Element): boolean {
  const controls = ownDescendants(node, '[role="button"], a[role="link"], div[role="button"]');
  return controls.some((c) => REPLY_BUTTON_PATTERN.test(getText(c)));
}

/**
 * Detect a reply count (e.g. from a "View 3 replies" control) inside `node`.
 *
 * @param node - Comment container.
 */
export function detectReplyCount(node: Element): number | null {
  const controls = ownDescendants(node, '[role="button"], a, span');
  for (const c of controls) {
    const text = getText(c);
    if (VIEW_REPLIES_PATTERNS.some((p) => p.test(text))) {
      const match = text.match(/(\d[\d,.]*)\s+repl/i);
      if (match) return parseCount(match[1]);
    }
  }
  return null;
}

/** Detect a pinned indicator on `node`. */
export function detectPinned(node: Element): boolean {
  const label = node.getAttribute('aria-label') ?? '';
  if (PINNED_PATTERNS.some((p) => p.test(label))) return true;
  const nodes = ownDescendants(node, 'span, div[role="note"]');
  for (let i = 0; i < nodes.length && i < 40; i++) {
    if (PINNED_PATTERNS.some((p) => p.test(getText(nodes[i])))) return true;
  }
  return false;
}

/** Detect an author/admin badge on `node`. */
export function detectAuthorBadge(node: Element): boolean {
  const nodes = ownDescendants(node, 'span, div[role="note"]');
  for (let i = 0; i < nodes.length && i < 40; i++) {
    if (AUTHOR_BADGE_PATTERNS.some((p) => p.test(getText(nodes[i])))) return true;
  }
  return false;
}

/**
 * Detect whether `node` carries a post-style engagement action bar (both a
 * "Comment" and a "Share" action). Comments expose "Like · Reply" instead, so
 * this is a strong signal that `node` is the original post, not a comment.
 *
 * @param node - Candidate container.
 */
export function hasPostActionBar(node: Element): boolean {
  const controls = ownDescendants(node, '[role="button"], a[role="link"], div[role="button"]');
  let hasShare = false;
  let hasComment = false;
  for (const c of controls) {
    const t = getText(c).toLowerCase();
    if (t === 'share') hasShare = true;
    else if (t === 'comment') hasComment = true;
    if (hasShare && hasComment) return true;
  }
  return false;
}
