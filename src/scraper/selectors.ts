/**
 * Patterns and semantic hints used by the heuristic detection pipeline.
 *
 * IMPORTANT: This file deliberately contains **no obfuscated CSS class names**.
 * Detection is driven by structure and semantics (see `comment-detector.ts` and
 * `candidate-scoring.ts`). The values here are limited to:
 *   - URL patterns (stable, public)
 *   - human-readable control text ("View more comments", "Reply")
 *   - ARIA roles (semantic, not styling)
 *   - time/profile text patterns
 *
 * These are *hints* combined by the scorer — never the sole basis for a match.
 */

/* -------------------------------------------------------------------------- */
/* Page-level URL detection                                                   */
/* -------------------------------------------------------------------------- */

/** URL fragments that indicate the page is a viewable Facebook post. */
export const SUPPORTED_PATH_PATTERNS: RegExp[] = [
  /\/posts\//i,
  /\/permalink\//i,
  /\/permalink\.php/i,
  /\/photo/i,
  /\/videos\//i,
  /\/watch\b/i,
  /\/story\.php/i,
  /\/groups\/[^/]+\/(posts|permalink)\//i,
  /\/share\/(p|v)\//i,
  /comment_id=/i,
  /story_fbid=/i,
];

/* -------------------------------------------------------------------------- */
/* Control text patterns (used to find on-page expansion controls)            */
/* -------------------------------------------------------------------------- */

/** "Load more comments" style controls. */
export const MORE_COMMENTS_PATTERNS: RegExp[] = [
  /view\s+more\s+comments/i,
  /view\s+previous\s+comments/i,
  /more\s+comments/i,
  /view\s+\d[\d,.]*\s+more\s+comments/i,
];

/** "View replies" style controls. */
export const VIEW_REPLIES_PATTERNS: RegExp[] = [
  /view\s+\d[\d,.]*\s+repl(y|ies)/i,
  /view\s+all\s+\d[\d,.]*\s+repl(y|ies)/i,
  /\d[\d,.]*\s+repl(y|ies)/i,
  /view\s+more\s+repl(y|ies)/i,
];

/** A bare "Reply" action control. */
export const REPLY_BUTTON_PATTERN = /^\s*reply\s*$/i;

/* -------------------------------------------------------------------------- */
/* Badge / indicator text patterns                                            */
/* -------------------------------------------------------------------------- */

/** Pinned-comment indicators. */
export const PINNED_PATTERNS: RegExp[] = [/pinned/i];

/** Author/admin badge indicators. */
export const AUTHOR_BADGE_PATTERNS: RegExp[] = [/^author$/i, /^admin$/i, /^top fan$/i];

/* -------------------------------------------------------------------------- */
/* Time text patterns                                                         */
/* -------------------------------------------------------------------------- */

/** Relative time like "5h", "2 days ago", "3w", "Just now". */
export const RELATIVE_TIME_PATTERN =
  /^\s*\d{1,3}\s*(s|m|h|d|w|y|sec|secs|seconds|min|mins|minutes|hr|hrs|hour|hours|day|days|wk|wks|week|weeks|mo|mos|month|months|yr|yrs|year|years)\s*(ago)?\s*$/i;

/** Absolute time like "June 12 at 3:00 PM", "Yesterday", "12:45 PM". */
export const ABSOLUTE_TIME_PATTERNS: RegExp[] = [
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b/i,
  /\b\d{1,2}:\d{2}\s*(am|pm)?\b/i,
  /\b(yesterday|just now|moments ago)\b/i,
];

/* -------------------------------------------------------------------------- */
/* Profile URL detection                                                      */
/* -------------------------------------------------------------------------- */

/** Hrefs that look like a user profile (not a post/photo/permalink). */
export const PROFILE_URL_PATTERNS: RegExp[] = [
  /facebook\.com\/profile\.php\?id=\d+/i,
  /facebook\.com\/people\//i,
  /facebook\.com\/groups\/[^/]+\/user\//i,
];

/** Hrefs that are clearly NOT profiles (used to exclude permalinks/media). */
export const NON_PROFILE_HREF_PATTERN =
  /comment_id=|story_fbid=|\/(posts|permalink|photo|photos|videos|video|watch|reel|story|events|marketplace|gaming|groups\/[^/]+\/?$)\b/i;

/** First-path-segment routes that are app sections, never usernames. */
export const RESERVED_ROUTE_PATTERN =
  /^\/(watch|photo|photos|videos|video|posts|permalink|story|stories|groups|events|marketplace|gaming|reel|reels|pages|bookmarks|friends|messages|notifications|settings|help)\b/i;

/* -------------------------------------------------------------------------- */
/* Region / role hints                                                        */
/* -------------------------------------------------------------------------- */

/** Regions a real comment never lives in (chrome/navigation). */
export const NEGATIVE_REGION_SELECTOR =
  '[role="banner"], [role="navigation"], [role="complementary"], [role="contentinfo"], [role="menu"], [role="menubar"], [role="toolbar"]';

/** Semantic roles that hint "this could be a comment container". */
export const ARTICLE_HINT_SELECTOR = '[role="article"], [role="listitem"]';

/** Composer / input detection. */
export const COMPOSER_SELECTOR =
  '[role="textbox"], [contenteditable="true"], textarea, input[type="text"]';

/** Sponsored / suggested content markers. */
export const SPONSORED_PATTERN = /\b(sponsored|suggested for you|paid partnership)\b/i;

/* -------------------------------------------------------------------------- */
/* UI stopwords (text that is chrome, not comment content)                    */
/* -------------------------------------------------------------------------- */

export const UI_STOPWORDS = new Set<string>([
  'like',
  'reply',
  'share',
  'comment',
  'comments',
  'follow',
  'more',
  'see more',
  'see translation',
  'edited',
  'hide',
  'report',
  'most relevant',
  'all comments',
  'newest',
  'top fan',
  'author',
  'admin',
  'write a comment…',
  'write a comment',
  'send',
  'react',
  'remove',
  'top comments',
  'view more comments',
  'view previous comments',
  'write a public comment…',
]);
