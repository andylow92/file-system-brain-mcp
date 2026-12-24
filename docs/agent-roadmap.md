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
