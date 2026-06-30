/**
 * Extraction engine.
 *
 * Orchestrates the full lifecycle within the page using the heuristic detection
 * pipeline:
 *   1. Wait for comments to hydrate, then run an initial full detection pass.
 *   2. Start a {@link MutationMonitor} so newly inserted comments are detected
 *      incrementally (no whole-DOM polling).
 *   3. Each cycle: parse any newly-pooled, unparsed nodes; gently expand
 *      on-page controls and scroll to surface more — stopping at the user's
 *      limit, on Stop, or when no further comments appear.
 *
 * The engine interacts only with controls the user can already see and use; it
 * does not bypass authentication, access controls, or anti-automation measures.
 *
 * Performance: comments are discovered via detection + MutationObserver and
 * cached in a node pool; each node is parsed at most once (tracked in a
 * WeakSet), and dedup is by stable comment id. No repeated full-page scans.
 */

import type {
  ExtractionSettings,
  ExtractionState,
  ExtractionStatus,
  FacebookComment,
} from '@/types';
import { logger } from '@/utils/logger';
import { randomDelay, sleep, waitFor } from '@/utils/delay';
import { findControlsByText, findScrollableContainer, isVisible, scrollDown } from '@/utils/dom';
import { MORE_COMMENTS_PATTERNS, VIEW_REPLIES_PATTERNS } from './selectors';
import { detectComments, detectInNodes } from './comment-detector';
import { parseComment } from './comment-parser';
import { MutationMonitor } from './mutation-monitor';
import {
  getCurrentPostUrl,
  isSupportedFacebookPage,
  quickHasComments,
} from './facebook-scraper';
import { closestAncestorIn } from './dom-utils';
import { dlog, setDebug } from './debug';

/** Tunable pacing/limits for the extraction loop. */
const CONFIG = {
  /** Min/max delay between interaction cycles (ms). */
  cycleDelay: [700, 1300] as const,
  /** Consecutive idle cycles (no new comments) before stopping. */
  maxIdleCycles: 6,
  /** How long to wait for comments to first appear (ms). */
  initialWaitMs: 10000,
  /** Max number of expand controls to click per cycle. */
  maxClicksPerCycle: 4,
} as const;

/** Callback invoked whenever the engine's state snapshot changes. */
export type ProgressCallback = (state: ExtractionState) => void;

/**
 * Stateful, restartable engine that collects comments from the current page.
 */
export class ExtractionEngine {
  /** Collected, deduplicated comments keyed by stable id. */
  private comments = new Map<string, FacebookComment>();
  /** Detected comment container nodes awaiting/processed for parsing. */
  private pool = new Set<HTMLElement>();
  /** Nodes already parsed (so we never reparse). */
  private parsed = new WeakSet<HTMLElement>();
  /** Active mutation monitor for incremental discovery. */
  private monitor: MutationMonitor | null = null;
  /** Confidence threshold chosen by the initial detection pass. */
  private threshold = 6;
  /** Cached scroll container when the post is open in a dialog/modal. */
  private scrollContainer: HTMLElement | null = null;

  private status: ExtractionStatus = 'idle';
  private settings: ExtractionSettings = {
    maxComments: 200,
    includeReplies: true,
    autoScroll: true,
  };

  private message = 'Idle.';
  private stopRequested = false;
  private running = false;

  constructor(private readonly onProgress: ProgressCallback) {}

  /** The current immutable state snapshot. */
  getState(): ExtractionState {
    const supported = isSupportedFacebookPage();
    return {
      status: this.status,
      collected: this.comments.size,
      target: this.settings.maxComments,
      postUrl: supported ? getCurrentPostUrl() : null,
      supported,
      message: this.message,
      updatedAt: new Date().toISOString(),
    };
  }

  /** All collected comments, in insertion order. */
  getComments(): FacebookComment[] {
    return Array.from(this.comments.values());
  }

  /** Clear all collected comments/detection caches and reset to idle. */
  clear(): void {
    this.comments.clear();
    this.pool.clear();
    this.parsed = new WeakSet<HTMLElement>();
    this.status = 'idle';
    this.message = 'Results cleared.';
    this.emit();
  }

  /** Request a graceful stop of an in-progress run. */
  stop(): void {
    if (this.running) {
      this.stopRequested = true;
      this.status = 'stopping';
      this.message = 'Stopping…';
      this.monitor?.stop();
      this.emit();
    }
  }

  /**
   * Begin (or restart) extraction with the supplied settings.
   *
   * @param settings - User-configured extraction options.
   */
  async start(settings: ExtractionSettings): Promise<void> {
    if (this.running) {
      logger.warn('Extraction already running; ignoring start.');
      return;
    }

    this.settings = settings;
    this.stopRequested = false;
    this.running = true;
    this.status = 'running';
    setDebug(settings.debug === true);

    try {
      if (!isSupportedFacebookPage()) {
        this.fail('This page is not a supported Facebook post.');
        return;
      }

      this.message = 'Waiting for comments to load…';
      this.emit();

      const hasComments = await waitFor(() => quickHasComments(), {
        timeoutMs: CONFIG.initialWaitMs,
        intervalMs: 400,
      });

      if (!hasComments) {
        this.fail(
          'No comments are visible. Open the post, scroll to the comments, then try again.',
        );
        return;
      }

      this.runInitialDetection();
      this.startMonitor();
      await this.runLoop();

      if ((this.status as ExtractionStatus) !== 'error') {
        this.status = this.stopRequested ? 'stopped' : 'completed';
        this.message = this.stopRequested
          ? `Stopped. Collected ${this.comments.size} comments.`
          : `Done. Collected ${this.comments.size} comments.`;
        this.emit();
      }
    } catch (error) {
      logger.error('Extraction failed:', error);
      this.fail(`Unexpected error: ${(error as Error).message}`);
    } finally {
      this.monitor?.stop();
      this.monitor = null;
      this.running = false;
    }
  }

  /** Run one full detection pass to seed the node pool. */
  private runInitialDetection(): void {
    const result = detectComments(document.body);
    this.threshold = result.threshold;
    result.comments.forEach((node) => this.pool.add(node));
    logger.info(
      `Initial detection: ${result.comments.length} candidate(s) via "${result.primaryStrategy}" (threshold ${result.threshold}).`,
    );
  }

  /** Start the MutationObserver to discover comments inserted later. */
  private startMonitor(): void {
    this.monitor = new MutationMonitor(document.body, (added) => {
      const found = detectInNodes(added, this.threshold);
      let gained = 0;
      for (const node of found) {
        if (!this.pool.has(node)) {
          this.pool.add(node);
          gained += 1;
        }
      }
      if (gained > 0) dlog(`MutationObserver surfaced ${gained} new comment node(s).`);
    });
    this.monitor.start();
  }

  /** The main collect → expand → scroll cycle. */
  private async runLoop(): Promise<void> {
    let idleCycles = 0;

    // Parse whatever the initial detection found before interacting.
    this.harvest();
    this.emit();

    while (!this.stopRequested && this.comments.size < this.settings.maxComments) {
      const before = this.comments.size;

      if (this.settings.autoScroll) {
        const clicked = this.expandControls();
        this.updateScrollTarget();
        scrollDown(this.scrollContainer);
        if (clicked > 0) await sleep(900); // let requested content render
      } else {
        await sleep(400);
      }

      await randomDelay(CONFIG.cycleDelay[0], CONFIG.cycleDelay[1]);

      // Parse anything the observer pooled while we waited.
      this.harvest();

      const gained = this.comments.size - before;
      idleCycles = gained > 0 ? 0 : idleCycles + 1;

      this.message =
        `Collected ${this.comments.size} comments` +
        (this.settings.autoScroll ? ' (loading more…)' : '');
      this.emit();

      if (!this.settings.autoScroll) break; // single pass when auto-scroll is off
      if (idleCycles >= CONFIG.maxIdleCycles) {
        this.message = `No more comments could be loaded. Collected ${this.comments.size}.`;
        break;
      }
    }
  }

  /**
   * Parse every newly-pooled, unparsed, still-connected node into a comment.
   * Reply status is derived structurally (a pooled node nested under another
   * pooled node is a reply).
   */
  private harvest(): void {
    for (const node of this.pool) {
      if (this.comments.size >= this.settings.maxComments) break;
      if (this.parsed.has(node)) continue;
      this.parsed.add(node);

      if (!node.isConnected) continue; // removed from DOM since detection

      const isReply = closestAncestorIn(node, this.pool) != null;
      if (isReply && !this.settings.includeReplies) continue;

      const comment = parseComment(node, { isReply });
      if (!comment) continue;

      if (!this.comments.has(comment.id)) {
        this.comments.set(comment.id, comment);
      }
    }
  }

  /**
   * Click visible "View more comments" and, when enabled, "View replies"
   * controls. Returns the number of controls clicked this cycle.
   *
   * Only real buttons that are not inside links are clicked (see
   * {@link findControlsByText}), so expansion never navigates to another post.
   */
  private expandControls(): number {
    const patterns = [...MORE_COMMENTS_PATTERNS];
    if (this.settings.includeReplies) patterns.push(...VIEW_REPLIES_PATTERNS);

    const controls = findControlsByText(document.body, patterns)
      .filter(isVisible)
      .slice(0, CONFIG.maxClicksPerCycle);

    let clicked = 0;
    for (const control of controls) {
      try {
        control.scrollIntoView({ block: 'center' });
        control.click();
        clicked += 1;
      } catch (error) {
        dlog('Failed to click control:', error);
      }
    }
    return clicked;
  }

  /**
   * When the post is open in a dialog/modal, cache its inner scrollable pane so
   * we scroll the comments — not the feed behind it (which would change which
   * post is "current"). On standalone permalink pages this stays null and we
   * scroll the window normally.
   */
  private updateScrollTarget(): void {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (!dialog) {
      this.scrollContainer = null;
      return;
    }
    if (
      this.scrollContainer &&
      this.scrollContainer.isConnected &&
      dialog.contains(this.scrollContainer)
    ) {
      return; // still valid
    }
    this.scrollContainer = findScrollableContainer(dialog) ?? dialog;
  }

  /** Transition into the error state with a message. */
  private fail(message: string): void {
    this.status = 'error';
    this.message = message;
    this.emit();
  }

  /** Emit a state snapshot to the registered progress callback. */
  private emit(): void {
    this.onProgress(this.getState());
  }
}
