/**
 * Candidate feature extraction and confidence scoring.
 *
 * {@link extractFeatures} is the single source of truth for "what does this node
 * contain?" — used by both the scorer (to decide if a node is a comment) and
 * the parser (to build the final record), so the two never drift apart.
 *
 * {@link scoreCandidate} converts those features into a confidence score plus
 * human-readable reasons, and flags hard rejections (post/composer/nav/etc.).
 */

import {
  detectAuthorBadge,
  detectAvatar,
  detectCommentText,
  detectPinned,
  detectProfileLink,
  detectReactionCount,
  detectReplyButton,
  detectReplyCount,
  detectTimestamp,
  hasComposer,
  hasPostActionBar,
  isInNegativeRegion,
  looksSponsored,
  nestedArticleCount,
  type TimestampInfo,
} from './dom-utils';
import { getText } from '@/utils/dom';

/** The full feature bundle for a candidate node. */
export interface CommentFeatures {
  profileLink: HTMLAnchorElement | null;
  authorName: string;
  timestamp: TimestampInfo | null;
  text: string;
  avatar: string | null;
  reactionCount: number | null;
  replyCount: number | null;
  hasReplyButton: boolean;
  hasNestedReplies: boolean;
  isPinned: boolean;
  isAuthorBadge: boolean;
  ariaIsComment: boolean;
}

/** The result of scoring a candidate node. */
export interface ScoreResult {
  node: HTMLElement;
  features: CommentFeatures;
  score: number;
  positives: string[];
  negatives: string[];
  hardReject: boolean;
}

/** Scoring weights for positive comment signals. */
const WEIGHTS = {
  profileLink: 3,
  text: 3,
  timestamp: 3,
  ariaComment: 3,
  avatar: 1,
  reactions: 1,
  replyButton: 1,
  nestedReplies: 0.5,
} as const;

/**
 * Extract every feature needed by both the scorer and the parser.
 *
 * @param node - The candidate container element.
 */
export function extractFeatures(node: HTMLElement): CommentFeatures {
  const profileLink = detectProfileLink(node);
  const authorName = profileLink ? getText(profileLink) : '';
  const timestamp = detectTimestamp(node);
  const text = detectCommentText(node, [authorName, timestamp?.text ?? '']);
  const ariaLabel = node.getAttribute('aria-label') ?? '';

  return {
    profileLink,
    authorName,
    timestamp,
    text,
    avatar: detectAvatar(node),
    reactionCount: detectReactionCount(node),
    replyCount: detectReplyCount(node),
    hasReplyButton: detectReplyButton(node),
    hasNestedReplies: nestedArticleCount(node) > 0,
    isPinned: detectPinned(node),
    isAuthorBadge: detectAuthorBadge(node),
    ariaIsComment: /^comment by/i.test(ariaLabel),
  };
}

/**
 * Compute a confidence score and rejection reasons for a candidate node.
 *
 * Hard rejections short-circuit the score to `-Infinity` and record a reason
 * (surfaced in debug mode). Otherwise positive signals accumulate.
 *
 * @param node - The candidate container element.
 */
export function scoreCandidate(node: HTMLElement): ScoreResult {
  const features = extractFeatures(node);
  const positives: string[] = [];
  const negatives: string[] = [];

  // --- Hard rejections (structural / contextual) ---------------------------
  if (isInNegativeRegion(node)) negatives.push('In navigation/header/sidebar region');
  if (hasComposer(node)) negatives.push('Contains a comment composer/input');
  if (node.getAttribute('role') === 'feed') negatives.push('Is the comment list (role="feed")');
  if (looksSponsored(node)) negatives.push('Looks like sponsored/suggested content');
  if (hasPostActionBar(node)) negatives.push('Has post action bar (Comment + Share)');
  if (!features.profileLink && !features.text) negatives.push('No profile link and no text');

  const hardReject = negatives.length > 0;

  // --- Positive signals ----------------------------------------------------
  let score = 0;
  if (features.ariaIsComment) {
    score += WEIGHTS.ariaComment;
    positives.push('aria "Comment by"');
  }
  if (features.profileLink) {
    score += WEIGHTS.profileLink;
    positives.push('profile link');
  }
  if (features.text.length >= 2) {
    score += WEIGHTS.text;
    positives.push('comment text');
  }
  if (features.timestamp) {
    score += WEIGHTS.timestamp;
    positives.push('timestamp');
  }
  if (features.avatar) {
    score += WEIGHTS.avatar;
    positives.push('avatar');
  }
  if (features.reactionCount != null) {
    score += WEIGHTS.reactions;
    positives.push('reactions');
  }
  if (features.hasReplyButton) {
    score += WEIGHTS.replyButton;
    positives.push('reply button');
  }
  if (features.hasNestedReplies) {
    score += WEIGHTS.nestedReplies;
    positives.push('nested replies');
  }

  return {
    node,
    features,
    score: hardReject ? Number.NEGATIVE_INFINITY : score,
    positives,
    negatives,
    hardReject,
  };
}
