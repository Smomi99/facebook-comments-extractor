/**
 * Popup controller.
 *
 * Renders extraction status, drives the content script via typed messages, and
 * handles local exports. The content script is the source of truth for
 * collected comments; the popup mirrors its state and reacts to progress
 * broadcasts so the UI stays live even across reopen.
 */

import './popup.css';
import {
  MessageType,
  type ExportFormat,
  type ExtractionSettings,
  type ExtractionState,
} from '@/types';
import {
  getActiveTab,
  onProgress,
  sendToContent,
} from '@/utils/messaging';
import { getSettings, saveSettings } from '@/storage/storage';
import { downloadComments } from '@/exporter/download';

/** Strongly-typed handles to every interactive element in the popup. */
interface Elements {
  pageBadge: HTMLSpanElement;
  statusText: HTMLSpanElement;
  postUrl: HTMLAnchorElement;
  collectedCount: HTMLSpanElement;
  maxComments: HTMLInputElement;
  includeReplies: HTMLInputElement;
  autoScroll: HTMLInputElement;
  progressBar: HTMLDivElement;
  spinner: HTMLSpanElement;
  progressMessage: HTMLSpanElement;
  btnStart: HTMLButtonElement;
  btnStop: HTMLButtonElement;
  btnExportCsv: HTMLButtonElement;
  btnExportJson: HTMLButtonElement;
  btnClear: HTMLButtonElement;
  toast: HTMLDivElement;
}

/** The active tab id; resolved on init. */
let activeTabId: number | null = null;

/** Resolve a required element by id or throw (fail-fast during development). */
function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

/** Bootstrap once the DOM is ready. */
document.addEventListener('DOMContentLoaded', () => {
  const elements: Elements = {
    pageBadge: el('page-badge'),
    statusText: el('status-text'),
    postUrl: el('post-url'),
    collectedCount: el('collected-count'),
    maxComments: el('max-comments'),
    includeReplies: el('include-replies'),
    autoScroll: el('auto-scroll'),
    progressBar: el('progress-bar'),
    spinner: el('spinner'),
    progressMessage: el('progress-message'),
    btnStart: el('btn-start'),
    btnStop: el('btn-stop'),
    btnExportCsv: el('btn-export-csv'),
    btnExportJson: el('btn-export-json'),
    btnClear: el('btn-clear'),
    toast: el('toast'),
  };

  void init(elements);
});

/** Initialize settings, wire events, and query current page status. */
async function init(elements: Elements): Promise<void> {
  // Restore settings into the form.
  const settings = await getSettings();
  elements.maxComments.value = String(settings.maxComments);
  elements.includeReplies.checked = settings.includeReplies;
  elements.autoScroll.checked = settings.autoScroll;

  // Persist settings whenever they change.
  const persist = (): void => void saveSettings(readSettings(elements));
  elements.maxComments.addEventListener('change', persist);
  elements.includeReplies.addEventListener('change', persist);
  elements.autoScroll.addEventListener('change', persist);

  // Wire actions.
  elements.btnStart.addEventListener('click', () => void onStart(elements));
  elements.btnStop.addEventListener('click', () => void onStop(elements));
  elements.btnClear.addEventListener('click', () => void onClear(elements));
  elements.btnExportCsv.addEventListener('click', () => void onExport(elements, 'csv'));
  elements.btnExportJson.addEventListener('click', () => void onExport(elements, 'json'));

  // Live progress updates from the content script.
  onProgress(({ state }) => render(elements, state));

  // Resolve the active tab and fetch initial status.
  const tab = await getActiveTab();
  activeTabId = tab?.id ?? null;

  if (!tab || !isFacebookUrl(tab.url)) {
    renderUnsupported(elements, 'Open a Facebook post to begin.');
    return;
  }

  await refreshStatus(elements);
}

/** Read the current form values into a settings object. */
function readSettings(elements: Elements): ExtractionSettings {
  const max = parseInt(elements.maxComments.value, 10);
  return {
    maxComments: Number.isFinite(max) && max > 0 ? max : 200,
    includeReplies: elements.includeReplies.checked,
    autoScroll: elements.autoScroll.checked,
  };
}

/** Ask the content script for its current state and render it. */
async function refreshStatus(elements: Elements): Promise<void> {
  if (activeTabId == null) return;
  const response = await sendToContent(activeTabId, { type: MessageType.GET_STATUS });

  if (!response.ok) {
    renderUnsupported(
      elements,
      'Could not connect to the page. Reload the Facebook tab and reopen.',
    );
    return;
  }

  if ('state' in response && response.state) {
    render(elements, response.state);
  }
}

/** Handle the Start button. */
async function onStart(elements: Elements): Promise<void> {
  if (activeTabId == null) return;
  const settings = readSettings(elements);
  await saveSettings(settings);

  const response = await sendToContent(activeTabId, {
    type: MessageType.START,
    settings,
  });

  if (!response.ok) {
    showToast(elements, response.error, 'error');
    return;
  }
  showToast(elements, 'Extraction started.', 'info');
  if ('state' in response && response.state) render(elements, response.state);
}

/** Handle the Stop button. */
async function onStop(elements: Elements): Promise<void> {
  if (activeTabId == null) return;
  const response = await sendToContent(activeTabId, { type: MessageType.STOP });
  if (!response.ok) {
    showToast(elements, response.error, 'error');
    return;
  }
  showToast(elements, 'Stopping…', 'info');
}

/** Handle the Clear button. */
async function onClear(elements: Elements): Promise<void> {
  if (activeTabId == null) return;
  const response = await sendToContent(activeTabId, { type: MessageType.CLEAR });
  if (!response.ok) {
    showToast(elements, response.error, 'error');
    return;
  }
  showToast(elements, 'Results cleared.', 'info');
  await refreshStatus(elements);
}

/** Handle CSV/JSON export buttons. */
async function onExport(elements: Elements, format: ExportFormat): Promise<void> {
  if (activeTabId == null) return;
  const response = await sendToContent(activeTabId, { type: MessageType.GET_COMMENTS });

  if (!response.ok) {
    showToast(elements, response.error, 'error');
    return;
  }
  if (!('comments' in response) || response.comments.length === 0) {
    showToast(elements, 'Nothing to export yet.', 'error');
    return;
  }

  const filename = downloadComments(response.comments, format);
  showToast(elements, `Export ready: ${filename}`, 'success');
}

/** Render a full state snapshot into the UI. */
function render(elements: Elements, state: ExtractionState): void {
  // Page support badge.
  if (state.supported) {
    elements.pageBadge.textContent = 'Supported';
    elements.pageBadge.className = 'badge badge--ok';
  } else {
    elements.pageBadge.textContent = 'Unsupported';
    elements.pageBadge.className = 'badge badge--error';
  }

  // Post URL.
  if (state.postUrl) {
    elements.postUrl.textContent = shorten(state.postUrl);
    elements.postUrl.href = state.postUrl;
  } else {
    elements.postUrl.textContent = '—';
    elements.postUrl.removeAttribute('href');
  }

  // Counters and messages.
  elements.collectedCount.textContent = String(state.collected);
  elements.statusText.textContent = humanizeStatus(state.status);
  elements.progressMessage.textContent = state.message;

  // Progress bar.
  const pct =
    state.target > 0 ? Math.min(100, Math.round((state.collected / state.target) * 100)) : 0;
  elements.progressBar.style.width = `${pct}%`;

  // Running affordances.
  const isRunning = state.status === 'running' || state.status === 'stopping';
  elements.spinner.classList.toggle('spinner--hidden', !isRunning);
  elements.btnStart.disabled = isRunning || !state.supported;
  elements.btnStop.disabled = !isRunning;

  const hasResults = state.collected > 0;
  elements.btnExportCsv.disabled = !hasResults;
  elements.btnExportJson.disabled = !hasResults;
  elements.btnClear.disabled = !hasResults || isRunning;
}

/** Render an unsupported/disconnected state. */
function renderUnsupported(elements: Elements, message: string): void {
  elements.pageBadge.textContent = 'Unsupported';
  elements.pageBadge.className = 'badge badge--error';
  elements.statusText.textContent = 'Unsupported page';
  elements.progressMessage.textContent = message;
  elements.postUrl.textContent = '—';
  elements.postUrl.removeAttribute('href');
  elements.btnStart.disabled = true;
  elements.btnStop.disabled = true;
  elements.btnExportCsv.disabled = true;
  elements.btnExportJson.disabled = true;
  elements.btnClear.disabled = true;
}

/** Show a transient toast notification. */
let toastTimer: number | undefined;
function showToast(
  elements: Elements,
  message: string,
  kind: 'info' | 'success' | 'error',
): void {
  elements.toast.textContent = message;
  elements.toast.className = `toast toast--${kind}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    elements.toast.className = 'toast toast--hidden';
  }, 4000);
}

/** Map a status enum to a friendly label. */
function humanizeStatus(status: ExtractionState['status']): string {
  const map: Record<ExtractionState['status'], string> = {
    idle: 'Ready',
    running: 'Extracting…',
    stopping: 'Stopping…',
    stopped: 'Stopped',
    completed: 'Completed',
    error: 'Error',
  };
  return map[status] ?? status;
}

/** Truncate a URL for compact display. */
function shorten(url: string, max = 40): string {
  return url.length > max ? `${url.slice(0, max - 1)}…` : url;
}

/** Whether a URL is a facebook.com page. */
function isFacebookUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return /(^|\.)facebook\.com$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}
