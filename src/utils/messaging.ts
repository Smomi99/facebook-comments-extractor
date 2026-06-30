/**
 * Typed wrappers around the Chrome messaging APIs.
 *
 * The popup talks to the content script in the active tab; the content script
 * broadcasts progress back to any open popup. Centralizing this keeps call
 * sites type-safe and free of boilerplate error handling.
 */

import type {
  ContentResponse,
  PopupToContentMessage,
  ProgressMessage,
} from '@/types';

/**
 * Resolve the currently active tab in the focused window.
 */
export async function getActiveTab(): Promise<chrome.tabs.Tab | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

/**
 * Send a message to the content script running in a given tab.
 *
 * Rejections (e.g. no content script injected) are converted into a structured
 * error response so callers never have to wrap this in try/catch.
 *
 * @param tabId - Target tab id.
 * @param message - The typed message to deliver.
 */
export function sendToContent(
  tabId: number,
  message: PopupToContentMessage,
): Promise<ContentResponse> {
  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tabId, message, (response: ContentResponse) => {
        const err = chrome.runtime.lastError;
        if (err) {
          resolve({ ok: false, error: err.message ?? 'No response from page.' });
          return;
        }
        resolve(response ?? { ok: false, error: 'Empty response from page.' });
      });
    } catch (error) {
      resolve({ ok: false, error: (error as Error).message });
    }
  });
}

/**
 * Broadcast a progress update from the content script. Errors are swallowed:
 * if no popup is listening, that is an expected, harmless condition.
 *
 * @param message - The progress payload.
 */
export function broadcastProgress(message: ProgressMessage): void {
  try {
    chrome.runtime.sendMessage(message).catch(() => {
      /* No receiver (popup closed) — ignore. */
    });
  } catch {
    /* Extension context may be invalidated during navigation — ignore. */
  }
}

/**
 * Subscribe to progress broadcasts in the popup.
 *
 * @param handler - Invoked with each progress message.
 * @returns A function that removes the listener.
 */
export function onProgress(
  handler: (message: ProgressMessage) => void,
): () => void {
  const listener = (message: unknown): void => {
    if (
      message &&
      typeof message === 'object' &&
      (message as ProgressMessage).type === 'FBCE_PROGRESS'
    ) {
      handler(message as ProgressMessage);
    }
  };
  chrome.runtime.onMessage.addListener(listener);
  return () => chrome.runtime.onMessage.removeListener(listener);
}
