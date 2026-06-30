/**
 * Shared type definitions for the Facebook Comment Extractor extension.
 *
 * These types form the contract between the popup, the content script, and the
 * scraper/exporter modules. Keeping them in one place makes the data model easy
 * to extend (e.g. adding sentiment, language, or spam fields in the future).
 */

/**
 * A single extracted Facebook comment.
 *
 * Every field that may not be publicly visible is nullable, so consumers can
 * reliably distinguish "not present" from an empty value.
 */
export interface FacebookComment {
  /** Stable, deduplication-safe identifier (permalink comment id or content hash). */
  id: string;
  /** Display name of the comment author. */
  author: string;
  /** Absolute URL to the author's profile, when available. */
  profileUrl: string | null;
  /** Absolute URL to the author's profile/avatar image, when available. */
  profileImageUrl: string | null;
  /** The comment's textual content. */
  text: string;
  /** Human-readable timestamp text as shown by Facebook (e.g. "5h", "June 12"). */
  timestamp: string | null;
  /** ISO timestamp parsed from the comment's title attribute, when available. */
  isoTimestamp: string | null;
  /** Direct permalink to the comment, when available. */
  permalink: string | null;
  /** Number of reactions/likes, when shown. */
  reactionCount: number | null;
  /** Number of replies to this comment, when shown. */
  replyCount: number | null;
  /** True when this comment is a reply nested under another comment. */
  isReply: boolean;
  /** True when the comment is flagged as authored by the Page/Post author/admin. */
  isAuthorComment: boolean;
  /** True when the comment is pinned. */
  isPinned: boolean;
  /** ISO timestamp of when this extension extracted the comment. */
  extractedAt: string;
}

/** User-configurable extraction options set from the popup. */
export interface ExtractionSettings {
  /** Stop after collecting this many comments. */
  maxComments: number;
  /** When true, expand and include nested replies. */
  includeReplies: boolean;
  /** When true, automatically scroll/click to load more visible comments. */
  autoScroll: boolean;
  /**
   * When true, the detection pipeline prints verbose diagnostics to the page
   * console (per-strategy counts, rejection reasons). Optional; defaults off.
   * Can also be enabled via `localStorage.FBCE_DEBUG = '1'`.
   */
  debug?: boolean;
}

/** Lifecycle status of an extraction run. */
export type ExtractionStatus =
  | 'idle'
  | 'running'
  | 'stopping'
  | 'stopped'
  | 'completed'
  | 'error';

/** A lightweight snapshot of extraction progress, shared with the popup. */
export interface ExtractionState {
  status: ExtractionStatus;
  /** Number of unique comments collected so far. */
  collected: number;
  /** Target number of comments (the configured maximum). */
  target: number;
  /** URL of the post currently being processed. */
  postUrl: string | null;
  /** Whether the active page is a supported Facebook post. */
  supported: boolean;
  /** Human-friendly status message for display. */
  message: string;
  /** ISO timestamp of the last update. */
  updatedAt: string;
}

/** Message channel identifiers between popup and content script. */
export enum MessageType {
  PING = 'FBCE_PING',
  START = 'FBCE_START',
  STOP = 'FBCE_STOP',
  GET_STATUS = 'FBCE_GET_STATUS',
  GET_COMMENTS = 'FBCE_GET_COMMENTS',
  CLEAR = 'FBCE_CLEAR',
  PROGRESS = 'FBCE_PROGRESS',
}

/** Messages sent from the popup to the content script. */
export type PopupToContentMessage =
  | { type: MessageType.PING }
  | { type: MessageType.START; settings: ExtractionSettings }
  | { type: MessageType.STOP }
  | { type: MessageType.GET_STATUS }
  | { type: MessageType.GET_COMMENTS }
  | { type: MessageType.CLEAR };

/** Broadcast emitted by the content script as extraction progresses. */
export interface ProgressMessage {
  type: MessageType.PROGRESS;
  state: ExtractionState;
}

/** Response to {@link MessageType.GET_STATUS} and {@link MessageType.PING}. */
export interface StatusResponse {
  ok: true;
  state: ExtractionState;
}

/** Response to {@link MessageType.GET_COMMENTS}. */
export interface CommentsResponse {
  ok: true;
  comments: FacebookComment[];
}

/** Generic acknowledgement response. */
export interface AckResponse {
  ok: true;
  state?: ExtractionState;
}

/** Error response shape used when a handler fails. */
export interface ErrorResponse {
  ok: false;
  error: string;
}

export type ContentResponse =
  | StatusResponse
  | CommentsResponse
  | AckResponse
  | ErrorResponse;

/** Supported export formats. */
export type ExportFormat = 'csv' | 'json';
