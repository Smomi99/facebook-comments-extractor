/**
 * Heuristic, multi-strategy comment detector.
 *
 * Detection pipeline
 * ------------------
 * 1. **Generate candidates** with five independent strategies (A–E). Each
 *    returns nodes it believes could be comment containers:
 *      - A: semantic article/listitem roles
 *      - B: nodes containing profile link + timestamp + text
 *      - C: containers found by climbing up from visible timestamps
 *      - D: containers found by climbing up from reply controls
 *      - E: containers found by climbing up from reaction counts
 * 2. **Merge & deduplicate** all candidates into one set.
 * 3. **Score** every unique candidate once (see `candidate-scoring.ts`).
 * 4. **Accept** candidates above a confidence threshold. If none pass, the
 *    threshold is **automatically relaxed** (6 → 5 → 4) — never stopping after a
 *    single failed approach.
 *
 * Because all strategies are unioned, this is strictly more robust than a fixed
 * selector: if Facebook breaks the markup one strategy relied on, the others
 * still surface the same comments.
 */

import { findControlsByText } from '@/utils/dom';
import {
  dgroup,
  dgroupEnd,
  dlog,
  dtable,
  isDebug,
} from './debug';
import { scoreCandidate, type ScoreResult } from './candidate-scoring';
import {
  detectProfileLink,
  detectTimestamp,
  findVisibleNodes,
  isInNegativeRegion,
  isProfileHref,
  isTimeText,
} from './dom-utils';
import {
  ARTICLE_HINT_SELECTOR,
  REPLY_BUTTON_PATTERN,
  VIEW_REPLIES_PATTERNS,
} from './selectors';
import { getText } from '@/utils/dom';

/** Confidence thresholds tried in order (adaptive fallback). */
const THRESHOLDS = [6, 5, 4];

/** Maximum ancestors to climb when resolving a seed to its container. */
const MAX_CLIMB_DEPTH = 14;

/** Cap on seeds processed per strategy to bound cost on huge threads. */
const MAX_SEEDS = 600;

/** Per-strategy debug counters. */
export interface StrategyStat {
  found: number;
  accepted: number;
}

/** Result of a full detection pass. */
export interface DetectionResult {
  /** Accepted comment containers, in document order. */
  comments: HTMLElement[];
  /** Name of the strategy that contributed the most accepted nodes. */
  primaryStrategy: string;
  /** The confidence threshold that was ultimately used. */
  threshold: number;
  /** Per-strategy candidate/accepted counts. */
  perStrategy: Record<string, StrategyStat>;
}

/* -------------------------------------------------------------------------- */
/* Seed → container climbing                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Climb up from a seed element to the smallest ancestor that looks like a
 * single comment (has both a profile link and a timestamp among its own
 * content). Returns null if no such ancestor is found or it lies in page chrome.
 *
 * @param seed - A descendant element (timestamp, reply control, etc.).
 */
function climbToCommentContainer(seed: Element): HTMLElement | null {
  let cur: HTMLElement | null = seed.parentElement;
  let depth = 0;
  while (cur && depth < MAX_CLIMB_DEPTH) {
    if (isInNegativeRegion(cur)) return null;
    // The smallest ancestor owning BOTH a profile link and a timestamp is the
    // comment container (author name and time live in sibling subtrees).
    if (detectProfileLink(cur) && detectTimestamp(cur)) return cur;
    cur = cur.parentElement;
    depth += 1;
  }
  return null;
}

/** Add each climbed container for the given seeds into `out`. */
function climbSeeds(seeds: Element[], out: Set<HTMLElement>): void {
  for (const seed of seeds.slice(0, MAX_SEEDS)) {
    const container = climbToCommentContainer(seed);
    if (container) out.add(container);
  }
}

/* -------------------------------------------------------------------------- */
/* Strategies                                                                 */
/* -------------------------------------------------------------------------- */

/** Strategy A — semantic article/listitem roles. */
function strategyArticles(root: ParentNode): HTMLElement[] {
  const out = new Set<HTMLElement>();
  findVisibleNodes<HTMLElement>(root, ARTICLE_HINT_SELECTOR).forEach((n) => out.add(n));
  // The root itself may be a single inserted comment (incremental mode).
  if (root instanceof HTMLElement && root.matches(ARTICLE_HINT_SELECTOR)) out.add(root);
  return [...out];
}

/** Strategy B — nodes containing profile link + timestamp + text. */
function strategyProfileTimeText(root: ParentNode): HTMLElement[] {
  const out = new Set<HTMLElement>();
  const profileLinks = findVisibleNodes<HTMLAnchorElement>(root, 'a[href]').filter((a) =>
    isProfileHref(a.getAttribute('href')),
  );
  climbSeeds(profileLinks, out);
  return [...out];
}

/** Strategy C — climb up from visible timestamps. */
function strategyAroundTimestamps(root: ParentNode): HTMLElement[] {
  const out = new Set<HTMLElement>();
  const seeds = findVisibleNodes(root, 'a[role="link"], a, abbr, time').filter((el) =>
    isTimeText(getText(el)),
  );
  climbSeeds(seeds, out);
  return [...out];
}

/** Strategy D — climb up from reply controls. */
function strategyAroundReplies(root: ParentNode): HTMLElement[] {
  const out = new Set<HTMLElement>();
  const seeds = findControlsByText(root, [REPLY_BUTTON_PATTERN, ...VIEW_REPLIES_PATTERNS]);
  climbSeeds(seeds, out);
  return [...out];
}

/** Strategy E — climb up from reaction counts. */
function strategyAroundReactions(root: ParentNode): HTMLElement[] {
  const out = new Set<HTMLElement>();
  const seeds = findVisibleNodes(root, '[aria-label]').filter((el) =>
    /reaction|likes?\b/i.test(el.getAttribute('aria-label') ?? ''),
  );
  climbSeeds(seeds, out);
  return [...out];
}

/** The ordered strategy registry. Add a new entry to support a new layout. */
const STRATEGIES: ReadonlyArray<{ name: string; run: (root: ParentNode) => HTMLElement[] }> = [
  { name: 'A: article roles', run: strategyArticles },
  { name: 'B: profile+time+text', run: strategyProfileTimeText },
  { name: 'C: around timestamps', run: strategyAroundTimestamps },
  { name: 'D: around reply controls', run: strategyAroundReplies },
  { name: 'E: around reactions', run: strategyAroundReactions },
];

/* -------------------------------------------------------------------------- */
/* Core detection                                                             */
/* -------------------------------------------------------------------------- */

/** Run all strategies against `root`, returning candidates grouped by strategy. */
function gatherCandidates(root: ParentNode): Map<string, HTMLElement[]> {
  const grouped = new Map<string, HTMLElement[]>();
  for (const strategy of STRATEGIES) {
    try {
      grouped.set(strategy.name, strategy.run(root));
    } catch (error) {
      dlog(`Strategy "${strategy.name}" threw:`, error);
      grouped.set(strategy.name, []);
    }
  }
  return grouped;
}

/** Sort accepted nodes into document order for stable output. */
function sortByDocumentOrder(nodes: HTMLElement[]): HTMLElement[] {
  return nodes.sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
}

/**
 * Detect comment containers anywhere under `root` (a full detection pass).
 *
 * @param root - Root to scan (typically `document.body`).
 */
export function detectComments(root: ParentNode = document.body): DetectionResult {
  const grouped = gatherCandidates(root);

  // Merge + deduplicate, then score each unique candidate exactly once.
  const unique = new Set<HTMLElement>();
  grouped.forEach((list) => list.forEach((n) => unique.add(n)));

  const scores = new Map<HTMLElement, ScoreResult>();
  unique.forEach((n) => scores.set(n, scoreCandidate(n)));

  // Adaptive threshold: relax until at least one candidate is accepted.
  let threshold = THRESHOLDS[THRESHOLDS.length - 1];
  let acceptedSet = new Set<HTMLElement>();
  for (const th of THRESHOLDS) {
    acceptedSet = new Set(
      [...unique].filter((n) => {
        const s = scores.get(n)!;
        return !s.hardReject && s.score >= th;
      }),
    );
    threshold = th;
    if (acceptedSet.size > 0) break;
  }

  // Per-strategy stats + primary strategy (most accepted).
  const perStrategy: Record<string, StrategyStat> = {};
  let primaryStrategy = STRATEGIES[0].name;
  let bestAccepted = -1;
  grouped.forEach((list, name) => {
    const accepted = list.filter((n) => acceptedSet.has(n)).length;
    perStrategy[name] = { found: list.length, accepted };
    if (accepted > bestAccepted) {
      bestAccepted = accepted;
      primaryStrategy = name;
    }
  });

  const comments = sortByDocumentOrder([...acceptedSet]);

  if (isDebug()) reportDebug(grouped, scores, perStrategy, primaryStrategy, threshold, comments.length);

  return { comments, primaryStrategy, threshold, perStrategy };
}

/**
 * Incremental detection over a small set of newly-inserted nodes (driven by the
 * MutationObserver). Scans each node's subtree and the node itself.
 *
 * @param nodes - Newly added element nodes.
 * @param threshold - Confidence threshold to apply (from the last full pass).
 */
export function detectInNodes(nodes: HTMLElement[], threshold = THRESHOLDS[0]): HTMLElement[] {
  const unique = new Set<HTMLElement>();
  for (const node of nodes) {
    if (!(node instanceof HTMLElement)) continue;
    // The node itself may be a comment, or contain comments.
    unique.add(node);
    for (const strategy of STRATEGIES) {
      try {
        strategy.run(node).forEach((n) => unique.add(n));
      } catch {
        /* ignore strategy failure on a subtree */
      }
    }
  }

  const accepted: HTMLElement[] = [];
  // Apply the given threshold first; fall back to the most relaxed if empty.
  for (const th of [threshold, THRESHOLDS[THRESHOLDS.length - 1]]) {
    for (const n of unique) {
      const s = scoreCandidate(n);
      if (!s.hardReject && s.score >= th) accepted.push(n);
    }
    if (accepted.length > 0) break;
  }
  return sortByDocumentOrder([...new Set(accepted)]);
}

/* -------------------------------------------------------------------------- */
/* Debug reporting                                                            */
/* -------------------------------------------------------------------------- */

/** Print a detailed detection report when debug mode is enabled. */
function reportDebug(
  grouped: Map<string, HTMLElement[]>,
  scores: Map<HTMLElement, ScoreResult>,
  perStrategy: Record<string, StrategyStat>,
  primaryStrategy: string,
  threshold: number,
  acceptedTotal: number,
): void {
  dgroup(`Detection pass — accepted ${acceptedTotal} (threshold ${threshold})`);
  dtable(perStrategy);
  dlog(`Using ${primaryStrategy}`);

  // Aggregate rejection reasons across all unique candidates.
  const reasons = new Map<string, number>();
  const counted = new Set<HTMLElement>();
  grouped.forEach((list) =>
    list.forEach((n) => {
      if (counted.has(n)) return;
      counted.add(n);
      const s = scores.get(n);
      if (!s) return;
      if (s.hardReject) {
        s.negatives.forEach((r) => reasons.set(r, (reasons.get(r) ?? 0) + 1));
      } else if (s.score < threshold) {
        const r = `Below threshold (score ${s.score}; missing: ${missingSignals(s)})`;
        reasons.set(r, (reasons.get(r) ?? 0) + 1);
      }
    }),
  );

  if (reasons.size > 0) {
    dgroup('Rejections');
    [...reasons.entries()]
      .sort((a, b) => b[1] - a[1])
      .forEach(([reason, count]) => dlog(`✗ ${reason} ×${count}`));
    dgroupEnd();
  }
  dgroupEnd();
}

/** Summarize which key signals a below-threshold candidate lacked. */
function missingSignals(s: ScoreResult): string {
  const missing: string[] = [];
  if (!s.features.profileLink) missing.push('profile link');
  if (s.features.text.length < 2) missing.push('text');
  if (!s.features.timestamp) missing.push('timestamp');
  return missing.length ? missing.join(', ') : 'none';
}
