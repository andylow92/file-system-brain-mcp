# Agent roadmap — the task board

> **Every agent reads this file at the start of a session** (see
> [`AGENTS.md`](../AGENTS.md) → _Agent roadmap_). It lists open work for agents
> as numbered tasks, each with its dependencies, the files it owns, its scope,
> and how to prove it's done.

[`implementation.md`](implementation.md) records **what is built**. This file
records **what to build next**, in a form an agent can pick up, execute, and
report on. When a task is done, its outcome moves into `implementation.md` and
its status here flips to ✅.

Status legend: ⬜ not started · ✅ done · ⏸ parked (don't start without the
owner's go-ahead).

---

## How to work from this board

1. **Orient.** Read [`AGENTS.md`](../AGENTS.md), then this file, then the
   track's _Context_ and _Ground rules_.
2. **Pick your task.**
   - Given a task ID (e.g. `H2`)? Do that task, exactly as scoped.
   - Told to "work on the roadmap" with no ID? Take the first ⬜ task whose
     **Depends on** tasks are all ✅ **on `main`**.
   - Dependencies not on `main` yet? Stop and report `BLOCKED` (format below).
     Don't build on unmerged branches.
3. **Stay in your lane.** Edit the files listed under **Owns**. Several tasks
   run in parallel (see _Waves_), and the ownership lists keep their branches
   merge-clean. If you must touch a file another task owns, keep the change
   minimal and call it out in your PR.
4. **Don't re-decide.** The _Decisions_ section is settled until the owner
   changes it. If you hit a question the task doesn't answer, choose the option
   that keeps the ground rules intact and say so in your report.
5. **Finish with the definition of done** below, then report.

### Definition of done

- [ ] Every bullet under the task's **Scope** is implemented, or explicitly
      dropped in the PR with a reason.
- [ ] The task's **Tests** exist and pass.
- [ ] `npm test`, `npm run lint`, `npm run build`, and `npm run format` are
      green. Add `npm run test:browser` whenever the task touches how HTML is
      rendered.
- [ ] Docs updated: [`implementation.md`](implementation.md) (state), plus
      `README.md`, [`apps/api/README.md`](../apps/api/README.md), and
      [`apps/mcp/README.md`](../apps/mcp/README.md) wherever the task changed
      their surface.
- [ ] Your task's **Status** line here reads `✅ Done — PR #<n>`. Edit **only
      your own task's Status line** in this file.
- [ ] Branch pushed and a pull request opened against `main`, its description
      listing each Scope bullet and the test that proves it.

### Report format

End your session with exactly one of these as your final message:

```text
DONE: <ID> — <task title>
PR: #<n> (branch <branch>)
Shipped: <one line per Scope bullet>
Checks: test ✅ · lint ✅ · build ✅ · format ✅ · test:browser ✅/n-a
Follow-ups: <anything found but left out, or "none">
```

```text
BLOCKED: <ID> — <task title>
Why: <what stopped you>
Needs: <the decision, merge, or access that unblocks it>
```

---

## Track H — HTML documents

### Context

PR #113 (issue #112) adds `.html` / `.htm` files to the vault as a **read-only
presentation format**:

- they are listed in the tree and read verbatim through the API and MCP
  (`format` / `mimeType`);
- the web app renders them in an `<iframe sandbox="" srcdoc>` behind a
  no-network CSP, preserving each document's own design;
- they stay out of every Markdown pipeline.

This track turns that into a place to **host many HTML documents that agents
write**, that **fill the screen in their own design**, and that **can be found
and linked** — without weakening the isolation.

### Ground rules (security invariants — every task)

- **Never loosen the frame.** `HTML_PREVIEW_SANDBOX` stays empty (no `allow-*`
  token). The preview CSP keeps blocking all network loads. The frame makes
  **zero** network requests. Anything the document needs is fetched by the
  _app_ and inlined.
- **Prove it in a real browser.** A task that changes how HTML is rendered adds
  cases to `apps/web/browser/htmlSandbox.browser.test.ts`, and
  `npm run test:browser` stays green.
- **Markdown pipelines stay Markdown.** HTML never enters frontmatter, `#tags`,
  wikilink extraction, maintenance, schema validation, skills, or feedback
  unless a task says so explicitly.
- **Provenance is not optional.** Every HTML write reads `X-Actor`, appends an
  `AuditEntry`, and publishes a `VaultEvent`, exactly like Markdown.
- **Same confinement everywhere.** Every new endpoint goes through
  `PathResolver`: inside `CONTENT_ROOT`, no traversal, no hidden segments.

### Decisions (settled until the owner says otherwise)

- **D1 — Document colour.** A document's `<meta name="theme-color">` may tint
  **only the preview frame and its caption**. The tab bar and the rest of the
  app stay app-owned (issue #112).
- **D2 — Agent writes.** Agents may write HTML **directly** (audited) **and**
  via `propose_edit`. Guidance tells them to _propose_ reports a human will
  read.
- **D3 — Scripts.** No scripts in previews. `H8` is parked.

### Waves (what can run in parallel)

| Wave | Tasks             | Start when                               |
| ---- | ----------------- | ---------------------------------------- |
| 0    | H0                | now (alone — everything builds on it)    |
| 1    | H1 · H2 · H3      | H0 merged; the three run in parallel     |
| 2    | H4 · H5 · H6 · H7 | each task's own **Depends on** is merged |
| —    | H8                | parked (D3)                              |

File ownership at a glance. Tasks that can run at the same time touch different
files. The one shared file, `apps/api/src/routes/files.ts`, is split by
handler: H2 owns the write handlers, H3 the search ones, and H5 backlinks/graph.
Every task also appends its own section to `implementation.md` and the READMEs.
Expect small docs conflicts there, and resolve them by keeping both sides.

| Task | Main files it owns                                                                                                                             |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| H1   | `HtmlPreviewPane.tsx`, new `html/meta.ts`, `.html-pane*` CSS                                                                                   |
| H2   | write handlers in `routes/files.ts`, `pathResolver.ts`, `proposalStore.ts`, `apps/mcp/src/server.ts`, `ReviewPanel.tsx`, `FileTreeSidebar.tsx` |
| H3   | `index/vaultIndex.ts`, new `shared/htmlText.ts`, search handlers in `routes/files.ts`, `SearchDialog.tsx`, retrieval fixture                   |
| H4   | new `routes/assets.ts`, new `html/assets.ts`, new `HtmlLinksStrip.tsx`, small hook in `HtmlPreviewPane.tsx`                                    |
| H5   | `shared/markdown.ts` + `graph.ts` link resolution, backlinks/graph handlers, `remarkWikilinks.ts`, `KnowledgeGraph.tsx`                        |
| H6   | new `FolderGallery.tsx`, folder-view wiring in `App.tsx` / `GlobalLayout.tsx`                                                                  |
| H7   | new `docs/skills/html-report.md`, pointers in READMEs                                                                                          |

---

### H0 — Land PR #113 (read-only HTML documents)

**Status:** ✅ Done — PR #113

**Depends on:** —

**Owns:** PR #113's branch `claude/dreamy-dirac-af2rkf`

**Goal.** Make #113 mergeable so every other task can build on it.

**Scope**

- Merge `main` into `claude/dreamy-dirac-af2rkf`. Don't rebase or force-push:
  it's an open PR.
- Resolve the known conflicts in `README.md`,
  `apps/web/src/components/GlobalLayout.tsx`, and `docs/implementation.md`.
  They mostly come from the RocketReach removal (#111). Keep that removal and
  keep the HTML additions.
- Confirm the review finding about SVG animation re-pointing a link is fixed
  (commit `d41120d`) and covered by the browser fixture.
- Run every check, including `npm run test:browser`, and push to the PR
  branch. The owner merges.

**Tests.** The existing suites. No new behaviour.

---

### H1 — Viewer: full screen, device widths, document title, colour tint

**Status:** ✅ Done — PR #117

**Depends on:** H0

**Owns:** `apps/web/src/components/HtmlPreviewPane.tsx`, new
`apps/web/src/html/meta.ts`, the `.html-pane*` / `.html-preview-frame` rules in
`apps/web/src/styles.css`, their tests, and new cases in `apps/web/browser/`.

**Goal.** The open document can take over the screen, be checked at device
widths, and show its own name and colour.

**Scope**

1. **Full screen.** A labelled, keyboard-reachable "Full screen" button in the
   pane caption calls `requestFullscreen()` on the frame's wrapper. Esc exits.
   This happens from the app, so the sandbox stays empty: **don't** add
   `allowfullscreen` or any `allow-*`. Hide the button when the Fullscreen API
   is unavailable.
2. **Width presets.** Fit (default) · Desktop 1280 · Tablet 768 · Phone 390.
   Sets the frame's width (centred, with horizontal scroll when the pane is
   narrower), so the document's own media queries respond. Remember the choice
   in app state.
3. **Document metadata.** Pure helper `extractHtmlMeta(source)` →
   `{ title?, description?, themeColor? }`, parsed inertly with `DOMParser`.
   The caption shows the title (fallback: file name) and description. The
   frame's `title` attribute uses it. H6 reuses this helper.
4. **Colour tint (D1).** If `themeColor` is a valid colour
   (`CSS.supports('color', …)`), use it for the frame border and caption
   accent. It must reach ≥ 3:1 contrast against the pane background in both
   themes; reuse the contrast math behind `tabAccents.test.ts`. Otherwise no
   tint. The tab bar is untouched.

**Out of scope.** Sandbox/CSP changes, scripts, tree changes.

**Tests**

- `extractHtmlMeta`: missing, duplicate, and hostile values (`url(…)`,
  `expression(…)`, `var(--x)`, very long strings).
- Pane tests: button, presets, caption, tint applied and rejected.
- Browser: full screen and every preset still make zero requests; the attack
  fixture stays green.

---

### H2 — Agents (and humans) can write HTML

**Status:** ✅ Done — PR #118

**Depends on:** H0

**Owns:**

- In `apps/api/src/routes/files.ts`, the write handlers only:
  `handlePostFile`, `handlePutFile`, `handlePatchPath`, `handleDeletePath`,
  `handleCreateProposal`, `handleResolveProposal`.
- `apps/api/src/storage/pathResolver.ts`, `apps/api/src/storage/proposalStore.ts`.
- `apps/mcp/src/server.ts` and its README.
- In `apps/web`: `ReviewPanel.tsx`, `FileTreeSidebar.tsx`, `src/api/files.ts`.

**Goal.** HTML documents can be created, updated, moved, renamed, and deleted
through the API, MCP, the review queue, and the tree, with full provenance.
This is what makes "host many HTML documents" work without copying files by
hand.

**Scope**

- **API.** `POST`/`PUT /api/file`, `PATCH /api/path` (move/rename), and
  `DELETE /api/path` accept `.html` / `.htm`. Each one:
  - keeps the same etag concurrency (409 on stale);
  - reads `X-Actor`, writes an `AuditEntry`, and publishes a `VaultEvent`;
  - enforces a size cap for HTML bodies (default 5 MB → `413`).

  Renaming across formats (`.md` ↔ `.html`) is a `400`. `PATCH /api/file` ops
  and block reads stay Markdown-only (`400`).

- **Proposals.** `create` / `update` / `delete` proposals accept HTML paths.
  Approval applies through the same write path and honours `baseEtag`.
- **MCP.** `create_note`, `update_note`, `move_path`, `delete_path`, and
  `propose_edit` accept HTML paths, say so in their descriptions, and return
  `format`. `patch_note` stays Markdown-only. Don't add new tools.
- **Web, tree.** Rename, move, drag, and delete work for HTML. #113 disabled
  them.
- **Web, review tab.** An HTML proposal shows before and after as two
  `HtmlPreviewPane`s side by side, plus the source diff. Edit and Split stay
  disabled for HTML.

**Out of scope.** An in-app HTML editor.

**Tests**

- API, for every write path: create, update, stale-etag 409, move, cross-format
  rename 400, delete, size cap 413, audit actor, and event emitted.
- Proposal approve and reject for HTML.
- Fresh-clone MCP e2e creates, reads, and proposes an HTML document.
- `ReviewPanel` renders an HTML proposal.
- Update the #113 tests that asserted HTML writes are rejected.

---

### H3 — Make HTML searchable

**Status:** ✅ Done — PR #119

**Depends on:** H0

**Owns:** `apps/api/src/index/vaultIndex.ts` (and `retrievalEngine.ts` if
needed), new `packages/shared/src/htmlText.ts`, the search / semantic / hybrid /
context / think handlers in `apps/api/src/routes/files.ts`,
`apps/api/src/__tests__/fixtures/retrievalCorpus.ts` (append only),
`apps/web/src/components/SearchDialog.tsx`.

**Goal.** HTML reports turn up in text, semantic, and hybrid search, in
`get_context`, and in `think`, so a vault with many of them stays navigable.

**Scope**

- **Text extraction.** Pure `htmlToText(source)` → `{ title, text, headings }`:
  - drops `<script>`, `<style>`, `<template>`, comments, and all attributes;
  - decodes entities;
  - keeps heading structure so chunks get headings.

  Node has no `DOMParser`. Either write a small, well-tested extractor or add a
  tiny parser dependency (check its docs with Context7 first, and justify it in
  the PR).

- **Index.** `VaultIndex` chunks HTML from the extracted text and invalidates on
  HTML events. Every hit carries an additive `format: 'markdown' | 'html'`;
  existing clients are unaffected.
- **Results.** HTML hits flow through text search, semantic, hybrid,
  `get_context`, and `think`. Citations point at the path; HTML has no block
  anchors.
- **Opt-in embeddings.** The engine embeds HTML chunks like any other, with no
  special case.
- **Web.** Search results show the HTML badge and open the HTML preview.
- **Boundaries.** HTML stays out of tags, wikilinks, backlinks, the graph,
  maintenance, schema, skills, and feedback.

**Tests**

- `htmlToText`: script, style, and `data:` payloads are never indexed;
  entities; nested headings; empty or garbage input.
- Append at least two HTML cases to the golden retrieval fixture. Recall
  floors **must not drop**.
- Route tests for the `format` field and for invalidation after an HTML
  change.

---

### H4 — Documents made of several files: vault assets + links strip

**Status:** ✅ Done — PR #120

**Depends on:** H0, H1

**Owns:**

- API: new `apps/api/src/routes/assets.ts` (register its route with a single
  line in `files.ts`). Confine paths with the existing public
  `PathResolver.normalizeLogicalPath` + `ensureInsideRoot`, which already reject
  traversal and hidden segments. **Don't edit `pathResolver.ts`**: H2 owns it
  and may be in flight.
- Web: new `apps/web/src/html/assets.ts`, new
  `apps/web/src/components/HtmlLinksStrip.tsx`, a small hook in
  `HtmlPreviewPane.tsx`.
- New browser cases.

**Goal.** A report can use images, stylesheets, and fonts stored next to it,
and point at other documents, while the frame still makes zero requests.

**Scope**

1. **`GET /api/asset?path=`.** Read-only, through `PathResolver` (root
   confinement, hidden segments). Rules:
   - extension allowlist with fixed MIME types: png, jpg/jpeg, gif, webp, avif,
     svg, woff, woff2, ttf, otf, css;
   - per-file cap (default 5 MB) and no directory listing;
   - responses carry `X-Content-Type-Options: nosniff` and
     `Content-Security-Policy: sandbox`.
2. **App-side inliner.** `inlineAssets(source, documentPath, fetchAsset)` runs
   **before** `buildSandboxedSrcdoc`:
   - it resolves _relative_ `img[src|srcset]`, `source[srcset]`, SVG
     `image[href]`, `<link rel=stylesheet>` (→ inline `<style>`), and CSS
     `url()` in `<style>`, `style=""`, and inlined sheets (relative to the
     sheet);
   - each reference is resolved against the document's folder and inlined as a
     `data:` URI;
   - absolute and `//host` URLs are left alone (the CSP blocks them);
   - total and per-document caps apply. Over a cap, the reference is left as is
     and a notice is shown.

   The frame CSP is unchanged.

3. **Links strip.** The app parses the source's links inertly. Relative links
   that resolve to a vault `.md` / `.html` / `.htm` document are listed under
   the preview as buttons that open it. Clicks inside the frame stay inert.

**Out of scope.** Live refresh when an asset changes. Re-opening the document
refreshes it; document this in the README.

**Tests**

- Asset route: traversal, hidden path, disallowed extension, cap, MIME type,
  nosniff.
- Inliner unit tests.
- Browser: a folder fixture (document + css + png + font) renders styled. The
  frame makes **zero** requests; only the app's `/api/asset` fetches appear.
  Tell them apart by initiating frame.
- Links strip opens the target document.

---

### H5 — Link notes to HTML: wikilinks, backlinks, graph

**Status:** ✅ Done — PR #121

**Depends on:** H0, H3

**Owns:** wikilink resolution in `packages/shared/src/markdown.ts` and
`graph.ts`, `handleGetBacklinks` / `handleGetGraph` in
`apps/api/src/routes/files.ts`, `apps/web/src/markdown/remarkWikilinks.ts`,
`KnowledgeGraph.tsx`, `BacklinksPanel.tsx`.

**Goal.** HTML documents join the knowledge graph through the notes that point
at them. HTML itself is still never parsed for links.

**Scope**

- `[[reports/q3.html]]` and `[[reports/q3.html|label]]` resolve to the HTML
  document and open its preview. An explicit extension is required, so a bare
  `[[q3]]` keeps resolving to Markdown only.
- **Graph.** Linked HTML documents appear as leaf nodes (`format: 'html'`) with
  a distinct shape or colour. They have no outgoing edges.
- **Backlinks.** `GET /api/backlinks?path=x.html` lists the notes that link to
  it, and the Backlinks panel shows for HTML documents.
- **Maintenance.** A `[[x.html]]` that resolves is not a broken link. Orphan
  detection still ignores HTML.
- **Renames.** If H2 has merged, renaming an HTML document treats links to it
  the same way a Markdown rename does.

**Tests.** Shared resolver unit tests; graph and backlinks route tests;
maintenance broken-link test; web wikilink click opens the HTML preview.

---

### H6 — Folder gallery

**Status:** ✅ Done — PR #122

**Depends on:** H0, H1

**Owns:** new `apps/web/src/components/FolderGallery.tsx` (and its test), the
folder-view wiring in `App.tsx` / `GlobalLayout.tsx`, new `.folder-gallery*`
CSS.

**Goal.** A folder of many HTML documents is browsable at a glance.

**Scope**

- Selecting a folder shows a grid of cards for the documents directly inside
  it. Each card has a title and description (H1's `extractHtmlMeta`) and a
  live thumbnail.
- **Thumbnails** use the **same** `buildSandboxedSrcdoc` and empty sandbox,
  scaled down with CSS and `pointer-events: none`.
  - They build lazily, only for visible cards (IntersectionObserver).
  - Live thumbnails are capped (default 24); beyond that, placeholders show.
  - Source fetches are lazy, with a concurrency cap.
- Clicking or pressing Enter on a card opens the document. The grid is
  keyboard navigable.

**Tests.** Gallery unit tests (cards, lazy build, cap, open). Browser: a
gallery of the attack fixture makes zero requests.

---

### H7 — "HTML report" skill note for agents

**Status:** ✅ Done — PR #123

**Depends on:** H1, H2 (mention H4's folder assets if H4 has merged)

**Owns:** new `docs/skills/html-report.md`, pointer lines in `README.md` (_HTML
documents_ section) and `apps/mcp/README.md`.

**Goal.** Every agent writes HTML reports that render well first time.

**Scope**

- A `type: skill` note with the canonical sections: When to Use / Procedure /
  Pitfalls / Verification. It covers:
  - a single self-contained file, with `data:` images and fonts;
  - charts as **inline SVG**, never JS;
  - `<title>`, `<meta name="description">`, and `<meta name="theme-color">`;
  - `color-scheme` plus `prefers-color-scheme` for dark mode, and media queries
    for widths;
  - the size cap;
  - writing with `create_note` or `propose_edit`, and proposing anything a
    human will read (D2);
  - verifying with `read_note` (check `format: "html"`).
- Include a minimal, working template document.
- Explain how to install the skill into a vault: copy it in, or have an agent
  `propose_edit` it to `skills/html-report.md`.

**Tests.** The skill curator reports the note complete (no missing sections).
A test or a one-off check in the PR is fine.

---

### H8 — Opt-in scripts per folder

**Status:** ⏸ Parked (D3). Don't start without the owner's go-ahead.

**Why it's parked.** A per-folder switch could allow `sandbox="allow-scripts"`
(still an opaque origin, still no network via CSP) for JS-drawn charts. The
risk: a script can still navigate **its own frame** to an outside URL, and
Chromium's WebRTC can sidestep CSP. Either way it could leak the document's own
contents, though not the app's or other files'. Inline-SVG charts (H7) cover
most needs without that risk.

---

## Track T — Trust: undo and reliable answers

### Context

Agents write straight into the vault, and people act on what search and `think`
return. Four gaps make that risky. Each one was reproduced against the running
API:

- **No undo.** Once a document is overwritten or deleted, its old text is gone.
  The audit log says who did it and when, but keeps neither the text nor the
  reason. Deleting a folder erases its images too.
- **Replaced notes look current.** With an old decision ("we use MySQL") and a
  newer one that declares `supersedes`, `think` cited the old one first, scored
  it five times higher, and gave no warning.
- **Search misses plain questions.** Text search needs the whole query as one
  phrase, so "acme renewal terms" doesn't find `Acme renewal.md`. Semantic
  search ignores file names, breaks words at accents, and drops words in other
  alphabets.
- **No dates.** A note's own `date:` never reaches search results,
  `get_context`, or `think`, so a two-year-old price looks the same as last
  week's.

### Ground rules (every task)

- **Offline by default.** Everything here works with no model, no key, and no
  new dependency. Pure logic goes in `packages/shared`, with its tests in
  `apps/api`.
- **Provenance is not optional.** A new write path reads `X-Actor`, appends an
  `AuditEntry`, and publishes a `VaultEvent`, like every other write.
- **Internal files stay internal.** Nothing under `.fsbrain/` reaches the tree,
  search, the graph, `GET /api/file`, or `GET /api/asset`.
- **Responses only grow.** New fields are optional. Existing fields, tool names,
  and arguments keep their meaning.
- **Retrieval floors only go up.** Never lower one in `retrievalEval.test.ts`,
  and only append to `retrievalCorpus.ts`.
- **Leave `embeddableText` alone.** Vectors are cached by that text, so changing
  it makes every vault with embeddings on pay to embed all its notes again.

### Decisions (settled until the owner says otherwise)

- **D4 — Undo without Git.** Old text is kept in `.fsbrain/history/`. The app
  never runs Git, so undo works in any folder and never touches the owner's own
  repository.
- **D5 — Save first, then write.** If the old text can't be saved, the write is
  refused and the document stays as it was.
- **D6 — Limits.** Keep the newest 50 versions of each document and about 200 MB
  in all. Drop the oldest first, but never a document's newest version. Deleted
  files and folders stay for 30 days.
- **D7 — Who can read old text.** On a shared vault, history needs `readwrite`
  access, because it includes text someone chose to remove.
- **D8 — Replaced notes stay findable.** They are labelled and listed after the
  note that replaced them, never hidden.
- **D9 — Dates come from the note.** A note's date is what its frontmatter or
  file name says. Never present the file's modified time as its date: copying,
  syncing, or cloning a vault resets it.

### Waves (what can run in parallel)

| Wave | Tasks        | Start when                     |
| ---- | ------------ | ------------------------------ |
| 1    | T1 · T2 · T3 | now; the three run in parallel |
| 2    | T4           | T2 merged                      |

File ownership at a glance. Five files are shared, each split by function:

- `apps/api/src/routes/files.ts`: T1 owns the write handlers, T2 (then T4) the
  search, context, `think`, and backlinks handlers, and T3 only `rankByText`.
- `apps/mcp/src/server.ts`: T1 owns the write tools and `recent_activity`, T2
  (then T4) the retrieval tools.
- `packages/shared/src/index.ts`: T1 owns the audit types, T2 (then T4)
  `SearchMatch`.
- `packages/shared/src/think.ts` and `semantic.ts`: T3 owns how
  `uncoveredTerms` is computed, `tokenize`, and the TF-IDF index, T2 (then T4)
  the rest.

As in Track H, expect small conflicts in the docs, and resolve them by keeping
both sides.

| Task | Main files it owns                                                                                                                                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1   | new `storage/historyStore.ts`, new `routes/history.ts`, `fileRepository.ts`, `auth/verifier.ts`, `ActivityPanel.tsx`, the delete dialog in `GlobalLayout.tsx` |
| T2   | new `shared/supersession.ts`, `shared/schema.ts`, `index/vaultIndex.ts`, `think/synthesize.ts`, `SearchDialog.tsx`, `BacklinksPanel.tsx`                      |
| T3   | `shared/search.ts`, `shared/semantic.ts`, retrieval fixture and floors                                                                                        |
| T4   | new `shared/noteDate.ts`, then T2's handlers, types, and prompt                                                                                               |

---

### T1 — Undo: keep the text that a write replaces

**Status:** ✅ Done — PR #135

**Depends on:** —

**Owns:**

- New `apps/api/src/storage/historyStore.ts` and
  `apps/api/src/routes/history.ts` (register its routes with a single line in
  `files.ts`, like `routes/assets.ts`).
- In `apps/api/src/routes/files.ts`: `handlePostFile`, `handlePutFile`,
  `handlePatchFile`, `handlePatchPath`, `handleDeletePath`, `applyProposal`.
- `apps/api/src/storage/fileRepository.ts`, `requiredAccess` in
  `apps/api/src/auth/verifier.ts`, and `AuditAction` / `AuditEntry` in
  `packages/shared/src/index.ts`.
- The write tools and `recent_activity` in `apps/mcp/src/server.ts`.
- In `apps/web`: `ActivityPanel.tsx`, the delete dialog in `GlobalLayout.tsx`,
  `src/api/files.ts`.

**Goal.** Every change made through the API can be undone, and the Activity tab
says why it was made.

**Scope**

1. **Save, then write (D5).** `PUT`, `PATCH`, and approved updates store the
   exact text they replace before writing. Files are owner-only and written with
   a temp file plus rename, like `authStore.ts`. A dry run, a replayed
   `idempotencyKey`, or a write that changes nothing saves no version.
2. **Deletes move.** A deleted document or folder moves into the history instead
   of being erased, so a folder comes back whole, images included.
3. **Layout.** One file per version and no shared index file: the web API and
   each MCP server are separate processes that write to the same vault. Mirror
   the vault's paths, so renames stay cheap and a person can find and erase old
   text by hand.
4. **Renames.** Versions follow a document when it, or a folder above it, is
   renamed or moved. A new document at the old path starts with none.
5. **Limits (D6).** Apply them after a save, with no background job.
6. **Endpoints.**
   - `GET /api/history?path=` lists a document's versions, newest first, without
     their text. `GET /api/history?id=` returns one version or, for a deleted
     folder, the list of its files.
   - `POST /api/history/restore` with `{ id, etag? }` puts a version back. It
     passes the normal write checks, is audited as `restore`, publishes an
     event, and saves the text it replaces, so a restore can be undone too. It
     answers `409` on a stale `etag`, or when a deleted item's path is taken.
   - Both `GET`s need `readwrite` (D7). Check an id's format before using it in
     a file path.
7. **Reasons.** Create, update, patch, move, and delete accept an optional
   one-line `reason`, up to 500 characters (a query parameter on `DELETE`). The
   audit entry stores it with the id of the saved version. An approved proposal
   uses its `note`, cut to fit.
8. **MCP.** The write tools accept `reason` and ask for one in their
   descriptions. `recent_activity` returns it. Don't add new tools.
9. **Web.** The Activity tab shows the reason, opens the old text beside the
   current text, and offers Restore with a confirmation. Old HTML renders only
   through `HtmlPreviewPane`. The delete dialog stops saying "This action cannot
   be undone."
10. **Docs.** Say where old text is kept, for how long, and how to erase it for
    good. Someone who removes a password from a note needs to know.

**Out of scope.** Changes made outside the API (an editor, Git), Git sync,
line-by-line diffs, and a history panel per document.

**Tests**

- Restore gives back the exact original after a `PUT`, a `PATCH`, an approved
  update, a delete, and a delete of a folder with an image. Restored notes are
  searchable again.
- No version for a dry run, a replayed key, or an unchanged write. If saving
  fails, the write is refused and the document is unchanged.
- `409` on a stale `etag` and on a taken path. A restore can itself be undone.
- Versions survive renaming the document and its folder. A new document at the
  old path starts with none.
- Both limits and the 30-day rule, with a fixed clock.
- History never shows up in the tree, search, `GET /api/file`, or
  `GET /api/asset`. A malformed id is a `400`. A `read` identity gets `403`.
- `ActivityPanel`: reason, old text, restore. Fresh-clone MCP e2e: `reason`
  reaches `recent_activity`.

---

### T2 — Flag notes that have been replaced

**Status:** ⬜ Not started

**Depends on:** —

**Owns:**

- New `packages/shared/src/supersession.ts`, the schema pack in `schema.ts`, and
  one optional field on the result types in `packages/shared/src`.
- `apps/api/src/index/vaultIndex.ts` and `apps/api/src/think/synthesize.ts`.
- In `apps/api/src/routes/files.ts`: the search, semantic, hybrid, context,
  `think`, and backlinks handlers. `rankByText` is T3's.
- The search, `get_context`, `think`, and `get_backlinks` tool descriptions in
  `apps/mcp/src/server.ts`.
- In `apps/web`: `SearchDialog.tsx`, `BacklinksPanel.tsx`.

**Goal.** When one note replaces another, search and answers lead with the
current one and say so.

**Scope**

1. **Find replacements.** A note says what it replaces with
   `supersedes: "[[Old note]]"` in its frontmatter, or
   `[[Old note|rel:supersedes]]` in its text. `buildGraph` already turns both
   into typed links, so build the map from those and cache it in `VaultIndex`.
   Follow chains to the current note. Ignore loops, self-links, and missing
   targets.
2. **Label.** Search hits, context items, and citations gain an optional
   `supersededBy: string[]` with the paths of the current notes.
3. **Order (D8).** When both notes match, list the current one directly above
   the old one, and do it before `limit` cuts the list. Scores don't change.
4. **Answers.** When `get_context` or `think` returns a replaced note, it also
   returns a passage from the current one, even if that didn't match the
   question. If only one fits the budget, keep the current one. The synthesis
   prompt prefers it too.
5. **Schema.** Let every page type declare `supersedes`. Today the maintenance
   scan reports it as a problem on any typed note except a `decision`. Describe
   the relation, so agents that read `schema_pack` know when to use it.
6. **Backlinks.** `GET /api/backlinks` also returns `type` for links declared in
   frontmatter. The panel labels the new note "Replaced by", so someone who
   opens the old one sees it.
7. **Quick-switcher.** A replaced hit shows "Replaced by" and the new note's
   name.

**Out of scope.** Hiding or archiving old notes, guessing replacements from
similar text, and a flag on `GET /api/file`: that read would have to wait for
the index, which can call the embeddings provider.

**Tests**

- Helper: chain, loop, self-link, missing target, one note replaced by two, one
  note replacing two, an HTML target.
- An outdated decision and its replacement, through all five endpoints: label,
  order, and `think` citing the current note first, even when it didn't match.
- Without any `supersedes`, search and answers are exactly what they are today.
- The flag follows the new note as it is created, edited, and deleted.
- `validateVault` accepts `supersedes` on every type. Dialog and panel labels.

---

### T3 — Search by words and file names

**Status:** ⬜ Not started

**Depends on:** —

**Owns:** `packages/shared/src/search.ts`, the tokenizer and TF-IDF index in
`packages/shared/src/semantic.ts`, the `uncoveredTerms` part of
`assembleAnswerKit` in `packages/shared/src/think.ts`, `rankByText` in
`apps/api/src/routes/files.ts`, and the retrieval fixture and floors.

**Goal.** A question in plain words finds the right note, in any language, still
offline.

**Scope**

1. **Words, not one phrase.** Text search, and the text half of hybrid search
   and `think`, looks for the query's words in the body and the file name:
   - notes with the exact phrase stay on top, in today's order;
   - notes with every word come next;
   - only when there are none of either, notes with at least half of the words.

   The snippet shows the line that matches best.

2. **File names.** Words in a note's file name count in the TF-IDF ranking, more
   than words in the body. Counted the same, "acme renewal terms" still ranks
   `Globex.md` above `Acme renewal.md`.
3. **Any alphabet.** `tokenize` keeps letters from every script, and accents on
   Latin letters stop mattering (`migracion` finds `migración`). Split scripts
   written without spaces, such as Chinese and Japanese, with the built-in
   `Intl.Segmenter`. Text search and `uncoveredTerms` follow the same rules.
4. **Speed.** Prepare each note's text once, not on every query.

**Out of scope.** Typos, synonyms, and stopwords or stemming for other
languages. Response shapes and `#tag` search don't change.

**Tests**

- Raise the text-search recall and MRR floors from 0.4 to 0.9. On the current
  fixture both are 0.55 today, and a prototype scored 1.0 with hybrid search
  still at 1.0.
- Append golden cases: missing accents, Cyrillic, Chinese or Japanese, and words
  from a file name. For the last one, `Acme renewal.md` says "Signed for 24
  months. Net 45.", `Globex.md` says "The renewal terms are 12 months, net 30.",
  and "acme renewal terms" must return Acme first.
- An exact phrase ranks above scattered words.
- The output of `embeddableText` is pinned.
- Duplicate detection and the skill curator share `tokenize`. Two near-identical
  Cyrillic notes are now reported, and scores for plain English notes don't
  move.
- Two existing tests pin the old behaviour and need new expectations: "falls
  back to the first body line when only the filename matches" in
  `hybridSearch.test.ts`, and "keeps extracted sections in context and cites
  HTML by path without block anchors" in `htmlDocuments.test.ts`.

---

### T4 — Dates in answers

**Status:** ⬜ Not started

**Depends on:** T2 (same handlers and types)

**Owns:** new `packages/shared/src/noteDate.ts`, plus the handlers, result
types, synthesis prompt, and tool descriptions listed under T2.

**Goal.** Whoever reads an answer can see how old each source is.

**Scope**

1. **`noteDate(path, content)`** returns the date a note gives itself: `date`,
   then `updated`, then `created` in its frontmatter, then a date in its file
   name (`2026-09-14-standup.md`, `2026-01-planning.md`).
   - ISO dates only, kept as written: `2026-01` stays a month.
   - Impossible or ambiguous values (`2026-02-30`, `03/04/2026`) count as no
     date.
   - HTML documents only have their file name.
2. **Results.** Search hits, context items, and citations gain an optional
   `date`. A note without one has no field (D9).
3. **Today.** `get_context` and `think` also return `today`, the local date on
   the machine that runs the API. Pure helpers take it as an argument, like
   `scanVault`'s `now`.
4. **Answers.** The synthesis prompt gets both, and says how old a source is
   when sources disagree. The MCP descriptions tell agents to do the same.

**Out of scope.** Ranking newer notes higher, dates in HTML `<meta>` tags, and
showing dates in the web UI.

**Tests**

- Helper: each source and their order, a month, a timestamp with a time zone
  (keeps the written day), impossible and ambiguous values, and digits that
  aren't a date (`1200-10-widgets.md`).
- Routes, with a fixed clock and time zone: `date` and `today` are present, and
  late evening doesn't return tomorrow's date.
- A note without a date never shows its modified time.
- The synthesis prompt contains the dates.
