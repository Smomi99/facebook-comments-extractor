/**
 * CSV exporter.
 *
 * Produces a UTF-8 CSV string with a header row and RFC 4180-compliant
 * escaping (fields containing commas, quotes, or newlines are quoted, and inner
 * quotes are doubled).
 */

import type { FacebookComment } from '@/types';

/** Ordered column definitions: header label + value accessor. */
const COLUMNS: ReadonlyArray<{ header: string; get: (c: FacebookComment) => unknown }> = [
  { header: 'id', get: (c) => c.id },
  { header: 'author', get: (c) => c.author },
  { header: 'text', get: (c) => c.text },
  { header: 'timestamp', get: (c) => c.timestamp },
  { header: 'iso_timestamp', get: (c) => c.isoTimestamp },
  { header: 'profile_url', get: (c) => c.profileUrl },
  { header: 'profile_image_url', get: (c) => c.profileImageUrl },
  { header: 'permalink', get: (c) => c.permalink },
  { header: 'reaction_count', get: (c) => c.reactionCount },
  { header: 'reply_count', get: (c) => c.replyCount },
  { header: 'is_reply', get: (c) => c.isReply },
  { header: 'is_author_comment', get: (c) => c.isAuthorComment },
  { header: 'is_pinned', get: (c) => c.isPinned },
  { header: 'extracted_at', get: (c) => c.extractedAt },
];

/**
 * Escape a single CSV field per RFC 4180.
 *
 * @param value - Raw cell value.
 */
function escapeField(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serialize comments into a CSV string with a header row.
 *
 * A UTF-8 BOM is prepended so spreadsheet apps (notably Excel) detect the
 * encoding correctly and render non-ASCII characters properly.
 *
 * @param comments - Comments to serialize.
 */
export function toCsv(comments: FacebookComment[]): string {
  const header = COLUMNS.map((col) => escapeField(col.header)).join(',');
  const rows = comments.map((comment) =>
    COLUMNS.map((col) => escapeField(col.get(comment))).join(','),
  );
  const bom = '﻿';
  return bom + [header, ...rows].join('\r\n');
}
