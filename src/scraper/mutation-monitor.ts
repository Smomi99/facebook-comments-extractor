/**
 * MutationObserver wrapper for incremental comment discovery.
 *
 * Facebook loads comments dynamically (lazy scroll, "View more comments",
 * expanded replies). Rather than re-scanning the whole DOM on a timer, this
 * monitor watches for **newly inserted nodes** and hands only those subtrees to
 * a callback, debounced to coalesce bursts.
 *
 * A {@link WeakSet} of already-seen nodes prevents reprocessing, keeping memory
 * and CPU bounded even on very large threads.
 */

/** Callback invoked with a batch of newly inserted element nodes. */
export type AddedNodesHandler = (nodes: HTMLElement[]) => void;

export class MutationMonitor {
  private observer: MutationObserver | null = null;
  private readonly pending = new Set<HTMLElement>();
  private readonly seen = new WeakSet<Node>();
  private flushTimer: number | undefined;

  /**
   * @param root - Subtree to observe (typically `document.body`).
   * @param onAdded - Receives debounced batches of newly inserted elements.
   * @param debounceMs - Coalescing window for mutation bursts.
   */
  constructor(
    private readonly root: Node,
    private readonly onAdded: AddedNodesHandler,
    private readonly debounceMs = 350,
  ) {}

  /** Begin observing for inserted nodes. */
  start(): void {
    if (this.observer) return;
    this.observer = new MutationObserver((mutations) => this.onMutations(mutations));
    this.observer.observe(this.root, { childList: true, subtree: true });
  }

  /** Stop observing and clear pending state. */
  stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.flushTimer != null) {
      window.clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }
    this.pending.clear();
  }

  /** Queue newly added, not-yet-seen element nodes. */
  private onMutations(mutations: MutationRecord[]): void {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE && !this.seen.has(node)) {
          this.seen.add(node);
          this.pending.add(node as HTMLElement);
        }
      });
    }
    this.scheduleFlush();
  }

  /** Debounce: flush the pending batch after the quiet window. */
  private scheduleFlush(): void {
    if (this.flushTimer != null) return;
    this.flushTimer = window.setTimeout(() => {
      this.flushTimer = undefined;
      if (this.pending.size === 0) return;
      const batch = [...this.pending];
      this.pending.clear();
      this.onAdded(batch);
    }, this.debounceMs);
  }
}
