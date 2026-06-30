/**
 * Comment parser — relative field extraction.
 *
 * Given a detected comment container, build a structured {@link FacebookComment}
 * by locating each field *relative to that container* (never via fixed global
 * selectors). It reuses {@link extractFeatures} so parsing and detection share
 * one definition of every field.
 */

import type { FacebookComment } from '@/types';
import { hashString } from '@/utils/dom';
import { extractFeatures } from './candidate-scoring';

/** Options that the engine supplies based on global structure. */
export interface ParseOptions {
  /** Whether this container is nested under another detected comment. */
  isReply: boolean;
}

/**
 * Normalize an href into an absolute, de-tracked URL.
 *
 * @param href - Raw href value.
 */
function normalizeUrl(href: string | null): string | null {
  if (!href || href === '#') return null;
  try {
    const url = new URL(href, window.location.origin);
    ['__cft__', '__tn__', '_rdc', '_rdr', 'fref', 'refid'].forEach((p) =>
      url.searchParams.delete(p),
    );
    return url.toString();
  } catch {
    return href;
  }
}

/**
 * Derive the comment permalink from the timestamp anchor or a comment_id link.
 *
 * @param node - The comment container.
 * @param timestampEl - The detected timestamp element, if any.
 */
function derivePermalink(node: HTMLElement, timestampEl: Element | null): string | null {
  if (timestampEl instanceof HTMLAnchorElement && timestampEl.getAttribute('href')) {
    return normalizeUrl(timestampEl.getAttribute('href'));
  }
  const anchor = node.querySelector<HTMLAnchorElement>(
    'a[href*="comment_id"], a[href*="story_fbid"]',
  );
  return normalizeUrl(anchor?.getAttribute('href') ?? null);
}

/**
 * Derive a stable, dedup-safe identifier. Prefers the permalink's comment id,
 * then the permalink path, then a content hash.
 *
 * @param permalink - The comment permalink, if available.
 * @param author - Author name.
 * @param text - Comment text.
 * @param timestamp - Timestamp text.
 */
function deriveId(
  permalink: string | null,
  author: string,
  text: string,
  timestamp: string | null,
): string {
  if (permalink) {
    try {
      const url = new URL(permalink);
      const commentId =
        url.searchParams.get('comment_id') || url.searchParams.get('reply_comment_id');
      if (commentId) return `cid:${commentId}`;
      return `url:${url.pathname}${url.search}`;
    } catch {
      /* fall through to content hash */
    }
  }
  return `h:${hashString(`${author}|${text}|${timestamp ?? ''}`)}`;
}

/**
 * Parse a detected comment container into a {@link FacebookComment}, or null if
 * it lacks the minimum identifying content.
 *
 * @param node - The detected comment container.
 * @param options - Structural hints (e.g. reply status).
 */
export function parseComment(node: HTMLElement, options: ParseOptions): FacebookComment | null {
  const f = extractFeatures(node);

  // Require at least an author or some text to be a real comment.
  if (!f.profileLink && !f.text) return null;

  const author = f.authorName || 'Unknown';
  const text = f.text;
  const timestamp = f.timestamp?.text ?? null;
  const permalink = derivePermalink(node, f.timestamp?.element ?? null);

  return {
    id: deriveId(permalink, author, text, timestamp),
    author,
    profileUrl: normalizeUrl(f.profileLink?.getAttribute('href') ?? null),
    profileImageUrl: f.avatar,
    text,
    timestamp,
    isoTimestamp: f.timestamp?.iso ?? null,
    permalink,
    reactionCount: f.reactionCount,
    replyCount: f.replyCount,
    isReply: options.isReply,
    isAuthorComment: f.isAuthorBadge,
    isPinned: f.isPinned,
    extractedAt: new Date().toISOString(),
  };
}
