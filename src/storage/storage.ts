/**
 * Thin, typed wrapper over `chrome.storage.local`.
 *
 * Only user settings and a small status snapshot are persisted. Extracted
 * comments live in the content script's memory (the source of truth) and are
 * pulled on demand for export, which keeps storage writes light.
 */

import type { ExtractionSettings, ExtractionState } from '@/types';

const SETTINGS_KEY = 'fbce_settings';
const STATE_KEY = 'fbce_state';

/** Sensible defaults applied on first run. */
export const DEFAULT_SETTINGS: ExtractionSettings = {
  maxComments: 200,
  includeReplies: true,
  autoScroll: true,
};

/**
 * Read persisted extraction settings, falling back to defaults.
 */
export async function getSettings(): Promise<ExtractionSettings> {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(result[SETTINGS_KEY] ?? {}) };
}

/**
 * Persist extraction settings.
 *
 * @param settings - Settings to save.
 */
export async function saveSettings(settings: ExtractionSettings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

/**
 * Read the last known extraction state snapshot, if any.
 */
export async function getState(): Promise<ExtractionState | null> {
  const result = await chrome.storage.local.get(STATE_KEY);
  return (result[STATE_KEY] as ExtractionState) ?? null;
}

/**
 * Persist an extraction state snapshot for cross-popup resilience.
 *
 * @param state - State snapshot to save.
 */
export async function saveState(state: ExtractionState): Promise<void> {
  await chrome.storage.local.set({ [STATE_KEY]: state });
}

/** Storage key constant exported for `chrome.storage.onChanged` consumers. */
export const STORAGE_KEYS = {
  settings: SETTINGS_KEY,
  state: STATE_KEY,
} as const;
