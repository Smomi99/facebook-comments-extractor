/**
 * Browser download helper.
 *
 * Triggers a client-side file download from an in-memory string. All export
 * data is produced and saved locally — nothing is uploaded anywhere.
 */

import type { ExportFormat, FacebookComment } from '@/types';
import { toCsv } from './csv-exporter';
import { toJson } from './json-exporter';

/** MIME types per supported format. */
const MIME: Record<ExportFormat, string> = {
  csv: 'text/csv;charset=utf-8',
  json: 'application/json;charset=utf-8',
};

/**
 * Build a timestamped, safe filename for an export.
 *
 * @param format - The export format/extension.
 */
export function buildFilename(format: ExportFormat): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `facebook-comments-${stamp}.${format}`;
}

/**
 * Serialize and download comments in the requested format.
 *
 * @param comments - Comments to export.
 * @param format - Target format ("csv" or "json").
 * @returns The generated filename.
 */
export function downloadComments(
  comments: FacebookComment[],
  format: ExportFormat,
): string {
  const content = format === 'csv' ? toCsv(comments) : toJson(comments);
  const blob = new Blob([content], { type: MIME[format] });
  const url = URL.createObjectURL(blob);
  const filename = buildFilename(format);

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  // Release the object URL after the click has been processed.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
