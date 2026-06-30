/**
 * Content script entry point.
 *
 * Runs in the context of facebook.com pages. It owns the extraction engine
 * (the source of truth for collected comments) and exposes a small message API
 * to the popup. Progress is broadcast so an open popup can update live; a state
 * snapshot is also mirrored to storage so the popup can recover after being
 * closed and reopened.
 *
 * Privacy: nothing runs until the popup sends START. No data leaves the
 * browser. No credentials, cookies, or tokens are read.
 */

import {
  MessageType,
  type ContentResponse,
  type ExtractionState,
  type PopupToContentMessage,
} from '@/types';
import { ExtractionEngine } from '@/scraper/extraction-engine';
import { broadcastProgress } from '@/utils/messaging';
import { saveState } from '@/storage/storage';
import { logger } from '@/utils/logger';
import {
  getCurrentPostUrl,
  isSupportedFacebookPage,
} from '@/scraper/facebook-scraper';

// Guard against double injection (e.g. SPA navigations re-running the script).
const GLOBAL_FLAG = '__FBCE_CONTENT_LOADED__';
if (!(window as unknown as Record<string, boolean>)[GLOBAL_FLAG]) {
  (window as unknown as Record<string, boolean>)[GLOBAL_FLAG] = true;
  initialize();
}

/** Wire up the engine and the message listener. */
function initialize(): void {
  logger.info('Content script initialized on', window.location.href);

  let lastSavedAt = 0;
  const engine = new ExtractionEngine((state: ExtractionState) => {
    // Live update to any open popup.
    broadcastProgress({ type: MessageType.PROGRESS, state });
    // Throttled snapshot to storage for resilience (max ~2/sec).
    const now = Date.now();
    if (now - lastSavedAt > 500) {
      lastSavedAt = now;
      void saveState(state);
    }
  });

  chrome.runtime.onMessage.addListener(
    (
      message: PopupToContentMessage,
      _sender,
      sendResponse: (response: ContentResponse) => void,
    ): boolean => {
      handleMessage(engine, message)
        .then(sendResponse)
        .catch((error: Error) => sendResponse({ ok: false, error: error.message }));
      // Returning true keeps the message channel open for the async response.
      return true;
    },
  );
}

/**
 * Route a popup message to the appropriate engine action.
 *
 * @param engine - The extraction engine instance.
 * @param message - The incoming message.
 */
async function handleMessage(
  engine: ExtractionEngine,
  message: PopupToContentMessage,
): Promise<ContentResponse> {
  switch (message.type) {
    case MessageType.PING:
    case MessageType.GET_STATUS:
      return { ok: true, state: buildState(engine) };

    case MessageType.START:
      // Fire-and-forget: the run reports progress via broadcasts.
      void engine.start(message.settings);
      return { ok: true, state: engine.getState() };

    case MessageType.STOP:
      engine.stop();
      return { ok: true, state: engine.getState() };

    case MessageType.GET_COMMENTS:
      return { ok: true, comments: engine.getComments() };

    case MessageType.CLEAR:
      engine.clear();
      return { ok: true, state: engine.getState() };

    default:
      return { ok: false, error: 'Unknown message type.' };
  }
}

/**
 * Build a fresh state snapshot, ensuring `supported`/`postUrl` reflect the
 * live page even before a run has started.
 *
 * @param engine - The extraction engine instance.
 */
function buildState(engine: ExtractionEngine): ExtractionState {
  const state = engine.getState();
  return {
    ...state,
    supported: isSupportedFacebookPage(),
    postUrl: isSupportedFacebookPage() ? getCurrentPostUrl() : null,
  };
}
