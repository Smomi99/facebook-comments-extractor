# Facebook Comment Extractor

A **Manifest V3 Chrome extension** that extracts **publicly visible** comments from
the Facebook post you are currently viewing, then lets you export them as **CSV**
or **JSON**. Built for **research, analytics, and reporting**.

> **Everything happens locally in your browser.** No data is ever uploaded to any
> server. No credentials, cookies, or authentication tokens are read.

---

## Table of contents

- [Features](#features)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Build instructions](#build-instructions)
- [Installation guide](#installation-guide)
- [Usage documentation](#usage-documentation)
- [Exported fields](#exported-fields)
- [Privacy & responsible use](#privacy--responsible-use)
- [Troubleshooting](#troubleshooting)
- [Extensibility / roadmap](#extensibility--roadmap)
- [License](#license)

---

## Features

- 🎯 Extract publicly visible comments from the open Facebook post / Page post.
- 🧵 Optional inclusion of nested **replies**.
- ⏬ Optional **auto-scroll** that gently clicks on-page "View more comments" /
  "View N replies" controls to load additional visible comments.
- 🔢 User-defined **maximum comment** limit.
- 🛑 **Stop** at any time — partial results are kept.
- 🧹 **Duplicate detection** via stable comment identifiers.
- 📤 Export to **CSV** (UTF-8, properly escaped, header row) or **pretty JSON**.
- 📊 Live **progress bar**, spinner, collected count, and status messages.
- 🔒 Minimal permissions (`activeTab`, `scripting`, `storage`), scoped to
  `*.facebook.com`.

---

## How it works

1. The **popup** (`src/popup`) is the control panel. It reads your settings and
   sends typed messages to the content script.
2. The **content script** (`src/content`) runs on `facebook.com` pages and owns
   the **extraction engine** (`src/scraper/extraction-engine.ts`), the source of
   truth for collected comments.
3. The engine reads currently visible comments, deduplicates them, and — when
   auto-scroll is enabled — interacts only with **on-page controls you can
   already see** to reveal more comments. It stops when your limit is reached,
   you press **Stop**, or no further comments can be loaded.
4. The **exporter** (`src/exporter`) serializes the collected comments and
   triggers a **local file download**.

Detection relies on **structure and stable semantic signals** (ARIA roles/
labels, element roles, control text, URL/time patterns) rather than Facebook's
obfuscated class names — see the [detection pipeline](#detection-pipeline) below.

### Detection pipeline

The scraper does **not** depend on fixed CSS selectors that break when Facebook
ships a UI update. Instead it identifies comments by analyzing page structure:

1. **Multi-strategy candidate generation** ([comment-detector.ts](src/scraper/comment-detector.ts)) —
   five independent strategies each propose candidate nodes:
   - **A** — semantic `article`/`listitem` roles
   - **B** — nodes containing a profile link **+** timestamp **+** text
   - **C** — containers found by climbing up from visible **timestamps**
   - **D** — containers found by climbing up from **reply** controls
   - **E** — containers found by climbing up from **reaction** counts
2. **Merge & deduplicate** all candidates into one set.
3. **Confidence scoring** ([candidate-scoring.ts](src/scraper/candidate-scoring.ts)) —
   each candidate earns points for comment-like features (profile link, text,
   timestamp, avatar, reactions, reply button, nested replies) and is **hard-
   rejected** if it looks like the original post (Comment + Share action bar),
   a composer, the comment list (`role="feed"`), navigation/sidebar, or an ad.
4. **Adaptive acceptance** — candidates above a threshold are accepted; if none
   pass, the threshold is **automatically relaxed** (6 → 5 → 4). The pipeline
   never stops after a single failed approach.
5. **Relative extraction** ([comment-parser.ts](src/scraper/comment-parser.ts)) —
   every field is located *relative to its detected container*, with
   nesting-awareness so a parent comment never absorbs its replies' fields.
6. **Incremental discovery** ([mutation-monitor.ts](src/scraper/mutation-monitor.ts)) —
   a `MutationObserver` feeds only **newly inserted** nodes back through
   detection, so dynamically loaded comments are caught without re-scanning the
   whole page.

**Future-proofing:** supporting a new Facebook layout usually means adding **one
new strategy** to the `STRATEGIES` array in `comment-detector.ts` — not
rewriting the scraper. Tune signals/weights in `candidate-scoring.ts` and shared
patterns in [`selectors.ts`](src/scraper/selectors.ts).

### Debug mode

Enable verbose diagnostics to see exactly why nodes were kept or dropped:

- In the page console on a Facebook tab: `localStorage.FBCE_DEBUG = '1'` then
  re-run extraction, **or** pass `debug: true` in settings.
- Logs (filter the console for `[FBCE:detect]`) include per-strategy
  `Candidates found` / `Accepted` counts, the chosen strategy and threshold, and
  grouped **rejection reasons** (e.g. _"Has post action bar (Comment + Share)
  ×1"_, _"Below threshold (missing: timestamp) ×4"_).

---

## Tech stack

- **Manifest V3**
- **TypeScript** (strict)
- **Vite** (two builds: ES-module popup + IIFE content script)
- **Chrome Storage API**, **Content Scripts**, **ES Modules**
- **ESLint** + `@typescript-eslint`

---

## Project structure

```
facebookcommentextractor/
├── public/
│   ├── manifest.json          # MV3 manifest (copied to dist as-is)
│   └── icons/                 # Generated PNG icons (16/32/48/128)
├── src/
│   ├── popup/                 # Popup UI (HTML + CSS + controller)
│   │   ├── popup.html
│   │   ├── popup.css
│   │   └── popup.ts
│   ├── content/
│   │   └── content.ts         # Content-script entry; owns the engine + messaging
│   ├── scraper/
│   │   ├── selectors.ts        # Semantic patterns/hints (NO obfuscated classes)
│   │   ├── debug.ts            # DEBUG flag + pipeline logging
│   │   ├── dom-utils.ts        # Reusable detection helpers (detect* atoms)
│   │   ├── candidate-scoring.ts# Feature extraction + confidence scoring
│   │   ├── comment-detector.ts # Multi-strategy detection + adaptive fallback
│   │   ├── comment-parser.ts   # Relative field extraction -> FacebookComment
│   │   ├── mutation-monitor.ts # MutationObserver incremental discovery
│   │   ├── facebook-scraper.ts # Page facade (support detection + re-exports)
│   │   └── extraction-engine.ts# Collect/expand/scroll loop + dedup + progress
│   ├── exporter/
│   │   ├── csv-exporter.ts     # RFC 4180 CSV (UTF-8 + BOM)
│   │   ├── json-exporter.ts    # Pretty JSON
│   │   └── download.ts         # Local file download helper
│   ├── storage/
│   │   └── storage.ts          # Typed chrome.storage.local wrapper
│   ├── utils/
│   │   ├── dom.ts              # Defensive DOM helpers
│   │   ├── delay.ts            # sleep / randomDelay / waitFor
│   │   ├── messaging.ts        # Typed Chrome messaging wrappers
│   │   └── logger.ts           # Namespaced logger
│   └── types/
│       └── index.ts            # Shared types & message contracts
├── manifest reference ........ public/manifest.json
├── package.json
├── tsconfig.json
├── vite.config.ts             # Builds the popup + copies public/
├── vite.content.config.ts     # Builds the content script as a single IIFE
├── .eslintrc.cjs
└── README.md
```

> **Why two Vite builds?** MV3 content scripts run as *classic* scripts and may
> not contain runtime `import` statements. `vite.content.config.ts` uses library
> mode (`iife`) to emit a single self-contained `content.js`. The popup, being a
> normal extension page, is built as ES modules by `vite.config.ts`.

---

## Build instructions

**Prerequisites:** Node.js 18+ and npm.

```bash
# 1. Install dependencies
npm install

# 2. Production build  (type-check -> popup build -> content build)
npm run build
```

The build outputs a ready-to-load extension into **`dist/`**.

Useful scripts:

| Script                | What it does                                              |
| --------------------- | -------------------------------------------------------- |
| `npm run build`       | Type-check + full production build into `dist/`          |
| `npm run dev`         | Rebuild on file changes (`vite build --watch` for popup) |
| `npm run typecheck`   | `tsc --noEmit`                                            |
| `npm run lint`        | ESLint over `src/**/*.ts`                                 |
| `npm run lint:fix`    | ESLint with autofix                                      |
| `npm run build:popup` / `npm run build:content` | Build a single target        |

---

## Installation guide

1. Run `npm run build` to produce the `dist/` folder.
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the **`dist/`** folder.
5. The **Facebook Comment Extractor** icon appears in your toolbar. Pin it for
   easy access.

> After making code changes, re-run `npm run build` and click the **reload**
> icon on the extension card in `chrome://extensions`.

---

## Usage documentation

1. Open a **public Facebook post** or **public Page post** and scroll so the
   comments section is visible.
2. Click the extension icon to open the popup.
   - The badge shows **Supported** / **Unsupported** for the current page.
   - The current **post URL** and live **collected** count are displayed.
3. Configure options:
   - **Maximum comments** — stop after this many unique comments.
   - **Include replies** — also expand and collect nested replies.
   - **Auto-scroll & load more** — automatically click on-page "View more"
     controls and scroll to reveal additional comments. Turn this **off** to
     capture only what is currently on screen in a single pass.
4. Click **Start Extraction**. Watch the progress bar, spinner, and status.
   - If "View more comments" controls require manual interaction, you can also
     expand them yourself — newly loaded comments are detected automatically.
5. Click **Stop** at any time to finish early (collected results are retained).
6. Click **Export CSV** or **Export JSON** to download the data locally.
7. Click **Clear** to discard collected results and start over.

> The popup can be closed during extraction — the content script keeps working
> and the popup re-syncs when reopened.

---

## Exported fields

Each comment object / CSV row contains:

| Field               | Description                                              |
| ------------------- | -------------------------------------------------------- |
| `id`                | Stable identifier used for deduplication                 |
| `author`            | Comment author display name                              |
| `text`              | Comment text                                             |
| `timestamp`         | Human-readable time as shown by Facebook                 |
| `isoTimestamp`      | Precise time parsed from the title attribute, if present |
| `profileUrl`        | Author profile URL, if visible                           |
| `profileImageUrl`   | Author avatar image URL, if visible                      |
| `permalink`         | Direct link to the comment, if visible                   |
| `reactionCount`     | Reaction/like count, if shown                            |
| `replyCount`        | Number of replies, if shown                              |
| `isReply`           | Whether the comment is a nested reply                    |
| `isAuthorComment`   | Whether flagged as a Page/Admin/Author comment           |
| `isPinned`          | Whether the comment is pinned                            |
| `extractedAt`       | ISO time this extension captured the comment             |

Advertisements, suggested content, and unrelated UI are ignored.

---

## Privacy & responsible use

This extension is designed to be respectful of both users and the platform:

- ✅ Runs **only after you click Start**.
- ✅ Processes **all data locally** in your browser.
- ✅ **Never uploads** extracted data anywhere.
- ✅ **Never collects** credentials, cookies, or authentication tokens.
- ✅ Requests only **minimal permissions** (`activeTab`, `scripting`, `storage`).
- ✅ Extracts only information **already visible to you** and interacts only with
  **on-page controls you can access**. It does **not** attempt to bypass
  Facebook's authentication, access controls, or anti-automation measures.

You are responsible for using this tool in accordance with Facebook's Terms of
Service and all applicable laws and regulations in your jurisdiction. Intended
for research, analytics, and reporting on **public** content.

---

## Troubleshooting

| Symptom                                   | Fix                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------ |
| Badge shows **Unsupported**               | Make sure you're on a Facebook post URL and the comment section is visible.           |
| "Could not connect to the page"           | Reload the Facebook tab (the content script loads on page load), then reopen popup.   |
| 0 comments collected                      | Scroll to the comments first; some posts gate comments behind a click.                |
| Counts/fields missing                     | Those fields weren't publicly visible, or Facebook changed its markup.                |
| Stopped loading early                     | Facebook may have no more visible comments, or rate-limited lazy loading — try again. |
| Markup changed / nothing parses           | Enable [debug mode](#debug-mode), check rejection reasons, then add a strategy in [`comment-detector.ts`](src/scraper/comment-detector.ts) or tune [`candidate-scoring.ts`](src/scraper/candidate-scoring.ts). |

---

## Extensibility / roadmap

The architecture is deliberately modular so new capabilities slot in cleanly:

- **Analysis modules** (operate on `FacebookComment[]`): keyword search,
  sentiment analysis, AI summaries, language detection, spam detection, emoji
  analysis, per-user frequency, engagement statistics.
- **Exporters** (implement alongside `csv`/`json` in `src/exporter`): Excel
  (`.xlsx`).
- **UI**: a dedicated dashboard view.
- **Multi-platform scrapers**: implement a new module under `src/scraper`
  following the `facebook-scraper.ts` contract for YouTube, TikTok, Instagram,
  and X.

To add a new export format, add a serializer in `src/exporter`, extend the
`ExportFormat` type in [`src/types/index.ts`](src/types/index.ts), and wire a
button in the popup. To add an analysis module, consume `engine.getComments()`
output — no changes to the scraper are required.

---

## License

MIT
