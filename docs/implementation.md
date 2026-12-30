# Implementation Status

> **Audience: AI agents (and humans) working on this repo.**
> This is the source of truth for _where we are_ and _what's next_.
> Keep it accurate: update the status tables when you finish a unit of work.
> Routed from [`AGENTS.md`](../AGENTS.md).

_Last updated: 2026-12-30 (installed version in Settings → About)_

What changed, newest first:

> **Installed version in the UI** (#142). **Settings → About** (`AboutPanel` in
> `apps/web/src/components/AboutPanel.tsx`) shows the package version and the short
> git commit the running server was started from, plus its commit date and a
> "local changes" marker when tracked files were modified. `GET /api/version`
> returns `{ version?, commit?, committedAt?, dirty? }` from the shared `VersionInfo`
> type, behind the same auth guard as other `/api` routes. `apps/api/src/version.ts`
> walks up from the API module to the workspace root's `package.json` (never
> `process.cwd()`), reads git once at startup so a later pull cannot make the label
> lie, and omits the git fields when git is unavailable. The root `package.json`
> now carries `version: "0.0.1"` as the single source. Tests: `version.test.ts`,
> `server.test.ts`, `SettingsDialog.test.tsx`.

> **A frontmatter list stays with its own key.** The parser reads only keys made of
> letters, digits, `_` and `-`. Items under any other key (`see also:`, `véase:`) were
> added to the key above it, so the graph could show a false `supersedes` edge and a
> note could get a wrong tag. An unindented line that isn't a readable key, a list item,
> a comment or blank now ends the key above it (`FRONTMATTER_KEY_END` in `markdown.ts`,
> used by `parseFrontmatter` and `extractFrontmatterRelations`). Such keys are still not
> read, so their items are ignored. Tests: `markdown.test.ts`, `graph.test.ts`.

> **Faster link resolution** (no behaviour change). `createWikilinkResolver(allPaths)`
> in `markdown.ts` reads the paths once and then resolves each link with two map
> lookups. `resolveWikilink` sorted every path on every call, so the graph,
> maintenance, schema validation, backlinks and `get_context` slowed down sharply as a
> vault grew. They now build one resolver per run. `resolveWikilink` stays for single
> links. On a generated vault of 2,000 notes and 12,000 links, `GET /api/graph` went
> from 1.8 s to 0.05 s. `markdown.test.ts` compares the resolver with the old
> implementation.

> **The README tour shows undo** (docs only; no behaviour change). The Activity
> scene of `docs/assets/ui-tour.svg` is redrawn from the running app: entries carry
> their reason, and an agent write arrives, then opens its old text beside the
> current one with **Restore**. Three colours that the new palette had left behind are
> corrected too: the Approve and Reject outlines and, also in `html-preview.svg`, the
> fill of the file action bar.

> **Undo: the vault keeps the text that a write replaces** (T1, #135). **Saving:**
> `FileRepository` hands the old bytes to the new `HistoryStore`
> (`apps/api/src/storage/historyStore.ts`) before every update, and refuses the write
> if they can't be saved. Deletes move into the history, folders whole. **Layout:**
> `.fsbrain/history/versions/<path>/<id>.md` and `.fsbrain/history/deleted/<id>/`, one
> file per version and no index, because the web API and each MCP server are separate
> processes. Versions follow renames. **Limits:** 50 per document, about 200 MB in all,
> 30 days for deleted items, applied after a save. Deleted items follow only the
> 30-day rule and don't count towards the 200 MB. **Endpoints:** `GET /api/history`
> (`readwrite`) and `POST /api/history/restore` (`apps/api/src/routes/history.ts`),
> audited as `restore` and itself undoable. **Reasons:** writes take an optional
> one-line `reason`, stored in the `AuditEntry` beside the `versionId`. The MCP write
> tools ask for it and `recent_activity` returns it. An approved proposal uses its
> `note`. **Web:** the Activity tab shows the reason, opens old beside current text
> (HTML only through `HtmlPreviewPane`) and restores after a confirmation. How to
> erase old text for good: [`apps/api/README.md`](../apps/api/README.md) → _Undo_.
> **Known limit:** writes are put in order within one process. Two processes that
> write the same note in the same instant can still miss a version. Tests:
> `historyStore.test.ts`, `routes/history.test.ts`, `spiffeAuth.test.ts`,
> `auth.test.ts`, `ActivityPanel.test.tsx`, `freshClone.test.ts`.

> **Light and dark palettes.** The reading surface uses cool paper in light
> mode and deep graphite in dark mode. Selected files and search results share
> a blue tint and inset edge. Primary buttons use dark ink on pale blue in dark
> mode and white on deep blue in light mode. `tabAccents.test.ts` checks button
> contrast at rest and on hover. The HTML tint check uses the new backgrounds;
> the preview sandbox is unchanged.

> **README visuals and docs match the refreshed UI** (docs only; no behaviour
> change). `docs/assets/ui-tour.svg` and `html-preview.svg` are redrawn from the
> running app after #129, with its fonts, icons and colours, and the five
> screenshots are retaken at 2×, all from one sample vault. The README logo gets a
> version for dark backgrounds (`docs/assets/logo-dark.svg`), where "fs" almost
> disappeared. `README.md`, `AGENTS.md` and these docs were checked against the
> code. The main correction: `AGENTS.md` still said that every write path rejects
> HTML and that HTML never reaches search, backlinks or the graph, which H2, H3 and
> H5 changed. How to refresh the visuals next time is under _Conventions_ (§6).

> **Web UI refresh** (#129). A new look across the web app, in both themes; no API or
> MCP change. **Icons:** one hand-drawn set (`apps/web/src/components/icons.tsx`,
> 16 × 16, same stroke) replaces the mixed glyphs in the header, tree, editor,
> search, review and graph. **Look:** cooler, deeper graphite and near-white
> palettes, upright Fraunces headings, a 68ch reading column, hairline tables, a
> compact header with the brain mark and breadcrumbs, and quieter buttons.
> `PANE_BACKGROUNDS` in `html/meta.ts` follows `--color-bg` (guarded by
> `meta.test.ts`), and `tabAccents.test.ts` now also holds text tokens to 4.5:1.
> **Motion:** short fades between files and tabs, an animated sidebar, and
> loading text that only shows after 250 ms; all off under reduced motion.
> **Smoothness:** Activity, Review and Backlinks keep their content while they
> refresh, an unread note no longer flashes "no content yet", and a save's own
> live event no longer raises "File changed on disk" (`pendingSaveRef` in
> `App.tsx`). **Graph:** the layout spreads out and is fitted to the canvas
> instead of pinned to its edges, zooms around the centre, and uses a portrait
> canvas on phones. **Phones:** tabs stay on one scrolling row, and a
> search button sits in the sidebar at every size. `--topbar-height` drives the
> drawer and pane heights, so the two-row top bar below 720px sets it too. Tests: `liveRefresh`,
> `graphLayout`, `App`, `GlobalLayout`, plus a real-Chromium phone check in
> `npm run test:browser`.

> **HTML preview canvas isolation & Light/Dark toggle.** Preview and gallery
> iframes now pin `color-scheme: light` on their `Canvas` backdrop instead of
> inheriting the app's dark `:root` scheme, so HTML documents never inherit a
> dark background or flash dark while loading — authors don't need dark-mode
> CSS just to stay readable inside dark fsbrain. Documents that explicitly style
> themselves dark keep their own colours; dual-scheme documents (`color-scheme:
light dark`, `prefers-color-scheme`, `light-dark()`) default to Light and show
> a **Light / Dark** segmented control in `HtmlPreviewPane` (`html/sandbox.ts`
> `hasAdaptiveColorScheme` + `colorScheme` option, `html/usePrefersDark.ts`).
> The empty sandbox and frame CSP are unchanged. Tests: `sandbox.test.ts`,
> `HtmlPreviewPane.test.tsx`, and `browser/htmlSandbox.browser.test.ts`.

> **HTML previews use the room they have** (#128). An HTML document gets the full
> viewer width (no 1100px cap) and a two-line caption, so the frame is larger on
> every screen. Width presets that don't fit are scaled down instead of cropped;
> the document still lays out at 1280 / 768 / 390px. A line above the frame says
> when the document relies on scripts or web files the preview blocks
> (`html/blocked.ts`), instead of leaving a blank page unexplained. A document
> with no styling of its own gets default typography, never colours
> (`html/readerStyle.ts`), in the preview, gallery and Review tab alike. The empty
> sandbox and the frame CSP are unchanged. Tests: `blocked.test.ts`,
> `readerStyle.test.ts`, `HtmlPreviewPane.test.tsx`, and the width and
> typography cases in `browser/htmlSandbox.browser.test.ts`.

> **Security check: API lockdown, dependency upgrades, lockfile** (#132). The API has no
> login by default and used to listen on every interface. It now binds to `127.0.0.1` unless
> `HOST` is set, and `apps/api/src/requestGuard.ts` answers `403` to unknown
> `Host` headers (DNS rebinding) and to requests from other sites (CSRF).
> `FSBRAIN_ALLOWED_HOSTS` opts hostnames in. The Vite dev proxy keeps the
> browser's `Host` so the guard can compare it with `Origin`. Upgraded for open
> advisories: `vitest` 5, `zod` 4, `react-router-dom` 7, `jsdom` 31, `katex` 0.19,
> `mermaid` 13. The root `overrides` entry holds the `katex` used by
> `remark-math` / `rehype-katex` at the patched version; drop it once they ask
> for `katex` ≥ 0.18.2 themselves. `package-lock.json` is now tracked and CI runs
> `npm ci`. Tests: `apps/api` `__tests__/requestGuard.test.ts`.

> **Optional SPIFFE auth** (#116). [Shared-vault auth](distributed-auth.md) supports
> JWT-SVIDs and mTLS with per-request access rules. Unmatched identities
> default to no access. Verified workloads retain their full audit identity
> and cannot resolve proposals, including admins. Disabling loopback requires
> a reachable admin rule and a verification source. The settings dialog
> preserves drafts across toggles. Embedded MCP ignores proxy credentials.
> CI builds before testing and requires the built stdio entry point, which
> loads `undici` externally. The stdio tests cover direct and symlinked
> launch, shutdown on stdin EOF and a real mTLS write to a temporary vault.
> **Review hardening:** the loopback exemption also requires a loopback `Host`
> and `Origin` (`isLocalOwnerRequest`, against DNS rebinding); an `auth.json`
> that exists but can't be used fails closed and is logged; open `/api/events`
> streams are re-authorized before every frame; settings changes write an
> `auth_update` audit entry and publish `auth_updated`; `isAgentActor`
> (`@repo/shared`) gives `spiffe://` actors the agent badge in Activity; PEM
> bundles may carry comments and `Bag Attributes`, but not truncated blocks;
> `think?synthesize=1` needs `readwrite`, and read-only identities don't write
> to the question log. The MCP server pins `undici` to 7.x: it is imported at
> startup in every mode, and 8.x crashes on Node 22.0–22.14 even with auth off.
> The built server's mTLS write was checked on Node 22.0, 22.14, 24 and 26.
> The API answers a malformed URL with `400` and survives clients that disconnect
> mid-body; either used to end the process.
> Tests: `clientAuth.test.ts`, `mtls.test.ts` (`apps/mcp`),
> `routes/auth.test.ts`, `authStore.test.ts`,
> `spiffeAuth.test.ts` (`apps/api`), `ActivityPanel.test.tsx` (`apps/web`).

> **Small-screen sidebar + top bar.** At widths up to 900px the menu button that
> opens the file drawer is visible again. An unconditional `display: none` sat
> after the 900px media query in `apps/web/src/styles.css` and won by source
> order; it now sits at the start of the _Responsive_ section. It must stay after
> `.icon-btn` (or the button shows on desktop) and before that query. At widths
> up to 720px the top bar uses two rows (menu, logo, Vault access, Settings, Save / breadcrumb,
> live and save status), so they no longer overlap, and long breadcrumbs are cut
> with an ellipsis. Nothing changes above 900px. CSS only. Checked by hand in
> Chromium; no automated test covers it.

> **Standalone favicon** (#126). Browser tabs now use a square
> `apps/web/public/favicon.svg`: only the two-tone brain from the logo, redrawn
> to stay recognizable at 16 × 16 on light and dark tab bars. The app header
> uses the same mark beside the name; the full `logo.svg` stays in the README.

> **HTML documents + contextual tab accents** (#112). `.html` / `.htm` files
> sit beside markdown as a presentation format. One extension→format map (`@repo/shared`
> `documents.ts` — `documentFormatForPath`, `mimeTypeForFormat`) drives the API,
> MCP, and web. **API:** `GET /api/tree` lists HTML with `FileNode.format`
> (`markdown` | `html`); `GET /api/file` reads it verbatim through the new
> `resolveDocumentPath` (same normalisation, root confinement, and hidden-path
> rules as markdown) and every read now carries `format` + `mimeType` (HTML never
> gets an `id`). Block reads and `PATCH /api/file` reject HTML with `400`.
> Markdown notes can link to HTML (H5). Only Markdown supplies outgoing links,
> note IDs, skills and feedback. H3 adds extracted HTML text to retrieval.
> The watcher emits HTML events, so out-of-band edits refresh the open preview. **MCP:** new `list_documents` (28th tool) returns
> `{ documents: [{ path, format, mimeType }] }`; `list_notes` output is unchanged
> (markdown only); `read_note` reads HTML verbatim. **Web:** HTML renders in an
> `<iframe sandbox="" srcdoc>` (opaque origin; no scripts, forms, popups,
> navigation) whose document starts with a no-network CSP; a light, pure
> sanitiser (`apps/web/src/html/sandbox.ts` — `buildSandboxedSrcdoc`, also
> recursing into `<template>` content) strips scripts/handlers/`<link>`/`<base>`/
> `meta http-equiv`/`javascript:` URLs, drops SVG animation (SMIL `set` /
> `animate*`) that would rewrite a link's `href` / `target` after pinning, and
> retargets links so a click can't navigate the frame. `HtmlPreviewPane` adds a
> read-only Source view and a raw-source fallback; Split/Edit stay visible but `aria-disabled` with a
> Read-only chip. The tree shows an HTML icon and badge. The top bar reads
> Read-only. **Tabs:** WAI-ARIA tabs with
> manual activation (roving tabindex, arrows/Home/End, Enter/Space,
> `tabpanel`), and each `data-tab` maps to an application-owned `--color-tab-*`
> accent (both themes, ≥ 3:1 on the tab bar, pairwise distinct — enforced by
> `tabAccents.test.ts`), spent only on the active indicator; declared in
> `PRODUCT.md`. **Browser proof:** `npm run test:browser` (Playwright 1.63.0,
> real Chromium; in CI after `npm test`) shows a previewed document can't run
> scripts, reach app state/storage/cookies/APIs, submit forms, open popups,
> navigate the app, or make any request — with and without the sanitiser — and
> that styled reports keep their own design, swap cleanly, and never leak styles,
> in light and dark. Tests: `apps/api` `__tests__/documents.test.ts`,
> `routes/htmlDocuments.test.ts`, path-resolver/repository/watcher cases; `apps/mcp`
> fresh-clone e2e; `apps/web` `sandbox.test.ts`, `HtmlPreviewPane.test.tsx`,
> `FileViewerTabs.test.tsx`, `tabAccents.test.ts`, App/GlobalLayout cases, and
> `browser/htmlSandbox.browser.test.ts`.

> **2026-12-18.** **Removed the RocketReach prospect-research integration.**
> It was the only thing in the `integrations` layer, so the whole layer went with
> it: the `/api/integrations/*` routes, the RocketReach HTTPS client, and the
> `.fsbrain/integrations.json` settings store (`apps/api`); the opt-in
> `rocketreach_*` MCP tools and their startup probe (`apps/mcp`);
> `integrations.ts` (`@repo/shared`); and the web RocketReach settings panel.
> The Settings dialog now renders the OpenRouter (AI formatting) panel directly,
> with no tab bar. The 27 core MCP tools at the time and the outreach feedback loop
> (`run_feedback`) were unchanged. Vaults that had RocketReach enabled keep a
> leftover `.fsbrain/integrations.json` holding the API key in plain text
> (owner-only permissions). Nothing reads or deletes it any more, so remove it by
> hand. Any generated `prospects/*.md` notes are user data and stay in place.

> **README UI tour + project status** (docs only, no code
> change). The README opens with an animated SVG walkthrough of the web UI
> (`docs/assets/ui-tour.svg`: Preview → ⌘K hybrid search → Graph → approving a
> proposal in Review → live Activity). It is plain shapes plus CSS keyframes with
> no script, so it animates inside GitHub's `<img>`. A separate inline animation
> (`docs/assets/html-preview.svg`) shows the [June deliveries report](skills/html-report.md)
> switching from Fit to Phone 390 and back. Below the two demos is a click-to-expand
> gallery of real screenshots (`docs/assets/screenshots/*.jpg`, taken from
> `npm run dev:web` on a sample vault) and a **Project status** table that
> summarizes this file (shipped / opt-in / Phase 1 / not built, plus what's next).
> The stale README roadmap entry that still listed real embeddings as unbuilt is
> gone, and the clone URL now points at `andylow92/file-system-brain-mcp`.

> **Embedding retrieval eval.** The embedding engine now has a
> regression harness, closing the last open piece of #13. It runs in two layers.
> **(1) Deterministic, offline (always runs in `npm test`).** A real embedding
> model can't run in CI (network, key, cost, non-determinism), and a token-overlap
> eval would prove nothing about _semantic_ retrieval — so a controlled
> **concept-embedder** test double (`__tests__/fixtures/embeddingEval.ts` —
> `conceptEmbed`, a curated synonym lexicon projected onto concept axes via the
> shared `tokenize`) drives the **real** embedding engine over a fixture where
> each query shares a _concept_ but **zero tokens** with its expected note. This
> pins the engine's pipeline (chunk → embed → cosine → dedupe → recall/MRR) and
> proves the semantic-over-lexical win deterministically: embeddings retrieve
> every case (recall 1, MRR 1) while TF-IDF, a bag-of-words ranker, retrieves
> **none** (recall 0) — which also guards that the engine really is
> embedding-based rather than silently falling through to lexical. **(2)
> Provider-gated live (opt-in).** When `FSBRAIN_EMBEDDINGS` is on with a key, the
> golden `retrievalCorpus` fixture runs against a real `/api/semantic-search`
> through a live server and asserts a recall floor; `describe.skip` in CI, where no
> key is configured. Both reuse the pure `@repo/shared` metric helpers
> (`scoreEvalCase` / `summarizeEval` / `formatEvalReport`) from #20. Tests:
> `apps/api` `__tests__/embeddingEval.test.ts`.

> **Persisted embedding index.** The opt-in embedding engine
> now **survives restarts** instead of re-embedding the whole vault on every
> boot. Chunk vectors are cached content-addressed (sha-256 of the chunk's
> embeddable text → vector) and persisted to `<CONTENT_ROOT>/.fsbrain/embeddings.json`
> beside the audit / question logs. On startup the engine seeds its in-memory
> cache from that file, so a reboot re-embeds **only chunks whose text changed**;
> keying by content (not path) means a moved or renamed note keeps its vectors.
> The file records the embedding `model`, and loading under a different model
> discards everything (the vector spaces are incompatible) rather than mixing
> them — the clean invalidation path when you switch models. Writes are **atomic**
> (temp file + rename) and the store is **pruned to the live corpus** on each
> save, so it can't grow unbounded or leave a torn file. Everything stays
> **best-effort**: a missing / corrupt / wrong-model / wrong-version file loads as
> empty, and a save failure just means a colder cache next boot — never a failed
> build. Pure fs I/O in `apps/api/src/embeddings/vectorStore.ts` (`VectorStore`,
> `createFileVectorStore`), wired through `resolveRetrievalEngine(contentRoot)` →
> `createEmbeddingsEngine(embed, { store, model })`; the `VaultIndex` gains a
> `contentRoot` option and the server passes it. TF-IDF (the default) is
> unaffected — it has no vectors to persist. Tests: `apps/api`
> `__tests__/vectorStore.test.ts` (round-trip, model-mismatch discard, corrupt /
> malformed tolerance, atomic overwrite) + persistence cases in
> `__tests__/retrievalEngine.test.ts` (seed-avoids-re-embed across engine
> instances, model-change re-embed, no-op-rebuild skips the write, store-throws
> never fails a build).

> **Real embeddings** (backlog #13) — an **opt-in** vector
> engine behind the existing `documents → ranked` seam, with TF-IDF staying the
> offline default. A new retrieval-engine abstraction
> (`apps/api/src/index/retrievalEngine.ts`) has two interchangeable
> implementations: `tfidf` (wraps the offline ranker verbatim) and `embeddings`
> (chunks the corpus with the _same_ chunker, embeds each chunk via an
> OpenAI-compatible `/v1/embeddings` provider, ranks by dense cosine). Both
> return identical `SemanticHit` / `RankedChunk` shapes, so **nothing downstream
> of the `VaultIndex` changes** — `semantic_search`, `hybrid_search`, `think`, and
> `get_context` all just get better recall on synonyms/paraphrase when it's on.
> **The toggle is a single env var**, `FSBRAIN_EMBEDDINGS` (off by default); it
> also needs `EMBEDDINGS_API_KEY` (falls back to `OPENROUTER_API_KEY`), with
> optional `EMBEDDINGS_MODEL` / `EMBEDDINGS_URL` / `EMBEDDINGS_BATCH_SIZE`
> overrides. A **resilient wrapper** falls back to TF-IDF if the provider can't
> build the index (bad key / no network) and returns no semantic hits (never
> throws) on a transient per-query embed failure — so lexical + hybrid search,
> which fuse the untouched full-text engine, always keep working, and "off" is
> always a working search. Cost is bounded by a **chunk-text → vector cache**
> (a single-note edit only re-embeds that note's changed chunks; pruned to the
> live corpus each rebuild) and a bounded **query → vector cache**. The dense
> ranking math is a pure, offline helper in `@repo/shared` (`embeddings.ts` —
> `cosineDense`, `chunkDocuments`, `queryEmbeddingIndex`); the only I/O is a tiny
> `fetch` client (`apps/api/src/embeddings/`) mirroring `think`'s OpenRouter
> wiring. Persisting the index across restarts remains the documented follow-on.
> Tests: `apps/api` `__tests__/embeddings.test.ts` (pure cosine/rank/projection)
> and `__tests__/retrievalEngine.test.ts` (mock embedder: on/off toggle, config
> gating + `OPENROUTER_API_KEY` fallback, embedding-vs-lexical ranking, cache
> reuse, build- and query-level fallback); the pre-existing retrieval-eval,
> semantic, hybrid, and context suites still pass through the refactored
> `VaultIndex` unchanged.

> **Mermaid diagrams** (backlog #14) — a fenced
> ` ```mermaid ` block now renders as an SVG diagram in the preview. The
> preview's `pre` renderer routes a `language === 'mermaid'` fence to a new
> `MermaidDiagram` component instead of the highlight.js code block. Mermaid is
> **dynamically imported** on first use (memoized module-level load +
> `initialize`), so the ~600 KB library is code-split out of the main/preview
> bundles and only fetched by notes that actually contain a diagram — the build
> confirms mermaid lands in its own lazy chunks, not `index-*.js`. Theme follows
> `prefers-color-scheme`; `securityLevel: 'strict'` sanitizes the (possibly
> agent-authored) source; while it loads and on a render error the raw source is
> shown in a `<pre>`, so a diagram never blanks the preview. Client-only, no
> runtime network. Tests: `apps/web`
> `__tests__/MarkdownPreviewPane.mermaid.test.tsx` (routing, SVG injection, error
> fallback, non-mermaid fence still highlighting). With this, both renderer
> follow-ups are closed. (Real embeddings (#13) have since shipped opt-in — see
> their entry above.)

> **Schema packs / typed page types** (backlog #19), the last
> open item in the gbrain-inspired "Brain ideas" sequence. A pure helper in
> `@repo/shared` (`schema.ts` — `DEFAULT_SCHEMA_PACK`, `getPageType`,
> `validateVault`) defines a compact vocabulary of canonical note `type:` values
> (person, meeting, project, idea…), each with a colour and the typed
> **frontmatter** relations it may declare (`meeting.attendees → person`, etc.).
> It powers three things off metadata the vault already stores: **(1) graph
> colouring** — `buildGraph` attaches each note's declared `type` to its node and
> the Graph view tints by it (schema colour wins over first-tag colour); **(2)
> validation** — `scanVault` gains an opt-in `schemaPack` option that emits a
> report-only `schema` maintenance finding per violation (unknown `type:`, a
> relation the type can't declare, or a relation pointing at the wrong kind of
> note), surfaced in the Maintenance panel and `run_maintenance` for human review
> (no auto-edit); **(3) discovery** — `GET /api/schema` + the `schema_pack` MCP
> tool (26th) expose the pack so an agent authors well-typed notes. All pure,
> deterministic, offline (no model/network/key); no new write path — validation
> rides the existing proposal/maintenance plumbing. **Retrieval boosting on the
> same metadata is the documented follow-on, intentionally not wired yet.** Tests:
> `apps/api` `__tests__/schema.test.ts` (pure) + `routes/schema.test.ts`
> (endpoint + finding), plus node-type cases in `__tests__/graph.test.ts` and
> schema cases in `__tests__/maintenance.test.ts`.

> Two more self-improvement loops from
> [`improvement-ideas.md`](improvement-ideas.md) (#2, #5), both pure/offline/
> deterministic and human-gated. **(1) Review-queue learning.** Every filed
> proposal now carries a `category` (`maintenance:<kind>`, `feedback:<channel>`;
> ad-hoc ones fall back to `actor:action`). A pure helper in `@repo/shared`
> (`proposalStats.ts` — `summarizeOutcomes`, `recommendThreshold`) tallies
> per-category approve/reject rates and derives **bounded, sample-floor-guarded**
> threshold nudges. `GET /api/proposals/stats` + the `proposal_stats` MCP tool
> (25th) return `{ categories, recommendations }`; `runMaintenanceScan`
> **self-tunes** its duplicate-detection cosine from the `maintenance:duplicate`
> history (raise when rejected, lower when approved), echoed as `tuning`.
> **(2) Freshness scoring.** `scanVault` gains a `stale` finding — a load-bearing
> note (≥ 3 inbound `[[wikilinks]]`) unchanged for > 90 days, surfaced report-only
> for an "is this still accurate?" review. Opt-in via new `now` + `modifiedAt`
> options (the API derives mtimes via `fs.stat`); omit `now` and every prior
> caller is unchanged. Reads aren't logged, so inbound-citation count is the
> deterministic stand-in for retrieval frequency. Resolution stays human-only
> throughout. Covered by `apps/api` `__tests__/proposalStats.test.ts` and
> `routes/proposalStats.test.ts`, plus freshness cases in
> `__tests__/maintenance.test.ts` and an `utimes`-aged case in
> `routes/maintenance.test.ts`.

> The vault now runs an **outreach feedback loop** — it learns
> from human review of its own drafts. A note with frontmatter `type: feedback`
> links an agent `draftPath` to the approved `finalPath` for a `channel`
> (`x` / `linkedin` / `email`), optionally with a `targetPath` playbook and a
> free-text `reviewReason`. A pure helper in `@repo/shared` (`feedback.ts` —
> `scanFeedback`, `parseFeedbackPairing`, `diffDraftFinal`) distills the
> draft→final **diff** (words trimmed, phrases removed/added, the reason) into a
> deterministic lesson and suggests growing the playbook (default
> `feedback/<channel>.md`, created as a `type: skill` note). `GET /api/feedback`
> previews; `POST /api/feedback/scan` (and the 24th MCP tool, `run_feedback`)
> files each lesson as a proposal attributed to a distinct `agent:feedback-loop`
> actor, returning `{ findings, proposalsFiled }`. **Idempotent** — it dedupes
> against pending _and_ rejected proposals, and a per-pair marker keeps an
> approved lesson from re-filing; an `update` carries the target's `baseEtag`. No
> draft is ever posted or sent, and the lesson is a mechanical summary rather than
> an LLM-written rule (on-demand by default, optional `FEEDBACK_INTERVAL_MS`
> timer). The third self-improvement loop after skill notes and the question log.
> Covered by `apps/api` `__tests__/feedback.test.ts` (pure: pairing parse, diff,
> create/update/missing/no-change/already-learned, multi-channel ordering) and
> `routes/feedback.test.ts` (endpoint: preview vs file, attribution, idempotent
> re-scan, x/linkedin/email); the MCP smoke + fresh-clone tests assert the
> 25-tool surface.

> The vault now keeps a **question log** — it learns what it
> gets asked but cannot answer (the second self-improvement loop from
> [`improvement-ideas.md`](improvement-ideas.md), #3). Every `GET /api/think`
> query is persisted with its offline gap signal (`weakCoverage` +
> `uncoveredTerms`, attributed via `X-Actor`; the MCP `think` tool now sends its
> actor) to `CONTENT_ROOT/.fsbrain/questions.jsonl`, beside the audit log — a
> `QuestionLog` store mirroring `AuditLog`. Logging is **best-effort**: a log
> failure never fails the answer. A pure helper in `@repo/shared`
> (`questions.ts` — `findKnowledgeGaps`, `QuestionEntry`, `KnowledgeGap`)
> distills the log into **recurring knowledge gaps**: terms left uncovered by ≥
> `minCount` questions (default 2; repeats of the same question count — asking
> twice is demand), sorted by frequency with de-duplicated example queries.
> `GET /api/questions?limit&minCount` (and the 23rd MCP tool,
> `recent_questions`) returns `{ entries, gaps }` — entries newest-first, gaps
> computed over the whole log regardless of the page size. The tool description
> closes the loop: a recurring gap is a demand-driven prompt to `propose_edit` a
> note that fills it (human-approved, as always). Covered by `apps/api`
> `__tests__/questions.test.ts` (pure: grouping, repeat-demand, per-entry term
> dedupe, minCount/sort, example cap, empty log) and `routes/questions.test.ts`
> (endpoint: persistence + actor attribution, gap distillation, limit vs.
> whole-log recurrence); the MCP smoke + fresh-clone tests assert the 23-tool
> surface.

> The vault now has **skill notes** — procedural memory the
> agent grows itself (the first self-improvement loop from
> [`improvement-ideas.md`](improvement-ideas.md)). A note whose frontmatter
> declares `type: skill` (plus optional `name:` / `description:`) is a reusable
> playbook: goal, steps, gotchas. A pure helper in `@repo/shared` (`skills.ts`
> — `parseSkill`, `listSkills`, `SkillSummary`) recognizes and summarizes them
> (name falls back to the first heading then the filename; description to the
> first body paragraph line). `GET /api/skills?q=...` (and the 22nd MCP tool,
> `list_skills`, with an optional `query` filter) lists them from the cached
> `VaultIndex`. Deliberately **no new write path**: reading a skill is
> `read_note`, and contributing one is a `propose_edit` the human approves in
> the Review tab — the tool description nudges the agent to check for a skill
> before a non-trivial task and to distill a new one after learning a reusable
> procedure, so the playbook library grows from real work, with review.
> Covered by `apps/api` `__tests__/skills.test.ts` (pure: type marker,
> fallbacks, filtering) and `routes/skills.test.ts` (endpoint: skill-only
> listing, `q` filter, no-stale-after-write); the fresh-clone MCP test asserts
> the 22-tool surface.

> The vault now runs a **dream-cycle maintenance** scan that
> finds hygiene problems and files each actionable one as a **proposal** the
> human approves in the Review tab — reusing the `ProposalStore` + `EventBus` we
> already ship, no new subsystem. A pure, deterministic helper in `@repo/shared`
> (`maintenance.ts` — `scanVault`, `MaintenanceFinding`) detects, **fully
> offline** (no model, no API key): **broken links** (a `[[wikilink]]` resolving
> to no note → suggest a `create` stub of the missing target), **orphans** (a
> note with no inbound/outbound _resolved_ links → report-only, no auto-edit),
> and **near-duplicates** (a pair of notes whose note-level TF-IDF cosine ≥ a
> threshold → suggest an `update` that appends a conservative
> `> See also [[other]]` cross-link, never a merge). Each suggestion is a safe,
> reversible `{ action, path, content?, note }` that maps 1:1 onto a proposal.
> `GET /api/maintenance` is a dry preview (scan the cached `VaultIndex`, file
> nothing); `POST /api/maintenance/scan` (and the `run_maintenance` MCP tool —
> see below) files each suggestion as a proposal attributed to a distinct
> `agent:maintenance` actor and returns `{ findings, proposalsFiled }`. It
> **dedupes against pending _and_ rejected proposals** (match on action+path) so
> re-running is idempotent — it never spams the Review queue nor re-surfaces a fix
> the human already declined. An `update` suggestion (the duplicate cross-link,
> whose content is a full-note snapshot) is filed with the target's current
> `baseEtag`, so approving it after the note changed `409`s instead of clobbering
> the edit. Scheduling is on-demand by
> default; an optional `MAINTENANCE_INTERVAL_MS` timer in `createServer` runs it
> periodically when set. **Resolution stays human-only** — there is no agent
> approval path. A light **Maintenance** action sits atop the web Review tab (run
> a scan, see findings grouped by kind; filed fixes appear as proposals just
> below). Contradiction detection is intentionally **out of scope for v1** (it
> needs an LLM, which breaks the offline guarantee) and is left as a follow-up
> behind the same server-side `OPENROUTER_API_KEY` gate as `think`'s synthesis.
> Covered by `apps/api` `__tests__/maintenance.test.ts` (pure: each finding kind,
> threshold boundary, clean vault → [], determinism, empty corpus) and
> `routes/maintenance.test.ts` (dry preview files nothing, scan files as
> `agent:maintenance`, idempotent re-run, duplicate cross-link); the fresh-clone
> MCP test now asserts the 21-tool surface and exercises `run_maintenance`. This
> is the third gbrain-inspired enhancement (item #17; see _Next up_).

> The vault now has a **`think`** brain layer: "search gives
> raw pages, the brain gives the answer." `GET /api/think` (and the 20th MCP tool,
> `think`) runs **hybrid retrieval** (fuse lexical + semantic by RRF so neither
> exact-keyword nor conceptual matches are missed), assembles a token-budgeted
> context bundle from the fused passages, and returns a **grounded answer kit**:
> numbered **citations** (`[1]`, `[2]`…) mapped to each source passage (path +
> heading + `^block` anchor when present), the passages themselves, and a
> deterministic, **offline gap analysis** — `weakCoverage` (the best match score
> fell below a threshold, or nothing matched) plus `uncoveredTerms` ("what the
> vault doesn't yet cover"), computed from retrieval scores + stem-aware term
> coverage with **no model**. The kit-shaping is a pure, dependency-free helper in
> `@repo/shared` (`think.ts` — `assembleAnswerKit`, `AnswerKit`). The endpoint
> stays **fully offline by default**: the agent calling the MCP tool is itself the
> LLM and composes the final cited answer from the kit. Only when an OpenRouter
> key is configured **server-side** (`OPENROUTER_API_KEY`, mirroring the web
> app's wiring) _and_ the request opts in (`?synthesize=1`) does it also include a
> synthesized prose `answer` that cites the numbered sources — and a synthesis
> failure never fails the offline kit. Covered by `apps/api` `__tests__/think.test.ts`
> (pure: multi-citation mapping, weak-coverage flag, stem-aware uncovered-term
> detection, empty corpus) and `routes/think.test.ts` (endpoint: 422 on empty
> `q`, grounded citations, gap reporting, focus-note neighbors, offline gate); the
> fresh-clone + smoke MCP tests now assert the 20-tool surface and exercise
> `think`. This is the second gbrain-inspired enhancement (item #16; see _Next up_).

> Retrieval is now **hybrid**. The two engines that already
> existed — lexical full-text (`search.ts`, exact keyword/filename) and semantic
> TF-IDF cosine (`semantic.ts`, relevance) — are fused by **Reciprocal Rank
> Fusion** so a note found by either, or modestly by both, ranks well. The fusion
> is a pure, dependency-free, deterministic helper in `@repo/shared`
> (`hybrid.ts` — `reciprocalRankFusion`, `HybridHit`); it combines lists by rank
> position, so the engines' non-comparable scores never need normalizing. A new
> `GET /api/hybrid-search` (and the 19th MCP tool, `hybrid_search`) returns
> `HybridHit[]` (`path`, `name`, `score`, `snippet`, `heading?`, `line`, `tags`,
> `sources: ("text"|"semantic")[]`), reading both engines through the cached
> `VaultIndex` (no extra vault re-read) and preferring the exact lexical line as
> the display snippet. The web Ctrl/Cmd-K switcher gains a **Hybrid** mode
> alongside Text|Semantic. Stays fully local/offline — no model or API key.
> Covered by `apps/api` `hybrid.test.ts` (pure RRF: multi-list reward, weights,
> tie-break determinism, deduped ranks) and `routes/hybridSearch.test.ts`
> (endpoint: keyword+semantic fusion, semantic-only tags, limit, no-stale-after-
> write); the fresh-clone + smoke MCP tests now assert the 19-tool surface and
> exercise `hybrid_search`. This is the first of the gbrain-inspired enhancements
> (see _Next up_).

> The vault's `[[wikilink]]` **knowledge graph** is now
> visible to the human and traversable by agents — the last human-facing item on
> the roadmap, so the planned roadmap is **complete**. A pure builder in
> `@repo/shared` (`graph.ts` — `buildGraph`) turns the note corpus into
> `GraphData` (`{ nodes: { id, label, tags, unresolved? }, edges: { source,
target, type? } }`) using the same link extraction (`extractWikilinks` +
> `resolveWikilink`) that backs `/api/backlinks`, so the graph and backlinks can
> never disagree. Unresolved link targets become distinct placeholder nodes
> (`unresolved: true`); the typed relation from `[[Target|rel:type]]` rides on
> the edge. `GET /api/graph` (and the 18th MCP tool, `get_graph`) serves it from
> the cached `VaultIndex` (no per-call vault re-read; `.fsbrain/` excluded). In
> the web UI a new **Graph** tab renders a dependency-free, force-directed SVG
> (`apps/web` `KnowledgeGraph`, lazy-loaded; layout in `graphLayout.ts`): click a
> node to open the note, hover to highlight its neighbors, unresolved nodes are
> styled distinctly, with pan/zoom — and it live-refreshes (debounced) off the
> existing `/api/events` stream. Covered by `apps/api` `graph.test.ts` (pure
> builder) + `routes/graph.test.ts` (endpoint, unresolved placeholder, no-stale-
> after-write) and `apps/web` `GraphView.test.tsx` (renders nodes, click opens).

> The vault is now a first-class **RAG source** for agents.
> An in-memory `VaultIndex` (`apps/api/src/index/vaultIndex.ts`) chunks every
> note and computes the IDF + per-chunk TF-IDF vectors **once**, reusing them
> across queries instead of re-reading the whole vault per request. It
> subscribes to the live-layer `EventBus`, so any create/update/move/delete
> (API or out-of-band) invalidates it and the next query rebuilds from disk —
> reusing the cached content of unchanged notes — and never serves stale results
> after a write. Both `/api/search` and `/api/semantic-search` read through it
> (ranking unchanged). A new **context-bundle** endpoint `GET /api/context`
> (and the `get_context` MCP tool) assembles a token-budgeted bundle: the top
> query-ranked passages (`kind:"match"`) plus — when a `path` focus note is
> given — that note and its backlinks (`kind:"neighbor"`), de-duped and packed
> to a token budget (`ceil(chars/4)`, no tokenizer). Stays fully local/offline;
> the bundle-shaping is pure + tested in `@repo/shared` (`context.ts`) and the
> ranking engine stays swappable for real embeddings behind the same
> `documents → ranked` contract.

> The web UI now reflects vault changes **the instant they
> happen**. An in-process `EventBus` (`apps/api/src/events/`) receives a
> `VaultEvent` from every mutating handler — published right beside the audit
> write so the stream and the audit log never diverge — and a recursive
> `fs.watch` watcher publishes `source:'watch'` events for out-of-band edits
> (a direct file edit, `git`, another process), ignoring `.fsbrain/` and
> non-`.md` churn and de-duping against API writes. `GET /api/events` streams
> these over Server-Sent Events; the web `useVaultEvents` hook subscribes and
> surgically refreshes the tree, the open file (preserving unsaved drafts —
> showing a non-destructive "changed on disk" prompt instead of clobbering),
> the Activity feed, and the Review badge, with a live/reconnecting indicator.
> The MCP server's embedded API starts the bus + watcher too, so an agent's
> writes surface to a watching human live.

> The project is now **clone-and-run testable** for an
> agent. `npm run start:agent` launches the self-contained `fsbrain-mcp` —
> when `API_BASE_URL` is unset it starts the storage API in-process on
> `127.0.0.1` (ephemeral port), auto-creates `CONTENT_ROOT` (default
> `~/.fsbrain/vault`), seeds a `welcome.md` on an empty vault, prints a
> one-line readiness banner to stderr, and bundles to a runnable
> `dist/server.js` (npm bin `fsbrain-mcp`). Copy-paste host configs for
> OpenClaw / Claude Desktop / Claude Code / Cursor live in
> [`CONNECT.md`](CONNECT.md). The guarantee is enforced by an automated
> fresh-clone e2e test (`apps/mcp/src/__tests__/freshClone.test.ts`) that
> spawns the bin as a real stdio child against a temp vault, drives it via
> the MCP SDK client, and asserts writes land both on disk and in the audit
> log — runs in `npm test`.
>
> **Heads-up for existing local setups.** The default `CONTENT_ROOT` moved
> from `<cwd>/content` to `~/.fsbrain/vault`. Existing `./content` notes
> aren't deleted, but `npm run dev:api` / `dev:web` without `CONTENT_ROOT`
> set will now read the new path. Set `CONTENT_ROOT=./content` (e.g. in
> `apps/api/.env` or your shell) to keep the old location.

> The MCP server is now a **single-command launcher**: when
> `API_BASE_URL` is unset it starts the storage API in-process on `127.0.0.1`
> (ephemeral port), auto-creates `CONTENT_ROOT` (now defaulting to
> `~/.fsbrain/vault`), seeds a `welcome.md` when launched against an empty
> vault, and bundles to a runnable `dist/server.js` (npm bin `fsbrain-mcp`).
> This is what OpenClaw / Claude Desktop spawn — see
> [`apps/mcp/README.md`](../apps/mcp/README.md) for the copy-paste config.
>
> **Heads-up for existing local setups.** The default `CONTENT_ROOT` moved
> from `<cwd>/content` to `~/.fsbrain/vault`. Existing `./content` notes
> aren't deleted, but `npm run dev:api` / `dev:web` without `CONTENT_ROOT`
> set will now read the new path. Set `CONTENT_ROOT=./content` (e.g. in
> `apps/api/.env` or your shell) to keep the old location.

---

## H5 — Wikilinks to HTML reports

Markdown links such as `[[reports/q3.html|Results]]` open the isolated preview
with Backlinks. HTML requires an explicit `.html` or `.htm` extension. Only
linked reports appear in the graph, as square leaves with `format: 'html'`.
Graph and maintenance use HTML paths from the cached index without parsing
their contents. Maintenance flags missing HTML targets without proposing stubs.
As with Markdown, a rename refreshes resolution and leaves link text unchanged.

Coverage includes `markdown.test.ts`, `graph.test.ts`, `maintenance.test.ts`,
`htmlDocuments.test.ts`, `App.test.tsx`, `GraphView.test.tsx` and
`htmlSandbox.browser.test.ts`.

## H3 — Searchable HTML reports

`VaultIndex.getSearchDocuments()` includes HTML titles, headings and text extracted
by `packages/shared/src/htmlText.ts`. HTML events invalidate the cache. TF-IDF and
opt-in embeddings use the same sections. Text, semantic and hybrid hits,
context items and `think` citations carry `format`. HTML citations have no block
anchor. The quick-switcher labels HTML hits and opens them through the existing
viewer. `getDocuments()` keeps Markdown-only consumers separate.

Coverage includes `htmlText.test.ts`, `htmlDocuments.test.ts`,
`retrievalEngine.test.ts`, the extended golden retrieval fixture and `App.test.tsx`.

## H2 — HTML writes and review

The API and MCP support creating, replacing, moving, renaming, and deleting
`.html` and `.htm` documents. Writes retain actor attribution, audit entries,
live events, and optional etag checks. Moves preserve format. HTML source over
5 MiB of UTF-8 returns 413 on direct writes, proposal filing, and approval.
Human approval checks `baseEtag` on updates and deletes. Prefer `propose_edit`
for human-facing reports. Review shows sandboxed previews with the source
comparison. The tree supports drag, rename, and delete. The viewer stays read-only.

Coverage includes `htmlDocuments.test.ts`, `events.test.ts`, `freshClone.test.ts`,
`GlobalLayout.test.tsx`, `ReviewPanel.test.tsx`, and `htmlSandbox.browser.test.ts`.

## 1. Vision

A **local-first markdown workspace** that doubles as a **shared brain**:

- **For humans** — navigate like a GitHub repo, edit like a modern docs tool,
  with files stored as plain `.md` (never locked in a database).
- **For agents** — a machine-readable substrate agents can read, search, link,
  and write, where **every agent action stays visible to the human**.

We are closing two gaps in parallel: _Obsidian-for-humans_ (linking, search,
real rendering) and _agent-brain_ (machine API, retrieval, provenance).

---

## 2. Architecture map

```
apps/web (React + Vite)
  GlobalLayout, FileTreeSidebar        top bar, file tree and actions, toasts; a drawer up to 900px
  FileViewerTabs                       Preview | Source (HTML) | Split | Edit | Activity | Review | Graph
  MarkdownPreviewPane, markdown/       GFM, math, highlight, Mermaid, wikilinks, ^block anchors
  HtmlPreviewPane, html/               sandboxed iframe, width presets, vault assets, blocked-content line
  FolderGallery, HtmlLinksStrip        a folder's HTML documents; a report's linked documents
  GraphView, KnowledgeGraph            force-directed SVG, lazy-loaded (layout: graphLayout.ts)
  SearchDialog                         Text | Semantic | Hybrid; Ctrl/Cmd-K or the sidebar button
  BacklinksPanel, ActivityPanel, ReviewPanel (with MaintenancePanel)
  SettingsDialog, AuthSettingsDialog   Fix Format key (openrouter/); vault access
  api/, hooks/useVaultEvents           HTTP client; live updates over SSE
  components/icons.tsx, styles.css     the icon set; design tokens for both themes

apps/api (Node HTTP)
  /api/tree  /api/file  /api/dir  /api/path      list, read, write (md + html), patch (md), move, delete
  /api/asset                                     images, fonts and CSS for HTML previews
  /api/backlinks  /api/graph  /api/block  /api/block-anchors
  /api/search  /api/semantic-search  /api/hybrid-search  /api/context  /api/think
  /api/schema  /api/skills[/curator]  /api/questions
  /api/audit  /api/proposals[/stats|/resolve]  /api/maintenance[/scan]  /api/feedback[/scan]
  /api/history[/restore]                         old versions and deleted items; undo
  /api/events                                    live SSE stream of VaultEvents
  /api/auth[/test]                               optional SPIFFE settings
  storage/  FileRepository, HistoryStore, PathResolver, AuditLog, ProposalStore, QuestionLog, AuthStore,
            IdempotencyCache
  index/    VaultIndex (cached chunks + IDF, EventBus-invalidated), retrievalEngine (TF-IDF or embeddings)
  events/   EventBus, fs.watch watcher, SSE handler
  auth/, requestGuard.ts                         identity checks (opt-in); loopback and cross-site guard

packages/shared (contracts + pure helpers)
  documents (md | html), markdown, htmlText, blocks, noteId, patch, graph, schema
  search, semantic, embeddings, hybrid, context, think, retrievalEval
  maintenance, similarity, skills, skillCurator, questions, proposalStats, feedback, auth

apps/mcp (MCP stdio server, 28 tools) — exposes the vault to agents: list/list_documents/read/
  create/update/patch/search/semantic_search/hybrid_search/get_context/think/
  backlinks/get_graph/schema_pack/recent_activity/move/delete plus read_block,
  get_block_anchors, propose_edit + list_proposals + run_maintenance +
  curate_skills + run_feedback. When
  API_BASE_URL is unset, runs the storage API in-process on 127.0.0.1 (ephemeral
  port), auto-creates CONTENT_ROOT, and seeds a welcome.md on an empty vault, so
  an MCP host (OpenClaw, Claude Desktop, Claude Code, Cursor) can spawn it with
  one `node dist/server.js` (npm bin `fsbrain-mcp`). Writes carry X-Actor:
  agent:mcp (override via MCP_ACTOR) and land in the human Activity feed;
  proposals await human approval in the Review tab.
```

Key facts an agent must know:

- **Storage is sandboxed** to `CONTENT_ROOT`. `PathResolver` rejects traversal
  and absolute paths. Do not weaken this.
- **The API has no login by default.** It binds to loopback by default and
  `requestGuard.ts` refuses other websites and unknown hostnames. Do not weaken
  this, and don't add CORS headers.
- **Hidden dotfiles/dirs are excluded** from the tree. The audit log lives in
  `CONTENT_ROOT/.fsbrain/audit.jsonl`.
- **`@repo/shared` is consumed as source** (`main: src/index.ts`); it has no
  test runner — put its unit tests in `apps/api` (node vitest).
- **Optimistic concurrency** exists on writes via `etag` + `lastModified`
  (see `handlePutFile`). Reuse it for any new write path.
- **Provenance:** mutations read the `X-Actor` header (default `human`) and
  append an `AuditEntry`. Keep new write paths recording audit. With the
  optional SPIFFE auth on, a verified identity replaces that header.
- **Undo:** change documents only through `FileRepository`. It saves what a write
  replaces and returns the `versionId` for the audit entry.
- **Auth is optional and off by default.** The guard in `apps/api/src/auth/`
  runs before every `/api/*` route and allows everything until the owner enables
  it. See [`distributed-auth.md`](distributed-auth.md).
- API/MCP relative imports use explicit `.js` extensions (NodeNext). Match that.
  `npm run build` is green across all workspaces — keep it that way.

---

## 3. Current capabilities (grounded in code)

| Capability                                    | Status | Notes                                                                                                       |
| --------------------------------------------- | :----: | ----------------------------------------------------------------------------------------------------------- |
| GitHub-style file tree + folders-first sort   |   ✅   | `FileTreeSidebar`, `GlobalLayout`                                                                           |
| Create / rename / move / delete (docs + dirs) |   ✅   | `/api/file`, `/api/dir`, `/api/path`                                                                        |
| Read / update with optimistic concurrency     |   ✅   | `etag` / `lastModified` in `handlePutFile`                                                                  |
| Text typed during a save stays unsaved        |   ✅   | `saveCurrentFile` in `App.tsx`; kept draft saves with the new `etag` (`App.test.tsx`)                       |
| Edit ↔ Preview tabs                           |   ✅   | `FileViewerTabs`; hard toggle (not live WYSIWYG); WAI-ARIA tabs, manual activation                          |
| HTML documents and proposal previews (H2)     |   ✅   | `documents.ts`, `resolveDocumentPath`, `HtmlPreviewPane` + `html/sandbox.ts`; `list_documents` tool         |
| Contextual tab accents (per-tab tokens)       |   ✅   | `--color-tab-*` in `styles.css` (both themes, ≥ 3:1), `data-tab`; guarded by `tabAccents.test.ts`           |
| Browser-level HTML isolation tests            |   ✅   | `npm run test:browser` — Playwright 1.63.0 / real Chromium, `apps/web/browser/` (CI step)                   |
| Icon set + design tokens (both themes)        |   ✅   | `icons.tsx`, tokens in `styles.css`; text ≥ 4.5:1 (`tabAccents.test.ts`), pane colours (`meta.test.ts`)     |
| Small screens (file drawer, two-row top bar)  |   ✅   | `GlobalLayout`, _Responsive_ section of `styles.css`; phone case in `npm run test:browser`                  |
| Installed version (Settings → About)          |   ✅   | `GET /api/version`, `version.ts` (version + commit + dirty, read at startup); `AboutPanel`                  |
| Path sandboxing inside `CONTENT_ROOT`         |   ✅   | `PathResolver`                                                                                              |
| Loopback bind + cross-site request guard      |   ✅   | `config.ts` (`HOST`), `requestGuard.ts`; `FSBRAIN_ALLOWED_HOSTS` opts hostnames in                          |
| Sidebar filter by **filename**                |   ✅   | `filterQuery` — name/path only, not file contents                                                           |
| "Fix Format" via OpenRouter                   |   ✅   | Client-side only (`openrouter/`)                                                                            |
| `[[wikilinks]]` (clickable) + resolution      |   ✅   | `markdown.ts`, `remarkWikilinks`                                                                            |
| Backlinks panel                               |   ✅   | `/api/backlinks`, `BacklinksPanel`                                                                          |
| Frontmatter + `#tags` parsing                 |   ✅   | `@repo/shared` `markdown.ts`; chips in preview                                                              |
| Rich renderer (GFM, math, highlight)          |   ✅   | `react-markdown` + remark-gfm/math, rehype-katex                                                            |
| Mermaid diagrams (fenced ` ```mermaid `)      |   ✅   | `MermaidDiagram` (lazy-imported); `pre` renderer routes mermaid fences to SVG, degrades to source           |
| Full-text + tag search (Ctrl/Cmd-K)           |   ✅   | `/api/search`, `SearchDialog`; also opens from the sidebar search button                                    |
| Semantic (relevance) search                   |   ✅   | `/api/semantic-search`, `semantic.ts` (TF-IDF); opt-in embeddings via `FSBRAIN_EMBEDDINGS`                  |
| Pluggable retrieval engine (TF-IDF ↔ embed)   |   ✅   | `index/retrievalEngine.ts`, `embeddings.ts`, `embeddings/`; env toggle + TF-IDF fallback                    |
| Persisted embedding index (across restarts)   |   ✅   | `embeddings/vectorStore.ts` → `.fsbrain/embeddings.json`; content-addressed, model-tagged, atomic           |
| Hybrid retrieval (RRF fusion)                 |   ✅   | `/api/hybrid-search`, `hybrid_search` tool, `hybrid.ts` (`reciprocalRankFusion`)                            |
| `think` (cited answers + offline gaps)        |   ✅   | `/api/think`, `think` tool, `think.ts` (`assembleAnswerKit`)                                                |
| Dream-cycle maintenance → proposals           |   ✅   | `/api/maintenance[/scan]`, `run_maintenance`, `maintenance.ts` (`scanVault`)                                |
| Outreach feedback loop → proposals            |   ✅   | `/api/feedback[/scan]`, `run_feedback`, `feedback.ts` (`scanFeedback`)                                      |
| Provenance / audit feed (Activity tab)        |   ✅   | `X-Actor`, `AuditLog`, `/api/audit`, `ActivityPanel`                                                        |
| Undo: old versions, deleted items, reasons    |   ✅   | `HistoryStore`, `/api/history[/restore]`, `ActivityPanel`, `reason` on the write tools                      |
| Agent-edit review/approval queue              |   ✅   | `/api/proposals`, `ProposalStore`, `ReviewPanel`                                                            |
| Granular agent writes (append/prepend/        |   ✅   | `PATCH /api/file`, `patch.ts`, `patch_note` MCP tool                                                        |
| section + idempotency + dry-run)              |        |                                                                                                             |
| Block anchors (`^id`) + stable note ids       |   ✅   | `blocks.ts`, `noteId.ts`, `/api/block[-anchors]`                                                            |
| Typed wikilinks (`[[T\|rel:supports]]`)       |   ✅   | `markdown.ts`, `Backlink.type`                                                                              |
| Visual knowledge graph (Graph tab + API)      |   ✅   | `graph.ts`, `GET /api/graph`, `get_graph`, `GraphView`/`KnowledgeGraph`                                     |
| **MCP server** (agent tools)                  |   ✅   | `apps/mcp` (28 tools) — writes as `agent:mcp`                                                               |
| Self-contained MCP launch (embedded API)      |   ✅   | `npm run start:agent` → bin `fsbrain-mcp`, see CONNECT.md                                                   |
| Fresh-clone e2e MCP test (in `npm test`)      |   ✅   | `apps/mcp/src/__tests__/freshClone.test.ts`                                                                 |
| Live layer (SSE + file watcher)               |   ✅   | `events/` EventBus + `fs.watch`, `GET /api/events`, `useVaultEvents`                                        |
| Cached retrieval index (chunks+IDF, reused)   |   ✅   | `index/vaultIndex.ts`, EventBus-invalidated; backs search + semantic                                        |
| Context bundles (token-budgeted RAG)          |   ✅   | `GET /api/context`, `get_context` tool, `context.ts` (pure packing)                                         |
| `npm run build` green (all workspaces)        |   ✅   | NodeNext `.js` imports + shared `rootDir`                                                                   |
| Retrieval eval harness (recall floors)        |   ✅   | `retrievalEval.ts`, fixture + `routes/retrievalEval.test.ts` (in `npm test`)                                |
| Optional SPIFFE auth                          |   ✅   | [Shared vault setup](distributed-auth.md), JWT-SVID and mTLS, human-only proposal resolution                |
| CI (build + test + lint + format on PRs)      |   ✅   | `.github/workflows/ci.yml` — builds before testing the MCP bundle                                           |
| Skill notes (procedural memory)               |   ✅   | `skills.ts`, `GET /api/skills`, `list_skills` tool; writes via proposals                                    |
| Skill curator (report-only, Phase 1)          |   ✅   | `skillCurator.ts` (`curateSkills`), `GET /api/skills/curator`, `curate_skills` tool; shared `similarity.ts` |
| Question log (demand-driven gaps)             |   ✅   | `questions.ts`, `questions.jsonl`, `GET /api/questions`, `recent_questions`                                 |
| Review-queue learning (self-tuning)           |   ✅   | `proposalStats.ts`, `GET /api/proposals/stats`, `proposal_stats`; tunes the scan                            |
| Freshness scoring (stale + load-bearing)      |   ✅   | `maintenance.ts` `stale` kind (mtime + inbound links) → report-only finding                                 |
| Schema packs / typed page types               |   ✅   | `schema.ts` (`DEFAULT_SCHEMA_PACK`, `validateVault`); graph colour + `schema` finding + `GET /api/schema`   |

Legend: ✅ done · 🚧 in progress · ⬜ not started

---

### HTML viewer controls (H1)

`HtmlPreviewPane` offers native full screen on the app wrapper and remembers
Fit, Desktop (1280px), Tablet (768px) or Phone (390px) in memory. A preset wider
than the pane is scaled down to fit with a CSS transform, so the document's media
queries still see the preset's width. The frame
keeps its empty sandbox and no-network CSP. `html/meta.ts` reads the first
title, description and theme colour from a detached document. The title falls
back to the file name. Only the frame border and caption marker can use the
colour, subject to 3:1 contrast in both themes using `src/contrast.ts`.
Coverage includes `meta.test.ts`, `HtmlPreviewPane.test.tsx` and the bundled
pane with the attack fixture in `browser/htmlSandbox.browser.test.ts`.

### HTML folder gallery (H6)

Selecting a folder shows its direct HTML children in `FolderGallery`. Arrow
keys, Home and End move between cards. Click or Enter opens Preview through
the usual unsaved-changes check. IntersectionObserver limits reads to visible
cards, with four requests in flight and up to 24 live thumbnails. Leaving
view cancels pending reads and releases frames. Cards use `extractHtmlMeta`,
`buildSandboxedSrcdoc` and the same empty sandbox as the viewer.
Coverage lives in `FolderGallery.test.tsx`, `App.test.tsx` and the mounted
gallery attack case in `browser/htmlSandbox.browser.test.ts`.

### HTML vault assets and linked documents (H4)

`GET /api/asset?path=…` serves allowlisted images, fonts and CSS up to 5 MiB.
The app resolves relative references, including URLs relative to each stylesheet,
before `buildSandboxedSrcdoc`. Each preview allows 32 requests, 10 MiB of reads
and 16 MiB of substitutions. The empty sandbox and frame CSP are unchanged.
`HtmlLinksStrip` opens existing documents through normal app navigation.
Reopen the report to refresh its assets. Coverage includes the API and web
`assets.test.ts` suites, `HtmlPreviewPane.test.tsx`, `App.test.tsx` and the
real-pane folder fixture in `browser/htmlSandbox.browser.test.ts`.

### HTML report skill (H7)

The [HTML report skill](skills/html-report.md) includes a self-contained SVG
chart in a responsive HTML template, optional vault asset guidance and MCP
examples for proposing and verifying reports. Install it as `skills/html-report.md`
in a vault. Confirm that `list_skills` finds it and `curate_skills` reports no
`incomplete` finding for that path.

## 4. Known gaps (the backlog, prioritized)

### For humans (vs Obsidian)

| Gap                                                | Priority | Status |
| -------------------------------------------------- | :------: | :----: |
| `[[wikilinks]]`, backlinks, link graph             |    P0    |   ✅   |
| Real CommonMark/GFM renderer (tables, images, task |    P0    |  ✅†   |
| lists, h3–h6, links, code highlight, math)         |          |        |
| Full-text **content** search + quick switcher      |    P1    |   ✅   |
| Frontmatter / tags / properties                    |    P1    |   ✅   |
| Non-markdown attachments (images, PDFs, canvas)    |    P2    |   ◑    |
| Command palette, tabs/splits, outline, daily notes |    P2    |   ◑    |
| Version history / trash (T1 ✅) / Git sync (open)  |    P2    |   ◑    |
| Plugin system, themes, mobile, multi-device sync   |    P3    |   ⬜   |

The link graph now has both backlinks and a **visual force-directed graph view**
(the Graph tab + `/api/graph`). ◑ = quick switcher + split done;
palette/outline/daily-notes open. Attachments ◑ = read-only **HTML documents**
support relative vault assets (H4). Standalone images, PDFs and canvas remain
open. † renderer shipped and lazy-loaded, now
including **Mermaid diagrams** (fenced ` ```mermaid ` blocks render as SVG).

### For agents (the brain)

| Gap                                                  | Priority | Status |
| ---------------------------------------------------- | :------: | :----: |
| Machine-facing API / **MCP server** over the vault   |    P0    |   ✅   |
| **Provenance**: per-change attribution + audit feed  |    P0    |   ✅   |
| agent-edit review/approval queue                     |    P1    |   ✅   |
| Semantic retrieval (chunking + ranking; embeddings)  |    P1    |  ✅‡   |
| Structured knowledge (note IDs, block anchors `^id`, |    P1    |   ✅   |
| typed link graph)                                    |          |        |
| Section/append/patch writes + idempotency + dry-run  |    P1    |   ✅   |
| Live state (SSE/WebSocket + file watcher)            |    P2    |   ✅   |
| Cached search index (chunks+IDF, write-invalidated)  |    P2    |   ✅   |
| Context-bundle retrieval endpoint (token-budgeted)   |    P2    |   ✅   |
| Optional auth + per-agent access levels (SPIFFE)     |    P2    |   ✅   |
| Path-level permissions                               |    P2    |   ⬜   |

‡ chunking + TF-IDF cosine ranking (`semantic.ts`, no API key, runs offline) is
the default; real vector embeddings via a provider are opt-in (`FSBRAIN_EMBEDDINGS`).
Structured knowledge: Obsidian-style block anchors (`^id`), a frontmatter
`id:` for stable note identity (opt-in), and typed wikilinks
`[[Target|rel:type]]` all shipped together; the visual link graph view has now
shipped too (Graph tab + `GET /api/graph`).

---

## 5. Roadmap (sequenced slices)

Each slice is a vertical, demoable increment. Build in order — each unlocks the
next.

1. **Slice 1 — Links & metadata foundation.** ✅ Done.
   `markdown.ts` (frontmatter, `#tags`, `[[wikilink]]` parse + resolve),
   `GET /api/backlinks`, clickable wikilinks, backlinks panel.
2. **Slice 3 — Full-text + tag search.** ✅ Done.
   `GET /api/search` (text + tag), `search.ts` helper, Ctrl/Cmd-K `SearchDialog`
   (prefix `#` for tag search).
3. **Slice 4 — MCP server.** ✅ Done.
   `apps/mcp` stdio server exposing the vault as 16 tools. Self-contained: when
   `API_BASE_URL` is unset it starts the storage API in-process on
   `127.0.0.1` (ephemeral port), auto-creates `CONTENT_ROOT`
   (default `~/.fsbrain/vault`), and seeds a `welcome.md` on first run.
   Bundled to a single-file bin via esbuild (`fsbrain-mcp` →
   `apps/mcp/dist/server.js`) so an MCP host can spawn it with one
   `node dist/server.js`. Writes carry `X-Actor: agent:mcp` (override via
   `MCP_ACTOR`) and flow through the audit trail. Copy-paste host configs
   for OpenClaw / Claude Desktop / Claude Code / Cursor:
   [`CONNECT.md`](CONNECT.md). The clone-and-run guarantee is enforced by
   `apps/mcp/src/__tests__/freshClone.test.ts`, which spawns the bin as a
   real stdio child against a temp vault and asserts writes land on disk
   and in the audit log — runs in `npm test`.
4. **Slice 6a — Provenance.** ✅ Done.
   `X-Actor` attribution, append-only `AuditLog` (`.fsbrain/audit.jsonl`),
   `GET /api/audit`, and the human-facing **Activity** tab.
5. **Slice 2 — Real renderer.** ✅ Done.
   `MarkdownPreviewPane` uses `react-markdown` + `remark-gfm` (tables, task
   lists, strikethrough, autolinks, h3–h6), `remark-math` + `rehype-katex`
   (math), and highlight.js for fenced code (keeping the copy button). The
   `remarkWikilinks` plugin preserves `[[wikilinks]]`; frontmatter is stripped
   and tags render as chips. The pane is lazy-loaded (`React.lazy`), so the main
   bundle stays ~63 kB gzip and the renderer (~186 kB gzip) loads on demand.
6. **Slice 5 — Semantic search.** ✅ Done (local).
   `semantic.ts` chunks notes and ranks them by TF-IDF cosine similarity;
   `GET /api/semantic-search`, a Text|Semantic toggle in `SearchDialog`, and a
   `semantic_search` MCP tool. Runs offline, no API key. A real embedding
   provider can replace the ranking engine without changing callers.
7. **Slice 6b — Agent-edit review queue.** ✅ Done.
   Agents `propose_edit` (`POST /api/proposals`) create/update/delete edits;
   `ProposalStore` keeps them in `.fsbrain/proposals/`. A human reviews the diff
   in the **Review** tab and approves (applied + audited as the proposer) or
   rejects. Resolution is human-only. Closes the provenance trust loop.
8. **Slice 7 — Granular agent writes.** ✅ Done.
   `PATCH /api/file` (and the `patch_note` MCP tool) apply `append`,
   `prepend`, or `replace_section` ops without rewriting the whole note.
   Pure transforms live in `@repo/shared` (`patch.ts`). The endpoint reuses
   the `etag` optimistic-concurrency contract, accepts an `idempotencyKey`
   so a retried patch is a no-op (in-memory LRU cache; resets on API
   restart), supports `dryRun` to preview without writing or auditing, and
   records audit attribution via `X-Actor`.
9. **Slice 8 — Structured knowledge.** ✅ Done.
   Obsidian-style **block anchors** (`^id`) give agents stable addresses
   inside a note. Pure helpers live in `@repo/shared` (`blocks.ts`):
   `extractBlockAnchors`, `findBlock` (paragraph / list-item /
   heading-section), `upsertBlockAnchor`. `GET /api/block` returns a block
   - surrounding context; `GET /api/block-anchors` lists every anchor.
     `PATCH /api/file` gains a `replace_block` op (anchor re-attached so the
     block stays addressable) and an `ensure_id` op (adds frontmatter `id:`
     if missing — idempotent). `/api/file` and the patch endpoint accept
     `id=` as an alternative to `path=`. Wikilink parsing recognizes
     `[[Target|rel:supports]]` and `/api/backlinks` surfaces the relation
     (`type`). The MCP server adds `read_block` and `get_block_anchors`, and
     `patch_note` exposes `replace_block` / `ensure_id`. The preview
     unobtrusively renders trailing `^id` markers; everything else stays the
     same. Provenance is preserved — block writes audit under the requesting
     actor like any other PATCH.

### Prioritization

This is a **local, single-user tool optimized for agent interaction on the
owner's machine** — not a multi-user / externally-exposed service. Sharing one
vault with agents on other machines is opt-in ([SPIFFE auth](distributed-auth.md)). So the
priorities are **agent depth** plus a **visual graph** for the human. Multi-user
concerns (human accounts, path-level permissions, rate limiting), attachments, editor
polish, mobile apps, and multi-device sync are **explicitly deprioritized** for now.

10. **Slice 9 — Live layer.** ✅ Done.
    An in-process `EventBus` (`apps/api/src/events/eventBus.ts`) receives a
    `VaultEvent` (`@repo/shared`) from every mutating handler, published beside
    the audit write so the live stream and the audit log never diverge. A
    recursive `fs.watch` watcher (`watcher.ts`, ~150ms debounce) publishes
    `source:'watch'` events for out-of-band edits, ignoring `.fsbrain/` and
    non-`.md` churn and de-duping against API writes within a short window.
    `GET /api/events` (`sse.ts`) streams events over SSE with heartbeats and
    disconnect cleanup. The web `useVaultEvents` hook subscribes via
    `EventSource`, auto-reconnects, and surgically refreshes the tree, the open
    file (preserving unsaved drafts — a "changed on disk" prompt rather than a
    clobber), the Activity feed, and the Review badge; a live/reconnecting
    indicator sits in the layout. The MCP server's embedded API starts the bus
    - watcher too. Covered by `apps/api/src/routes/events.test.ts` (SSE +
      watcher + `.fsbrain` exclusion) and
      `apps/web/src/hooks/__tests__/useVaultEvents.test.ts`.

11. **Slice 10 — RAG: cached index + context bundles.** ✅ Done.
    An in-memory `VaultIndex` (`apps/api/src/index/vaultIndex.ts`) chunks every
    note and computes the IDF + per-chunk TF-IDF vectors once (shared
    `buildSemanticIndex` / `queryRankedChunks` in `semantic.ts`), reusing them
    across queries. It subscribes to the live-layer `EventBus`, so any
    create/update/move/delete (API or watcher) invalidates it; the next query
    lazily rebuilds from disk, reusing the cached content of unchanged notes, and
    never serves stale results after a write. Both `/api/search` and
    `/api/semantic-search` read through it; ranking is unchanged (verified by the
    pre-existing `semantic.test.ts` / `searchAudit.test.ts`). `GET /api/context`
    (and the `get_context` MCP tool, 17th tool) assembles a token-budgeted
    bundle — top query-ranked passages (`kind:"match"`) plus, for a focus
    `path`, that note + its backlinks (`kind:"neighbor"`) — de-duped and packed
    within the budget (`ceil(chars/4)`, no tokenizer dep). The shaping helpers
    are pure + tested in `@repo/shared` (`context.ts`); covered by
    `apps/api/src/__tests__/context.test.ts` (packing/de-dupe/truncation) and
    `apps/api/src/routes/context.test.ts` (relevance, 422, no-stale-after-write).
    Fully local/offline; the ranking engine stays swappable for real embeddings.

12. **Slice 11 — Visual knowledge graph.** ✅ Done. **Completes the planned
    roadmap.** A pure `buildGraph` (`@repo/shared` `graph.ts`) turns the note
    corpus into `GraphData` (`{ nodes: { id, label, tags, unresolved? }, edges:
{ source, target, type? } }`) using the same `extractWikilinks` +
    `resolveWikilink` as `/api/backlinks`. Unresolved link targets become
    distinct placeholder nodes (`unresolved: true`); a typed `[[Target|rel:type]]`
    relation rides on the edge; self-links and duplicate edges are dropped.
    `GET /api/graph` (and the `get_graph` MCP tool, 18th tool) serves it from the
    cached `VaultIndex` — no per-call vault re-read, `.fsbrain/` excluded,
    read-only (no `VaultEvent`). The web **Graph** tab renders a dependency-free,
    force-directed SVG (`apps/web` `KnowledgeGraph`, lazy-loaded; deterministic
    Fruchterman–Reingold layout in `graphLayout.ts`): click a node to open the
    note, hover to highlight a node + its neighbors, unresolved nodes styled with
    the `wikilink--unresolved` palette, optional tag colouring, pan/zoom — and it
    live-refreshes (debounced) off the existing `/api/events` stream. Covered by
    `apps/api` `graph.test.ts` (builder) + `routes/graph.test.ts` (endpoint,
    unresolved placeholder, no-stale-after-write) and `apps/web`
    `GraphView.test.tsx` (renders nodes from `/api/graph`, click opens a note).

### Next up (open, in priority order)

> **Reliable answers (open).** T2–T4 on the [task board](agent-roadmap.md): flags on
> replaced notes, search by words and file names, and dates in answers. T2 and T3 can
> run in parallel; T4 follows T2. T1 (undo) is done.

> **HTML documents.** H0–H7 are complete. See the [task board](agent-roadmap.md)
> for the PRs and the [HTML report skill](skills/html-report.md) for a working
> template. H8 remains parked. Scripts are disabled.

The planned roadmap is complete, and with schema packs (#19) shipped the entire
gbrain-inspired "Brain ideas" sequence (#15–22) is done too. Both original
enhancement items (real embeddings #13, Mermaid diagrams #14) have now shipped as
well; the embedding index persists across restarts and is eval-guarded (offline
and provider-gated), so #13 is complete end to end. The main remaining optional
item is implicit relevance feedback (#4 in
[`improvement-ideas.md`](improvement-ideas.md)). These are optional, not part of
the original plan:

13. **Real embeddings** (the remaining half of RAG). ✅ **Done (opt-in).** A
    pluggable retrieval-engine seam (`apps/api/src/index/retrievalEngine.ts`)
    swaps the TF-IDF ranker for **vector embeddings** behind the existing
    `documents → ranked` contract — `buildSemanticIndex` / `queryRankedChunks`
    and the `VaultIndex` cache already isolated callers from the engine, so no
    route changed. The `embeddings` engine chunks the corpus with the same
    chunker, embeds each chunk via an OpenAI-compatible `/v1/embeddings` provider
    (tiny `fetch` client in `apps/api/src/embeddings/`, mirroring `think`'s
    OpenRouter wiring), and ranks by dense cosine (pure `@repo/shared`
    `embeddings.ts`). It stays **off by default** to preserve the offline/no-key
    guarantee — enabled by a single env var (`FSBRAIN_EMBEDDINGS`) plus a key
    (`EMBEDDINGS_API_KEY`, else `OPENROUTER_API_KEY`) — and a resilient wrapper
    **falls back to TF-IDF** on any provider failure so "off" is always a working
    search. Chunk-vector and query-vector caches bound the API cost, and the
    chunk cache is **persisted across restarts** (content-addressed, model-tagged,
    atomic, best-effort) to `<CONTENT_ROOT>/.fsbrain/embeddings.json` so a reboot
    re-embeds only changed chunks (`embeddings/vectorStore.ts`). The engine is
    **eval-guarded** too (extending #20): a deterministic offline concept-embedder
    proves the semantic-over-lexical win in `npm test`, and a provider-gated live
    eval measures a real provider on demand — so #13 is complete end to end.
    Tests: `apps/api` `__tests__/embeddings.test.ts`,
    `__tests__/retrievalEngine.test.ts`, `__tests__/vectorStore.test.ts`,
    `__tests__/embeddingEval.test.ts`.
14. **Mermaid diagrams.** ✅ **Done.** A fenced ` ```mermaid ` block renders as
    an SVG diagram in the preview. The preview's `pre` renderer routes a
    `language === 'mermaid'` fence to a new `MermaidDiagram` component
    (`apps/web/src/components/MermaidDiagram.tsx`) instead of the highlight.js
    code block. Mermaid is **dynamically imported** on first use (a single
    module-level memoized load + `initialize`), so the ~600 KB library is
    code-split out of the main and preview bundles and only fetched by notes that
    actually contain a diagram. Theme follows `prefers-color-scheme`;
    `securityLevel: 'strict'` sanitizes the (possibly agent-authored) diagram
    source. While it loads — and if the diagram is invalid — the raw source is
    shown in a `<pre>`, so a diagram never blanks the preview and always degrades
    to legible text. Client-only, no runtime network. Tests:
    `apps/web` `__tests__/MarkdownPreviewPane.mermaid.test.tsx` (mermaid mocked —
    routing, SVG injection, error fallback, and a non-mermaid fence still
    highlighting as code).

#### Brain ideas (inspired by gbrain)

A backlog of enhancements adapted from [gbrain](https://github.com/garrytan/gbrain),
an AI-agent memory system, but cut to fit this repo's design constraints
(**local-first, offline, no API key, pure + deterministic helpers in
`@repo/shared`, every agent write audited**). Listed in build order; each plugs
into infrastructure we already have rather than adding a new subsystem.

15. **Hybrid retrieval (RRF).** ✅ **Done.** Fuse the existing lexical
    (`search.ts`) and semantic (`semantic.ts`) rankings with Reciprocal Rank
    Fusion so neither exact keyword hits nor conceptually-related passages are
    missed. Pure fusion helper in `@repo/shared` (`hybrid.ts` —
    `reciprocalRankFusion`, `HybridHit`); `GET /api/hybrid-search` + the
    `hybrid_search` MCP tool + a **Hybrid** mode in the Ctrl/Cmd-K switcher. Both
    engines read through the cached `VaultIndex`. Tests: `apps/api`
    `__tests__/hybrid.test.ts` (pure RRF) and `routes/hybridSearch.test.ts`
    (endpoint). _gbrain parallel: its biggest measured win came from fusing
    vector + keyword + RRF rather than vector-only retrieval._
16. **`think` — synthesized, cited answers + gap analysis.** ✅ **Done.** Builds
    on hybrid retrieval + the token-budgeted context bundle to return a **cited
    answer kit**: numbered citations (`[1]`, `[2]`…) mapped to each source passage
    (path + heading + `^block` anchor), the passages, and a deterministic,
    **offline gap analysis** (`weakCoverage` + `uncoveredTerms` — "what the vault
    doesn't yet cover"), all computed with **no model**. Pure helper in
    `@repo/shared` (`think.ts` — `assembleAnswerKit`); `GET /api/think` + the
    `think` MCP tool. Offline by default — the calling agent is the LLM and
    composes the final answer from the kit; a server-side `OPENROUTER_API_KEY`
    plus `?synthesize=1` optionally adds a synthesized prose `answer`. Tests:
    `apps/api` `__tests__/think.test.ts` (pure) + `routes/think.test.ts`
    (endpoint). _gbrain parallel: `gbrain think` — "search gives raw pages, the
    brain gives the answer," with built-in gap analysis._
17. **Dream-cycle maintenance → proposals.** ✅ **Done.** A scan
    (`@repo/shared` `maintenance.ts` — `scanVault`) flags **broken
    `[[wikilinks]]`**, **orphan notes**, **near-duplicate notes** (note-level
    TF-IDF cosine ≥ threshold), and **stale-but-load-bearing notes** (added later
    as freshness scoring #5 — heavily linked yet unchanged for > 90 days,
    report-only), then files each actionable one as a **proposal** a
    human approves in the Review tab — reusing the `ProposalStore` + `EventBus`,
    no new subsystem. Each finding carries a safe, reversible suggestion that maps
    1:1 onto a proposal (broken link → `create` a stub; duplicate → `update`
    appending a `> See also [[other]]` cross-link, never a merge; orphan and
    stale are report-only). The duplicate threshold **self-tunes** from the
    review queue's approve/reject history (review-queue learning #2). `GET /api/maintenance` previews (files nothing);
    `POST /api/maintenance/scan` + the `run_maintenance` MCP tool file each
    suggestion as `agent:maintenance`, **deduped against pending + rejected
    proposals** so re-runs are idempotent and never re-surface a declined fix; an
    `update` (cross-link) carries the target's `baseEtag` so a stale approval
    `409`s. On-demand by default;
    optional `MAINTENANCE_INTERVAL_MS` timer in `createServer`. Resolution stays
    **human-only**. A light Maintenance action sits atop the web Review tab.
    **Contradiction detection is deferred** (it needs an LLM, which breaks the
    offline guarantee) behind the same `OPENROUTER_API_KEY` gate as `think`
    synthesis. Tests: `apps/api` `__tests__/maintenance.test.ts` (pure) +
    `routes/maintenance.test.ts` (endpoint). _gbrain parallel: its 24/7 "dream
    cycle" that dedupes, fixes citations, and finds contradictions overnight._
18. **Self-wiring typed graph edges.** ✅ **Done.** The knowledge graph now
    derives typed edges from frontmatter: **any frontmatter field whose value
    contains a `[[wikilink]]`** becomes a typed edge with the **field name as the
    relation type** — so `related: [[Foo]]` wires a `related` edge with no manual
    `[[Foo|rel:related]]` discipline in the body. The presence of `[[...]]` is
    the signal, so plain scalar metadata (`type: person`, `tags: [a, b]`) is
    skipped without a reserved-key list; a link that carries its own `rel:` type
    keeps it, overriding the field name. Both inline
    (`related: [[Foo]], [[Bar]]`) and YAML block-list forms are recognised.
    Shipped as pure helpers in `@repo/shared` `graph.ts`
    (`extractFrontmatterRelations`; `buildGraph` gains a `frontmatterRelations`
    option, default on — `false` restores body-only edges). No new write path or
    endpoint: `GET /api/graph` + the `get_graph` MCP tool serve the richer edges
    from the same cached `VaultIndex`. `buildGraph` scans the body with the
    frontmatter stripped so a relation field isn't double-counted as a plain
    body link, and **collapses** a redundant untyped body edge when a typed edge
    already connects the same pair (a formal relation subsumes a prose mention;
    distinct typed edges are all kept). Fence-finding + line classification are
    shared with `parseFrontmatter` via a `splitFrontmatter` primitive (+
    `FRONTMATTER_KEY_LINE` / `FRONTMATTER_LIST_ITEM` / `FRONTMATTER_KEY_END`) so
    the two frontmatter scanners can't drift. Only inline and `-` block-list
    forms are recognised (folded/literal `key: |` scalars are not, per the
    minimal-YAML contract).
    Tests: `apps/api` `__tests__/graph.test.ts` (pure: field-name types, inline
    arrays, block lists, unresolved targets, `rel:` precedence, edge collapse,
    opt-out) + `__tests__/markdown.test.ts` (`splitFrontmatter`) +
    `routes/graph.test.ts` (endpoint self-wiring). _gbrain parallel: typed edges
    (`works_at`, `attended`) auto-extracted on write, zero LLM calls._
19. **Schema packs / typed page types.** ✅ **Done.** A pure helper in
    `@repo/shared` (`schema.ts`) defines `DEFAULT_SCHEMA_PACK` — a compact set of
    canonical `type:` values (note, person, project, meeting, idea, topic,
    decision, source, task, skill), each with a display colour and the typed
    **frontmatter** relations it may declare (e.g. `meeting.attendees → person`,
    `project.owner → person`). Three payoffs off metadata the vault already
    stores: **(a) graph colouring** — `buildGraph` attaches each note's declared
    `type` to its node (`GraphNode.type`, normalized, real notes only) and the
    Graph view tints by it via `getPageType`, schema colour winning over the
    first-tag colour, with a matching legend; **(b) validation** — `validateVault`
    flags an unknown `type:`, a relation the type can't declare, or a relation
    pointing at the wrong kind of note, surfaced as a **report-only** `schema`
    `MaintenanceKind` (opt-in via `scanVault`'s new `schemaPack` option, so every
    prior caller is unchanged; files no proposal); **(c) discovery** —
    `GET /api/schema` + the `schema_pack` MCP tool (26th) return `{ pageTypes }`
    so an agent authors well-typed notes. All pure/deterministic/offline; no new
    write path. **Retrieval boosting on the same metadata is the documented
    follow-on, not wired yet** — it would touch the ranking stacks the eval
    harness (#20) pins, so it is deferred behind that safety net. Tests: `apps/api`
    `__tests__/schema.test.ts` (pure) + `routes/schema.test.ts` (endpoint +
    finding + no-proposal), plus node-type cases in `__tests__/graph.test.ts` and
    schema cases in `__tests__/maintenance.test.ts`. _gbrain parallel:
    `gbrain-base-v2` with 15 canonical types._
20. **Retrieval eval harness.** ✅ **Done.** A golden fixture of
    `query → expected-note` pairs (`apps/api`
    `__tests__/fixtures/retrievalCorpus.ts` — 12 notes, 2 HTML reports, 11 queries
    covering exact phrases, filenames, paraphrases, stemming and HTML text) is
    run against the three **real** ranking stacks — `/api/search`,
    `/api/semantic-search`, `/api/hybrid-search` — through a live server +
    cached `VaultIndex` (`routes/retrievalEval.test.ts`), with per-engine
    recall floors for the original Markdown cases and the combined fixture
    (lexical ≥ 0.4, semantic ≥ 0.85, **hybrid must retrieve every expected
    document** and must be ≥ either engine alone). The metric side is
    pure in `@repo/shared` (`retrievalEval.ts` — `scoreEvalCase`,
    `summarizeEval`, `formatEvalReport`: recall@k + MRR@k over a de-duplicated
    top-k). Runs in `npm test`, so a ranking change (tokenizer, chunking, or a
    future embedding engine behind the same seam — item #13) cannot silently
    regress recall; a broken floor prints the exact failing queries. _gbrain
    parallel: its LongMemEval / NamedThingBench regression suite._

21. **Skill notes — procedural memory.** ✅ **Done.** A frontmatter convention
    (`type: skill`, optional `name:` / `description:`) marks a note as a
    reusable playbook; `@repo/shared` `skills.ts` (`parseSkill`, `listSkills`)
    summarizes them, `GET /api/skills?q=...` + the `list_skills` MCP tool
    (22nd) list them from the cached `VaultIndex`. No new write path: read via
    `read_note`, contribute via `propose_edit` (human-approved), with the tool
    description nudging the agent to consult skills before a task and distill
    new ones after — the first self-improvement loop from
    [`improvement-ideas.md`](improvement-ideas.md). Tests: `apps/api`
    `__tests__/skills.test.ts` (pure) + `routes/skills.test.ts` (endpoint).
22. **Question log — demand-driven gaps.** ✅ **Done.** Every `think` query is
    persisted with its gap signal (`weakCoverage` + `uncoveredTerms`, actor
    from `X-Actor`) to `.fsbrain/questions.jsonl` (`QuestionLog`, mirroring
    `AuditLog`; best-effort — never fails the answer). Pure
    `findKnowledgeGaps` (`@repo/shared` `questions.ts`) distills recurring
    uncovered terms (≥ `minCount` questions, repeats count as demand);
    `GET /api/questions` + the `recent_questions` MCP tool (23rd) return
    `{ entries, gaps }`, with the tool description nudging the agent to
    `propose_edit` notes that fill recurring gaps — the second
    self-improvement loop from [`improvement-ideas.md`](improvement-ideas.md)
    (#3). Tests: `apps/api` `__tests__/questions.test.ts` (pure) +
    `routes/questions.test.ts` (endpoint).
23. **Read-only HTML documents + contextual tab accents (#112).** ✅ **Done.**
    `.html` / `.htm` join the tree and `GET /api/file` (`format` + `mimeType`)
    as a read-only presentation format, kept out of every markdown pipeline;
    the web renders them in an empty-sandbox `srcdoc` iframe behind a
    no-network CSP, with a Source view; the MCP server gains `list_documents`
    (28th tool). Viewer tabs gain per-tab accent tokens and full WAI-ARIA
    keyboard support. Proven in real Chromium by `npm run test:browser`. H4 adds
    relative vault assets, and H2, H3 and H5 add whole-file writes, search and
    links. Non-UTF-8 charsets and an HTML editor remain out of scope for v1.

A broader brainstorm of follow-on **self-improvement loops** (skill notes,
review-queue tuning, a question log, implicit relevance feedback, freshness
scoring) lives in [`improvement-ideas.md`](improvement-ideas.md) — skill notes
(#1), the question log (#3), review-queue tuning (#2), freshness scoring (#5), and
Phase 1 of the skill curator (#6) have shipped; implicit relevance feedback (#4) and
curator Phases 2–3 remain.

Deferred (not a priority for the local/agent focus): human accounts, path-level
permissions, non-markdown attachments beyond HTML, editor ergonomics (palette/outline/daily
notes/WYSIWYG), Git sync (undo without Git shipped as T1), plugins/themes/mobile/sync. Proposal
follow-ups also deferred: settled-proposal retention/pruning, a computed
line-level diff in the Review UI, and closing the no-`baseEtag` update TOCTOU.
Likewise deferred: rotation/pruning for the append-only `.fsbrain` logs
(`audit.jsonl`, `questions.jsonl`) — both are re-read whole per request, fine
for a personal vault but worth bounding once they grow.

The vault is now natively an agent's brain _and_ auditable by the human, and the
human can finally _see_ how it all connects via the graph — completing the
planned roadmap. The optional items above deepen it further.

---

## 6. Conventions for contributors (human or agent)

- **Read [`AGENTS.md`](../AGENTS.md) first.** Follow the Operating Rules and
  Claude Code Rules there.
- Keep changes **surgical**; match the file's existing style.
- Preserve **path sandboxing** and **document format boundaries**. Keep HTML
  out of Markdown processing and render it only inside the sandboxed preview
  (`apps/web/src/html/sandbox.ts`).
- Add tests next to the code they cover (`*.test.ts(x)`); shared utils →
  `apps/api`.
- Verify with project commands (§7). Do not invent commands.
- **Update this file** when a slice's status changes.
- **Refresh the README visuals when the UI visibly changes** (tabs, layout,
  colours). They are hand-maintained, in `docs/assets/`:
  - **Sample vault:** ten small linked notes in `ideas/`, `meetings/`, `people/`,
    `projects/` and `skills/`, the report from
    [`skills/html-report.md`](skills/html-report.md), one broken link, and two
    pending proposals. Never capture a real vault.
  - **Screenshots** (`screenshots/*.jpg`): `npm run dev:web`, a window 1120px
    wide at 2× density. Capture all five views in dark mode. Also capture Preview
    and Review in light mode (`-light.jpg`) for the README's `<picture>` elements.
  - **Animated SVGs** (`ui-tour.svg`, `html-preview.svg`): shapes and CSS keyframes
    only. GitHub shows them in an `<img>`, so scripts and external files don't work.
    Coordinates are CSS pixels measured in the app at 960 × 640 (tour) and
    960 × 560 (report). The first scene is also what reduced motion shows. The
    app's fonts are embedded as subsets, so new letters need a new subset.

---

## 7. Commands

```bash
npm install          # install workspaces (npm ci = exactly package-lock.json, as CI does)
npm run dev:api      # API   → http://localhost:3001
npm run dev:web      # web   → http://localhost:5173
npm run start:agent  # self-contained MCP server on stdio (fsbrain-mcp)
npm run doctor       # preflight: Node version + vault writable
npm test             # all workspace tests (vitest), incl. fresh-clone MCP e2e
npm run test:browser # real-Chromium tests: sandboxed HTML preview, phone layout
npm run lint         # eslint
npm run build        # tsc/vite/esbuild build across workspaces (produces the MCP bin)
npm run format       # prettier --check (CI runs it too)
```
