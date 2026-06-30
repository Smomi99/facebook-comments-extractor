/**
 * JSON exporter.
 *
 * Produces a pretty-printed JSON array of comment objects.
 */

import type { FacebookComment } from '@/types';

/**
 * Serialize comments into a pretty-printed JSON string.
 *
 * @param comments - Comments to serialize.
 */
export function toJson(comments: FacebookComment[]): string {
  return JSON.stringify(comments, null, 2);
}
