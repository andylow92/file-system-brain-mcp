<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg" />
    <img src="apps/web/public/logo.svg" alt="fsbrain — AI-native markdown vault" width="520" />
  </picture>
</p>

<p align="center">
  <strong>Own the context. Rent the memory.</strong><br />
  <em>Your notes stay plain <code>.md</code> files you own — bring any AI model and swap it whenever you like.</em>
</p>

# fsbrain — an AI-native markdown vault (MCP server + second brain)

> **A local-first markdown vault you can hand to an AI agent — and it gets better
> the more you use it.** Browse it like a **GitHub file tree**, edit it like
> **Notion**, and plug it into Claude, Cursor, or any **MCP** host as **28 agent
> tools** — semantic & hybrid search, RAG context, and cited answers. The vault
> **self-improves**: it learns your writing voice from your draft→final edits and
> self-tidies broken links, orphans, and duplicates — every change lands in a
> **human-in-the-loop review queue** where agents propose and you decide. Plain
> `.md` files, runs offline, no API key required.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](#)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=000)](#)
[![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?logo=node.js&logoColor=white)](#)
[![Vite](https://img.shields.io/badge/Vite-6.x-646CFF?logo=vite&logoColor=white)](#)

---

## See it in action

<p align="center">
  <a href="docs/assets/ui-tour.svg">
    <img src="docs/assets/ui-tour.svg" alt="Animated tour of the fsbrain web UI: reading a markdown note, Cmd/Ctrl-K hybrid search, the knowledge graph, approving an agent proposal in the Review queue, and opening the old version of an agent write in the live Activity feed" width="100%" />
  </a>
</p>

<p align="center"><sub>
A 25-second loop through the web UI: <b>read</b> a note → <b>⌘K search</b> → <b>graph</b> →
<b>approve</b> an agent's proposal → see what changed in the <b>activity</b> feed and undo it. Click it
to open full size (hover to pause there).
</sub></p>

### HTML reports in the vault

<p align="center">
  <a href="docs/assets/html-preview.svg">
    <img src="docs/assets/html-preview.svg" alt="The June deliveries HTML report switches from Fit to Phone 390 and back. The text wraps and the chart resizes inside the preview." width="100%" />
  </a>
</p>

Try the [June deliveries template](docs/skills/html-report.md) in your own vault.

**Click to expand real screenshots** (from `npm run dev:web` on a small sample vault):

<details>
<summary><b>Preview</b>: rendered markdown with tables, <code>[[wikilinks]]</code>, <code>#tags</code>, and backlinks</summary>
<br />
<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/preview-light.jpg" />
  <img src="docs/assets/screenshots/preview.jpg" alt="Preview tab showing a rendered note with tag chips, a table, wikilinks and its backlinks" width="100%" />
</picture>
</details>

<details>
<summary><b>⌘K search</b>: Text, Semantic, and Hybrid modes, with scores and snippets</summary>
<br />
<img src="docs/assets/screenshots/search.jpg" alt="Quick-switcher in Hybrid mode listing ranked notes with paths, snippets and tags" width="100%" />
</details>

<details>
<summary><b>Graph</b>: the vault's wikilink graph, nodes coloured by note <code>type:</code></summary>
<br />
<img src="docs/assets/screenshots/graph.jpg" alt="Force-directed knowledge graph with project, person, meeting, idea and skill nodes, a linked HTML report and an unresolved link" width="100%" />
</details>

<details>
<summary><b>Review</b>: agent proposals with before/after, approved or rejected by you</summary>
<br />
<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/review-light.jpg" />
  <img src="docs/assets/screenshots/review.jpg" alt="Review tab with the dream-cycle maintenance card and two pending agent proposals" width="100%" />
</picture>
</details>

<details>
<summary><b>Activity</b>: who changed what and why, with the old text one click away</summary>
<br />
<img src="docs/assets/screenshots/activity.jpg" alt="Activity tab listing recent writes with human and agent badges and reasons. One entry is open, with its old and current text side by side and a Restore button" width="100%" />
</details>

---

## Project status

_Last reviewed: December 2026._ Everything on the original roadmap has shipped. It
is a **local, single-user tool** with no versioned releases yet, so `main` is the
release. Every PR runs tests, lint, build, and format checks in CI
([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

| Area                                                                  | Status                  | Notes                                                                                                           |
| --------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| Markdown workspace: tree, Preview / Split / Edit, wikilinks, Mermaid  | ✅ Shipped              | Web UI at `localhost:5173`, light or dark with your system; live-refreshes on any vault change                  |
| HTML documents and review                                             | ✅ Shipped              | Sandboxed preview and read-only source for `.html` / `.htm` reports with optional vault assets                  |
| Search & retrieval: full-text, semantic, hybrid, RAG context, `think` | ✅ Shipped              | Fully offline by default (TF-IDF); recall is pinned by an eval suite in `npm test`                              |
| Real embeddings                                                       | ✅ Shipped, **opt-in**  | `FSBRAIN_EMBEDDINGS=on` + a key; falls back to TF-IDF if the provider fails                                     |
| MCP server (28 agent tools)                                           | ✅ Shipped              | `npm run start:agent`; a fresh-clone end-to-end test runs in `npm test`                                         |
| Shared vault across machines (SPIFFE auth)                            | ✅ Shipped, **opt-in**  | Off by default; verified identities, per-agent access rules, mTLS. See `docs/distributed-auth.md`               |
| Provenance + review queue                                             | ✅ Shipped              | Audit log, Activity tab, proposals that only a human can approve                                                |
| Undo                                                                  | ✅ Shipped              | Every write keeps the text it replaces, deletes can be put back for 30 days, and Restore is in the Activity tab |
| Replaced notes                                                        | ✅ Shipped              | `supersedes: "[[Old note]]"` on the new note: search and answers lead with it and label the old one             |
| Self-improvement loops                                                | ✅ Shipped              | Maintenance scan, outreach feedback loop, skill notes, question log, review-queue learning                      |
| Skill curator                                                         | 🟡 Phase 1, report-only | Flags incomplete, duplicate, and stale skills. Phases 2–3 are designed in `docs/skill-curator-proposal.md`      |
| Integrations                                                          | 🧩 Optional             | OpenRouter for "Fix Format" and optional `think` synthesis                                                      |
| Human accounts, Git sync, attachments, real-time collab, mobile apps  | ⬜ Not built            | Deliberately out of scope for a local, single-user vault (for now)                                              |

**What's next**, on the [task board](docs/agent-roadmap.md): search by words and file
names, and dates in answers.

Also open, all optional and tracked in [`docs/implementation.md`](docs/implementation.md):
implicit relevance feedback, retrieval boosting by note `type:`, skill-curator Phase 2
(usage telemetry), contradiction detection (needs an LLM, so it would be opt-in), and
rotation for the append-only `.fsbrain` logs.

---

If you’ve ever wanted your markdown content to be:

- **easy to navigate** like a repo,
- **easy to edit** like a modern docs tool,
- and **stored as real files** (not locked in a database),

this project is for you.

---

## Why this project exists

Most note/documentation tools force a tradeoff:

- Great UX, but proprietary storage.
- Great storage (plain files), but clunky UX.

This repo bridges both worlds:

- ✅ Familiar tree-based navigation
- ✅ Markdown-first editing and preview
- ✅ Safe filesystem-backed API
- ✅ Monorepo structure for easy extension

---

## What you can do with it

- Browse markdown content in a GitHub-like file tree
- Open files and switch between **Preview**, **Split**, and **Edit** tabs, plus
  **Activity**, **Review**, and **Graph** views of the whole vault
- Create, rename/move, and delete files and folders
- Save with optimistic concurrency metadata (`etag` / `lastModified`)
- Keep your content under a configurable `CONTENT_ROOT` (the "vault")
- Search across notes — **full-text**, **semantic**, and **hybrid** (Ctrl/Cmd-K, or the
  search button in the sidebar)
- Link notes with `[[wikilinks]]`, browse **backlinks**, and explore an
  interactive **knowledge graph**
- Open **HTML reports** next to your notes — rendered with their
  own design in an isolated, read-only preview (see [HTML documents](#html-documents))
- Hand the vault to an AI agent through a built-in **MCP server**
  (read / search / patch / propose), with every agent write attributed in an
  audit log so the human can see what changed

---

## 🤖 AI & agent features

This isn't just a file browser — the vault is built to double as **an AI agent's
brain**, with a human always in control. Everything below runs **locally and
offline by default** (no API key needed), and anything an agent wants to change
in your notes goes through a **review queue you approve**.

- **🔎 Smart search.** Find notes by **meaning**, not just exact words —
  `semantic` search ranks by relevance and `hybrid` search fuses keyword +
  semantic results. Great for _"I know I wrote this somewhere…"_. Runs offline
  on a built-in TF-IDF ranker by default; flip on **real embeddings** (below)
  when you want stronger synonym/paraphrase matching.
- **💬 Ask your notes (`think`).** Ask a question and get a **cited answer**
  assembled from your own notes — plus an honest list of **gaps** when the vault
  can't fully answer, so you know what's missing.
- **🔌 Plug in any AI agent (MCP).** A built-in
  [MCP](https://modelcontextprotocol.io) server hands the whole vault to agents
  like Claude, Cursor, or OpenClaw as **28 tools** (read, search, patch,
  propose…). **Every agent write is logged** to an audit trail, and edits land as
  **proposals you approve** — the agent suggests, only you commit.
- **🧹 Self-tidying vault (maintenance).** A "dream-cycle" scan finds **broken
  links, orphaned notes, near-duplicates, stale-but-load-bearing notes**
  (heavily linked yet long unchanged — "is this still accurate?"), **and schema
  issues** (a note typed wrong, or a relation pointing at the wrong kind of note)
  and files each fix as a proposal. Re-running is safe — it never spams your
  review queue, and it **learns your taste**: the duplicate-detection bar
  self-tunes from which proposals you approve vs. reject.
- **🏷️ NEW — Typed notes (schema packs).** Give a note a `type:` (person,
  meeting, project, idea…) and the graph **colours it by what it is**, agents
  learn the canonical types to author well-formed notes, and the maintenance scan
  flags notes that break the vocabulary — all from plain frontmatter, no database.
- **🧠 NEW — Real embeddings (opt-in).** Semantic search is TF-IDF by default —
  fully offline, no key. Set `FSBRAIN_EMBEDDINGS=on` with an API key and the same
  search routes rank by **dense vector similarity** instead, so paraphrases and
  synonyms that share no keywords still match. It's a **drop-in swap**: nothing
  downstream (`semantic`/`hybrid` search, `think`, RAG context) changes, only the
  scoring improves. Vectors are **cached to `.fsbrain/embeddings.json`** so a
  restart re-embeds only changed notes, and the engine **falls back to TF-IDF**
  on any provider outage — "off" is always a working search. See the
  `FSBRAIN_EMBEDDINGS` env vars below.
- **🛡️ NEW — Share one vault across machines (optional SPIFFE auth).** The MCP
  server already proxies a remote API (`API_BASE_URL`), so several agents on
  different networks can share **one** vault — one search index, one review
  queue, one audit log. Flip on the optional auth layer (shield icon →
  _Vault access_) and remote requests must present a **[SPIFFE](https://spiffe.io)
  identity** (JWT-SVID bearer token or mTLS certificate); every write is then
  attributed to the **verified** identity, not a self-declared header.
  **Off by default** — a local vault never sees any of it, and loopback stays
  exempt so the web UI and embedded agents keep working with zero setup. Works
  with plain keypairs today, drop-in SPIRE later — see
  [`docs/distributed-auth.md`](docs/distributed-auth.md).
- **🪄 NEW — Learns from your edits (feedback loop).** When an agent drafts
  outreach — an **X post, LinkedIn message, or email** — and you rewrite it
  before sending, that edit is valuable signal. A scan compares the **draft vs.
  your final version**, distills _what you changed (and why)_ into a reusable
  **playbook lesson**, and files it as a proposal. Over time the vault writes
  more like _you_. **Nothing is ever auto-posted or sent** — it only proposes
  notes for your review.

> **The throughline: agents propose, you decide.** Risky or outward-facing
> changes are never applied automatically — they become reviewable proposals
> attributed to a named actor (e.g. `agent:maintenance`, `agent:feedback-loop`),
> so you always see who suggested what.

**The feedback loop in 30 seconds:**

1. An agent drafts a post at `social/x/drafts/launch.md`.
2. You edit it and save what you actually shipped to `social/x/old-posts/launch.md`.
3. You add a tiny "pairing" note linking the two (frontmatter: `type: feedback`,
   `channel: x`, `draftPath`, `finalPath`, and an optional `reviewReason`).
4. Run the `run_feedback` agent tool (or `POST /api/feedback/scan`). It compares
   the two, distills the lesson into a channel **playbook**, and files it as a
   **proposal** you approve in the Review tab.

---

## Built for real-world use cases

- Personal knowledge management (PKM)
- Team docs portals
- Internal runbooks/playbooks
- Product/project documentation
- Lightweight markdown CMS foundations

---

## Architecture at a glance

```txt
apps/web (React + Vite)
   ├─ File tree + editor / preview / graph / activity / review UI
   └─ Calls the API over HTTP/JSON (live updates over SSE)

apps/api (Node HTTP server)
   ├─ Validates and resolves logical paths (sandboxed to CONTENT_ROOT)
   ├─ Markdown-focused file CRUD + optimistic concurrency
   └─ Search (text/semantic/hybrid), backlinks, graph, think, audit, proposals

apps/mcp (MCP stdio server)
   ├─ Exposes the vault to AI agents as 28 tools
   └─ Embeds the API in-process — one self-contained command for an MCP host

packages/shared
   └─ Shared TypeScript contracts + pure helpers (markdown, search, graph, …)
```

Repository structure:

```txt
apps/
  api/      # Backend HTTP server + filesystem storage (CONTENT_ROOT)
  web/      # Frontend UI (React + Vite)
  mcp/      # MCP stdio server — the vault as agent tools (embeds the API)
packages/
  shared/   # Shared types/contracts + pure helpers
docs/
  implementation.md         # Source of truth for project state
  agent-roadmap.md          # Task board for agents
  CONNECT.md                # Connect an MCP host (OpenClaw / Claude / Cursor)
  distributed-auth.md       # Share one vault across machines (optional SPIFFE auth)
  integration-test-plan.md  # Manual integration checks
  skills/html-report.md     # Skill note: write an HTML report for a vault
AGENTS.md   # Start here if you are an AI agent working in this repo
PRODUCT.md  # Design principles for the web UI
```

---

## Quick start (under 5 minutes)

### 1) Prerequisites

- Node.js **22.x**
- npm **10.x**

### 2) Install

```bash
npm install
```

### 3) Run API + Web (two terminals)

Terminal A:

```bash
npm run dev:api
```

Terminal B:

```bash
npm run dev:web
```

### 4) Open the app

- Web UI: `http://localhost:5173`
- API health: `http://localhost:3001/health`

---

## Use it as an agent's brain (clone & run)

Skip the web UI and hand the vault to an MCP-aware agent (OpenClaw, Claude
Desktop, Claude Code, Cursor, …):

```bash
git clone https://github.com/andylow92/file-system-brain-mcp.git
cd file-system-brain-mcp
npm install
npm run build            # produces apps/mcp/dist/server.js
npm run start:agent      # launches the self-contained fsbrain-mcp on stdio
```

`fsbrain-mcp` embeds the storage API in-process and auto-creates the vault
at `~/.fsbrain/vault` (override with `CONTENT_ROOT=...`). It exposes 28
vault tools (`list_notes`, `list_documents`, `read_note`, `create_note`, `patch_note`,
`semantic_search`, `hybrid_search`, `think`, `get_graph`, `propose_edit`,
`run_maintenance`, `list_skills`, `curate_skills`, `run_feedback`, `proposal_stats`, …) and records every agent write to
`<vault>/.fsbrain/audit.jsonl` so you can always see what the agent did, and
[undo it](#undo).

**Copy-paste config snippets** for OpenClaw / Claude Desktop / Claude Code
/ Cursor are in **[`docs/CONNECT.md`](docs/CONNECT.md)**.

> **Heads-up if you have an older clone.** The default `CONTENT_ROOT` is now
> `~/.fsbrain/vault` (previously `<cwd>/content`). Existing `./content`
> notes aren't deleted, but `npm run dev:api` / `npm run dev:web` /
> `npm run start:agent` without `CONTENT_ROOT` set will now read the new
> path. Set `CONTENT_ROOT=./content` (in `apps/api/.env` or your shell) to
> keep the old location.

---

## HTML documents

Agent-generated reports, visual briefs, and styled reference pages can live in
the vault as plain `.html` / `.htm` files beside your notes. They appear in the
tree with an **HTML** badge and open in a **Preview** that keeps the document's
own layout, typography, and colours, plus a read-only **Source** tab. Markdown
stays the knowledge format; HTML is a presentation format, never converted.

The [HTML report skill](docs/skills/html-report.md) includes a ready-to-copy
report with an inline SVG chart and instructions for installing the skill in your vault.

Select a folder in the tree to browse the HTML documents directly inside it.
Use the arrow keys, **Home** or **End** to move between cards, then press
**Enter** or click a card to open its preview. **Back to viewer** returns to
your open file and any unsaved edits. Only visible cards load thumbnails,
with up to 24 live at once. Additional visible cards still show the report's
title and description.

Use **Ctrl/Cmd-K** to find reports by title, heading or body text in Text,
Semantic or Hybrid mode. Choose a result with the **HTML** badge to open it.
Context bundles and `think` can cite reports by path.

Link to a report from Markdown with `[[reports/q3.html]]` or
`[[reports/q3.html|Results]]`. Include the `.html` or `.htm` extension.
`[[q3]]` looks for a Markdown note. Open the report to see **Backlinks**,
or select its square node in **Graph**. Renaming a file leaves link text
unchanged.

The preview caption shows the document’s `<title>` (or file name) and
`<meta name="description">`. Choose **Fit** (the default), **Desktop 1280**,
**Tablet 768**, or **Phone 390** to check media queries. A width that doesn't fit
the pane is scaled down until it does, and the caption shows the scale; the
document still lays out at the full width. The app remembers the width until you
reload it. Where supported, choose **Full screen** and press **Esc** to return.

A document with no styling at all, such as a plain export, gets readable default
typography and keeps the browser's own colours. Any styling of its own, even a
single `style` attribute, turns that off.

If a document relies on scripts or on files from the web, a line above the
preview says so, because the content they provide will be missing.

A `<meta name="theme-color">` can tint the frame border and caption marker
when it has at least 3:1 contrast against both the light and dark backgrounds.
The tab bar keeps its own colours.

**Reports with local files**

Keep images, stylesheets and fonts alongside the report. For example,
`reports/q3.html` can link to `css/report.css`, which can load
`url(../fonts/main.woff2)`. The app resolves each path relative to the file
that references it. It fetches vault assets and embeds them before displaying
the preview. **Reopen the report after changing an asset** to see the update.

Each file can be up to 5 MiB. A preview allows 32 asset requests, 10 MiB of
asset reads and 16 MiB of inlined content including repeated references. A
notice appears when a limit prevents an asset from loading.

Relative links to existing `.md`, `.html` and `.htm` files appear as buttons
below the preview. Select a path there to open the document.

**Supported content**

- HTML structure, classes, and inline SVG;
- CSS in `<style>` blocks and `style=""` attributes (media queries,
  `@font-face`, `color-scheme` — a dark-aware document follows the app theme);
- images and fonts embedded as `data:` URIs, or relative vault images
  (PNG, JPEG, GIF, WebP, AVIF, SVG), fonts (WOFF, WOFF2, TTF, OTF) and CSS
  stylesheets loaded with `<link rel="stylesheet">`;
- in-page `#fragment` links, which scroll within the document;
- UTF-8 text.

**Restrictions (by design):**

- **No scripts** — `<script>`, inline event handlers, and `javascript:` URLs
  never run.
- **No frame network access** — external resources, frames, media and prefetches
  stay blocked. Only the app requests supported relative assets from the vault.
- **No forms, popups, downloads, or navigation** — links other than
  `#fragment`s are inert, and nothing can navigate or reach the app.
- **Searchable text only** — search skips scripts, styles, templates, comments,
  attributes and `data:` URIs. HTML supplies no outgoing wikilinks, frontmatter,
  or tags. Maintenance checks links to reports and scans only Markdown notes.
- **Whole-file writes** — create or replace up to 5 MiB of UTF-8 HTML through
  the API or MCP. The tree supports rename, drag to move, and delete. Moves
  preserve the document format. Split and Edit stay disabled for HTML.
- **UTF-8 only** — other charsets are not converted.

**How it's isolated.** The API returns the source verbatim
(`GET /api/file` → `format: "html"`, `mimeType: "text/html"`); isolation happens
when the web app renders it. The preview is an `<iframe sandbox="" srcdoc>`: an
opaque origin with no scripts, forms, popups, or top-level navigation, and no
access to the app's DOM, storage, cookies, or APIs. Its document starts with a
CSP that blocks every network load (`default-src 'none'; style-src
'unsafe-inline'; img-src data:; font-src data:; form-action 'none'`). A light
sanitiser adds defense in depth: it strips scripts, handlers, `<link>`, author
`<base>`, `meta http-equiv`, and SVG animation (SMIL) that would rewrite a link's
`href` / `target`, and retargets links so a click can't navigate the frame (the
one thing the browser layer alone would still allow, for links that target the
frame itself). `npm run test:browser` proves all of this in
real Chromium. Agents list HTML with the `list_documents` MCP tool and read it
with `read_note`. Agents can write directly with `create_note` and `update_note`.
For a report a human will read, prefer `propose_edit`. The Review tab compares
sandboxed previews and raw sources before approval. Direct writes and approved
edits appear in Activity under the author's name.

---

## Undo

fsbrain keeps the text that a write replaces and whatever a delete removes, for people and
agents alike. In the **Activity** tab, open the old text next to the current text and choose
**Restore**. A restore can be undone too.

- **Where:** `<vault>/.fsbrain/history/`, as plain files that only you can read. Git ignores it.
- **How long:** the 50 newest versions of each document, up to about 200 MB in all. Deleted
  documents and folders stay for 30 days.
- **Not covered:** changes made outside fsbrain, such as in another editor or with Git.

**Removed a password from a note?** The old text is still in the history. Change the password,
then [erase the old text for good](apps/api/README.md#erase-something-for-good).

---

## Environment variables

For `apps/api`:

- `CONTENT_ROOT`
  - Base directory (the "vault") for Markdown, HTML, and folders.
  - If unset, defaults to `~/.fsbrain/vault` (auto-created on first run).
  - Set `CONTENT_ROOT=./content` to keep an older clone's location.
- `PORT`
  - API server port (default: `3001`).
- `HOST`
  - Bind address (default: `127.0.0.1`, this computer only). `HOST=0.0.0.0`
    shares the API over your network or VPN. Unless you enable
    [vault access](docs/distributed-auth.md), anyone there can then read, edit,
    and delete notes, so only set it on a network you trust.
- `FSBRAIN_ALLOWED_HOSTS`
  - Comma-separated hostnames the API may be reached by, for example
    `brain.local,vault.example.com`. IP addresses, `localhost`, and the `HOST`
    value always work. Needed when a hostname or a reverse proxy sits in front.
- `FSBRAIN_EMBEDDINGS`
  - Opt-in switch for the **embedding** retrieval engine. Off by default
    (`1`/`true`/`on`/`yes` turns it on); when off, semantic search uses the
    fully-offline TF-IDF engine — no network, no key, exactly as before.
  - When on, needs a key: `EMBEDDINGS_API_KEY` (falls back to
    `OPENROUTER_API_KEY`). If the provider is unreachable or misconfigured,
    retrieval automatically falls back to TF-IDF, so "off" is always a working
    search — flip the flag off and restart to revert entirely.
  - Optional overrides: `EMBEDDINGS_MODEL` (default
    `openai/text-embedding-3-small`), `EMBEDDINGS_URL` (any OpenAI-compatible
    `/v1/embeddings` endpoint; default OpenRouter), `EMBEDDINGS_BATCH_SIZE`
    (default `96`).
  - Vectors are cached to `<CONTENT_ROOT>/.fsbrain/embeddings.json` so a restart
    re-embeds only changed notes. The file is safe to delete (it rebuilds on
    demand) and is tagged with the model, so switching `EMBEDDINGS_MODEL`
    invalidates it automatically.
- `FSBRAIN_TLS_CERT` / `FSBRAIN_TLS_KEY` / `FSBRAIN_TLS_CLIENT_CA`
  - Optional HTTPS (and, with the client CA, mTLS X.509-SVID auth) for a shared
    vault. Unset by default — plain HTTP, exactly as before. PEM files are
    watched and hot-reloaded on rotation. See
    [`docs/distributed-auth.md`](docs/distributed-auth.md).

For `apps/mcp` (proxied mode against a shared, auth-enabled vault):

- `FSBRAIN_API_TOKEN` / `FSBRAIN_API_TOKEN_FILE`
  - JWT-SVID bearer credential (the file variant is read on every request).
- `FSBRAIN_CLIENT_TLS_CERT` / `FSBRAIN_CLIENT_TLS_KEY` / `FSBRAIN_CLIENT_TLS_CA`
  - Client mTLS identity and/or a private CA to trust for the server.

Example:

```bash
CONTENT_ROOT=/absolute/path/to/vault PORT=3001 npm run dev:api

# Opt into embedding-based semantic search:
FSBRAIN_EMBEDDINGS=on EMBEDDINGS_API_KEY=sk-... npm run dev:api
```

---

## API snapshot

**Files & tree**

- `GET /health`
- `GET /api/tree?path=...`
- `GET /api/file?path=...` (or `?id=...`) — Markdown or HTML, with `format` + `mimeType`
- `GET /api/asset?path=...` — raw vault image, font or stylesheet for HTML previews
- `POST /api/file` · `PUT /api/file` · `PATCH /api/file` (Markdown-only granular ops)
- `POST /api/dir`
- `PATCH /api/path` (move/rename) · `DELETE /api/path?path=...&recursive=true|false`

**Links, graph & blocks**

- `GET /api/backlinks` · `GET /api/graph`
- `GET /api/block` · `GET /api/block-anchors`

**Search & retrieval**

- `GET /api/search` · `GET /api/semantic-search` · `GET /api/hybrid-search`
- `GET /api/context` (RAG bundle) · `GET /api/think` (cited answer kit)
- `GET /api/questions` (question log + recurring knowledge gaps)

**Typed notes & skills**

- `GET /api/schema` (canonical note types + relations)
- `GET /api/skills` · `GET /api/skills/curator` (report-only skill-library curator)

**Provenance, review & maintenance**

- `GET /api/audit`
- `GET /api/history?path=...|id=...` · `POST /api/history/restore` (undo)
- `GET /api/proposals` · `POST /api/proposals` · `POST /api/proposals/resolve` (human-only)
- `GET /api/proposals/stats` (review-queue approval rates + threshold nudges)
- `GET /api/maintenance` · `POST /api/maintenance/scan`
- `GET /api/feedback` · `POST /api/feedback/scan`

**Live**

- `GET /api/events` (Server-Sent Events)

**Vault access (optional SPIFFE auth — off by default)**

- `GET /api/auth` (status + "who am I") · `PUT /api/auth` (owner/admin only)
- `POST /api/auth/test` (dry-run verification of a JWT-SVID)

For endpoint details and request/response examples, see [`apps/api/README.md`](apps/api/README.md).
Agents typically reach these via the MCP tools — see [`apps/mcp/README.md`](apps/mcp/README.md).

---

## Local quality checks

```bash
npm test
npm run test:browser   # real-Chromium tests: HTML preview isolation, phone layout
npm run lint
npm run build
npm run format
```

---

## Security model (important)

- API path handling rejects traversal and absolute paths.
- Document writes accept `.md`, `.html`, and `.htm`. Block reads and patch
  operations require Markdown.
- Storage resolution ensures requests remain within `CONTENT_ROOT`.
- The API has no login by default. It listens on `127.0.0.1`, and refuses
  requests from other websites or for unknown hostnames with `403` (see `HOST`
  and `FSBRAIN_ALLOWED_HOSTS` under
  [Environment variables](#environment-variables)).
- Before exposing it beyond localhost or a VPN, enable the optional **SPIFFE
  auth layer** — remote requests then require a verified identity, writes are
  attributed to it, and auth settings themselves are changeable only from the
  vault's machine or by an `admin` identity. See
  [`docs/distributed-auth.md`](docs/distributed-auth.md).
- `package-lock.json` pins every dependency. CI installs with `npm ci`; use it
  too when you want exactly the pinned versions.
- HTML documents render in a sandboxed, opaque-origin frame with a no-network
  CSP — no scripts, forms, popups, navigation, or access to the app (see
  [HTML documents](#html-documents)).

This helps protect the host filesystem while still enabling file-based workflows.

---

## Deployment note

For persistent content in production, mount a host volume and point `CONTENT_ROOT` to it.

To serve the built web UI and the API from one local port, without the two dev servers:

```bash
npm run build
CONTENT_ROOT=/absolute/path/to/vault node serve-2800.mjs   # http://localhost:2800
```

It listens on this computer only. To share a vault with other machines, follow
[`docs/distributed-auth.md`](docs/distributed-auth.md).

---

## Roadmap

What has shipped and what is next is summarized in [Project status](#project-status)
above; the detailed, always-current version lives in
[`docs/implementation.md`](docs/implementation.md). Ideas beyond that, not yet planned:

- Git sync workflows
- Human user accounts + permissions (agents already have [optional SPIFFE auth](docs/distributed-auth.md))
- Real-time collaborative editing
- Pluggable storage adapters

---

## Contributing

PRs are welcome. If you want to contribute:

1. Open an issue with the use case/problem statement.
2. Submit a focused PR with tests.
3. Keep markdown/file safety guarantees intact.

---

## Extra docs

- **AI agents start here:** [`AGENTS.md`](AGENTS.md) — repo entry point + a
  tool/endpoint quick-reference
- Project state / roadmap (source of truth): [`docs/implementation.md`](docs/implementation.md)
- Task board for agents: [`docs/agent-roadmap.md`](docs/agent-roadmap.md)
- Backend API details: [`apps/api/README.md`](apps/api/README.md)
- Agent tools (MCP) + write attribution: [`apps/mcp/README.md`](apps/mcp/README.md)
- Connect an MCP host (OpenClaw / Claude / Cursor): [`docs/CONNECT.md`](docs/CONNECT.md)
- Share one vault across machines + SPIFFE auth: [`docs/distributed-auth.md`](docs/distributed-auth.md)
- Write an HTML report for a vault: [`docs/skills/html-report.md`](docs/skills/html-report.md)
- Design principles for the web UI: [`PRODUCT.md`](PRODUCT.md)
- Manual integration validation: [`docs/integration-test-plan.md`](docs/integration-test-plan.md)

---

## Keywords (for discoverability)

**AI-native:** MCP server, Model Context Protocol, AI agent tools, agent memory,
self-improving knowledge base, learns-from-edits feedback loop, self-healing
maintenance, agentic RAG, retrieval-augmented generation, semantic search, hybrid
search (RRF), vector-ready knowledge base, Claude / Cursor / OpenClaw integration,
second brain for LLMs, human-in-the-loop, agent proposals & audit log, cited answers.

**Markdown workspace:** github-like file tree, notion-style markdown editor,
local-first markdown vault, filesystem CMS, markdown knowledge base, wikilinks &
backlinks, knowledge graph, react markdown editor, node filesystem api, PKM.
