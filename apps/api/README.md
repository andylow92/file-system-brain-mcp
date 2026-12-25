# API

The API exposes filesystem-backed endpoints for GitHub-like tree browsing and Notion-style content editing.

**Document formats.** Markdown (`.md`) is the knowledge format: readable,
writable, and indexed. HTML (`.html` / `.htm`) supports whole-file writes,
moves, deletion, and review. HTML source over 5 MiB (5,242,880 UTF-8 bytes,
excluding JSON overhead) returns `413 validation_error` on create, update,
proposal submission, or approval. Markdown notes can link to HTML. Only Markdown
supplies frontmatter, IDs, tags and outgoing wikilinks. Maintenance, schema
validation, skills and feedback scan only Markdown content. Retrieval indexes
extracted HTML titles, headings and text. Search hits, context items, `think`
passages and citations include `format` (`"markdown"`
or `"html"`). HTML citations refer to the document path and may include a
heading. They never carry a block anchor.
The API never sanitises or rewrites HTML — the web UI isolates it at render
time (see the README's _HTML documents_ section). Folder moves and deletes stay
format-agnostic, so a folder that contains HTML moves or deletes as a whole.

## Access

The API has no login by default, so it limits who can reach it:

- It listens on `127.0.0.1` unless `HOST` is set. `HOST=0.0.0.0` opens it to
  your whole network.
- Every route returns `403 forbidden` when the `Host` header is not an IP
  address, `localhost`, the `HOST` value, or listed in `FSBRAIN_ALLOWED_HOSTS`
  (comma-separated). This stops DNS rebinding.
- Every route returns `403 forbidden` when a browser says the request comes from
  another site: an `Origin` that differs from `Host` and isn't an allowed host,
  or `Sec-Fetch-Site: cross-site`.

A reverse proxy should pass the original `Host` header through. Otherwise, list
its public hostname in `FSBRAIN_ALLOWED_HOSTS`. Clients that aren't browsers
(MCP, `curl`) only need a recognized `Host`. The guard is
`src/requestGuard.ts`. It runs on every route, before the optional SPIFFE auth.

## Endpoints

### `GET /health`

Credential-free liveness check. While auth is enabled, only exempt loopback
requests receive `contentRoot`. Turning off the loopback exemption always
redacts the path.

### Optional SPIFFE authentication

Auth starts disabled. `GET /api/auth` returns status and caller information.
Only exempt loopback callers and verified admins see `agents` or can submit
partial settings changes with `PUT /api/auth`. `POST /api/auth/test` accepts
`{ "token": "…" }` for a dry run against the saved configuration.

When enabled, non-exempt callers need a JWT-SVID or verified client certificate.
Unmatched identities get no access by default. Verified identities replace
`X-Actor` for attribution and cannot resolve proposals, even with admin access.
The loopback exemption applies only when `Host` (and `Origin`, if sent) also
name loopback. Saved settings changes are audited as `auth_update`. An
`auth.json` that exists but can't be used fails closed.
See [distributed auth](../../docs/distributed-auth.md) for key sources, TLS,
reverse proxies and recovery.

### `GET /api/tree?path=...`

Lists the directory tree recursively under the provided logical `path`.

- `path` is optional. Empty path (`""`) lists the content root.
- Lists folders plus supported documents only: `.md` notes and `.html` / `.htm`
  documents. Hidden entries (dotfiles / dot-dirs such as `.fsbrain/`) and every
  other extension are excluded.
- Each file node carries `format`: `"markdown"` or `"html"` (folders have none):

```json
[
  { "name": "notes", "path": "notes", "isDirectory": true, "children": [] },
  { "name": "q3.html", "path": "q3.html", "isDirectory": false, "format": "html" },
  { "name": "todo.md", "path": "todo.md", "isDirectory": false, "format": "markdown" }
]
```

Example:

```bash
curl "http://localhost:3001/api/tree?path=notes"
```

### `GET /api/file?path=...` (or `?id=...`)

Reads a Markdown note or HTML document.

- Address it by `path` (logical path under `CONTENT_ROOT`; `.md`, `.html`, or
  `.htm`) or a markdown note by `id` (frontmatter `id:`, when present — `?id=`
  never resolves to HTML). Any other extension → `400 invalid_path`.
- Path must resolve under `CONTENT_ROOT`; traversal, absolute, and hidden paths
  are rejected (`400 invalid_path`) for HTML exactly as for markdown.
- HTML is returned **verbatim** (byte-for-byte, UTF-8) — never sanitised,
  parsed for frontmatter, or converted.

Example:

```bash
curl "http://localhost:3001/api/file?path=notes/todo.md"
curl "http://localhost:3001/api/file?id=2f3a-stable"   # alternative
```

Response includes:

- `content`
- `lastModified`
- `etag` (for optimistic concurrency)
- `format` — `"markdown"` or `"html"`
- `mimeType` — `"text/markdown"` or `"text/html"`
- `id` — the note's stable id from frontmatter, when one is present (markdown only)

```json
{
  "path": "reports/q3.html",
  "content": "<!DOCTYPE html>…",
  "encoding": "utf-8",
  "lastModified": "2026-06-02T…",
  "etag": "9f2c…",
  "format": "html",
  "mimeType": "text/html"
}
```

Markdown responses include `format: "markdown"` and `mimeType: "text/markdown"`.
POST and PUT return the same document fields as GET for both formats.

### `GET /api/asset?path=...`

Returns raw bytes for a relative vault asset. The preview app uses this route
to inline assets before creating the sandboxed frame. Reopening the report
reads the assets again.

- The extension determines the MIME type. PNG, GIF, WebP and AVIF use
  `image/<extension>`, JPG/JPEG use `image/jpeg`, and SVG uses `image/svg+xml`.
  WOFF, WOFF2, TTF and OTF use `font/<extension>`. CSS uses `text/css`.
- Responses include `X-Content-Type-Options: nosniff`,
  `Content-Security-Policy: sandbox` and `Cache-Control: no-store`.
- Invalid paths, hidden segments, traversal, symlinks, multiply linked files,
  directories and unsupported extensions are rejected. Missing files return `404`. Files over
  5 MiB return `413`. Assets stay out of the document tree.

### `PUT /api/file`

Replaces an existing Markdown or HTML document. Granular `PATCH /api/file`
operations still reject HTML with `400 invalid_path`.

Request body schema:

```json
{
  "path": "notes/todo.md",
  "content": "# updated",
  "etag": "optional-current-etag",
  "lastModified": "optional-current-lastModified"
}
```

Optimistic concurrency:

- If `etag` is supplied and does not match current file `etag`, request fails with `409 stale_write`.
- If `lastModified` is supplied and does not match current file `lastModified`, request fails with `409 stale_write`.

The text this replaces is kept (see [Undo](#undo)). An optional `reason` says why.

Example:

```bash
curl -X PUT "http://localhost:3001/api/file" \
  -H "Content-Type: application/json" \
  -d '{"path":"notes/todo.md","content":"# Updated","etag":"abc123"}'
```

### `PATCH /api/file`

Applies a granular edit to an existing markdown file without rewriting the
whole note. Designed for agents that want to add a task, prepend a status
block, or rewrite one section.

Request body schema:

```json
{
  "path": "notes/todo.md",
  "op": { "type": "append", "text": "- buy milk" },
  "etag": "optional-current-etag",
  "lastModified": "optional-current-lastModified",
  "idempotencyKey": "optional-string",
  "dryRun": false,
  "reason": "optional, one line"
}
```

Address the note by `path` OR by `id` (frontmatter `id:`). Supported `op`
shapes:

- `{ "type": "append", "text": "..." }` — append `text` to the end of the note.
- `{ "type": "prepend", "text": "..." }` — insert `text` at the top, AFTER any
  YAML frontmatter block so metadata stays at the top of the note.
- `{ "type": "replace_section", "heading": "## Tasks", "body": "..." }` —
  replace the body under the first heading matching `heading` exactly, up to
  the next sibling-or-higher heading (or EOF). The heading line itself is
  preserved. Returns `404 not_found` when the heading is not present.
- `{ "type": "replace_block", "blockId": "claim-1", "body": "..." }` —
  replace the block (paragraph / list-item / heading section) carrying the
  `^block-id` anchor. The anchor is re-attached to the replacement so future
  reads can still address the block. Returns `404 not_found` when no anchor
  with that id exists.
- `{ "type": "ensure_id", "id": "optional-uuid" }` — ensure the note has a
  stable `id:` in its frontmatter. If `id` is omitted, a fresh UUID is
  generated. Idempotent: a second call returns the existing id without
  rewriting the file or recording a new audit entry.

Optimistic concurrency mirrors `PUT /api/file`: pass `etag` (or
`lastModified`) to refuse the patch if the file changed under you (`409
stale_write`).

Idempotency: pass `idempotencyKey` so a retried request (e.g. after a network
blip) is a no-op — the original response is replayed without writing again
or recording a second audit entry. Keys are held in memory and reset on API
restart.

Dry run: pass `"dryRun": true` to receive the resulting content without
writing the file or recording an audit entry. The response sets
`dryRun: true`; its `etag` / `lastModified` describe the current (unchanged)
file, while `content` is the would-be result.

Example:

```bash
curl -X PATCH "http://localhost:3001/api/file" \
  -H "Content-Type: application/json" \
  -H "X-Actor: agent:mcp" \
  -d '{"path":"notes/todo.md","op":{"type":"append","text":"- buy milk"}}'
```

### `POST /api/file`

Creates a new Markdown or HTML document, including parent directories. An existing path returns `409 conflict`.
Takes an optional `reason`.

Request body schema:

```json
{
  "path": "notes/new-page.md",
  "content": "# New Page"
}
```

Example:

```bash
curl -X POST "http://localhost:3001/api/file" \
  -H "Content-Type: application/json" \
  -d '{"path":"notes/new-page.md","content":"# New Page"}'
```

### `POST /api/dir`

Creates a directory (recursive mkdir).

Request body schema:

```json
{
  "path": "notes/projects"
}
```

Example:

```bash
curl -X POST "http://localhost:3001/api/dir" \
  -H "Content-Type: application/json" \
  -d '{"path":"notes/projects"}'
```

### `PATCH /api/path`

Moves/renames a path. On both PATCH and DELETE, set the query parameter `includeFormat=1`
to request the affected file's `format`. Directories omit it even if their
names end in a document extension.

Request body schema:

```json
{
  "fromPath": "notes/old.md",
  "toPath": "notes/archive/old.md"
}
```

Supports directories, Markdown, and HTML. Renames between `.htm` and `.html`
are valid. Switching between Markdown and HTML returns `400 invalid_path`.
For files, an optional `etag` in the body rejects stale moves with `409 stale_write`.
Takes an optional `reason`. Old versions move with the document or folder.

Example:

```bash
curl -X PATCH "http://localhost:3001/api/path" \
  -H "Content-Type: application/json" \
  -d '{"fromPath":"notes/old.md","toPath":"notes/archive/old.md"}'
```

### `DELETE /api/path?path=...&recursive=...`

Deletes a Markdown file, HTML document, or directory. For files, an optional
`etag` query parameter rejects stale deletes with `409 stale_write`.

- `path` (required): file or directory path.
- `recursive` (optional): `true`/`1` to recursively delete non-empty directories.
- `reason` (optional): why, in one line.

Nothing is erased yet: what you delete can be put back for 30 days (see [Undo](#undo)).

Example:

```bash
curl -X DELETE "http://localhost:3001/api/path?path=notes/archive&recursive=true"
```

### `GET /api/backlinks?path=...`

Lists Markdown notes that link to `path` via `[[wikilinks]]`. For an HTML
target, use its full path, e.g. `/api/backlinks?path=reports/q3.html`.
The link must specify `.html` or `.htm`. Bare names resolve only to Markdown.
Returns `Backlink[]` (`{ path, name, type? }`). `type` is the link's relation:
`supports` for `[[Target|rel:supports]]`, or the name of the frontmatter field that
holds the link. If a note links with several relations, `supersedes` wins, then the
first one in its frontmatter, then the first in its text. A backlink with
`type: "supersedes"` comes from a note that says it [replaces](#replaced-notes) this one.
Two notes that say so of each other both get it, although search treats neither as
replaced.

### `GET /api/graph`

Returns the whole vault wikilink graph — `GraphData`
(`{ nodes, edges }`) — built from the same `[[wikilink]]` extraction +
resolution as `/api/backlinks`, served from the cached index (no per-call
vault re-read). `.fsbrain/` is excluded. Read-only (emits no `VaultEvent`).

- `nodes` include linked HTML documents as leaves with `format: "html"`, a
  filename label including its extension, empty `tags` and no outgoing edges.
  Unlinked HTML documents are omitted.
- Markdown nodes retain `{ id, label, tags, type?, unresolved? }`. A real note's `id` is its
  logical path; `label` is the basename without `.md`. `type` is the note's
  declared frontmatter `type:` (normalized to lowercase, e.g. `person`), present
  only for real notes that declare one — resolve it to a colour/label via the
  schema pack (`GET /api/schema`). An unresolved link target (a `[[wikilink]]`
  that resolves to no document) is included as a distinct placeholder node with
  `unresolved: true` and empty `tags`.
- `edges`: `{ source, target, type? }`. `source`/`target` are node ids;
  `type` carries the typed relation from `[[Target|rel:supports]]` when present.
  Self-links and duplicate edges are dropped. When a pair is connected by both a
  typed edge and a bare untyped body mention, the redundant untyped edge is
  collapsed away (a formal relation subsumes a prose mention); distinct typed
  edges between the same pair are all kept.
- **Self-wiring from frontmatter.** Any frontmatter field whose value contains a
  `[[wikilink]]` becomes a typed edge with the **field name as `type`** — so
  `related: [[Foo]]` yields `{ source, target: "Foo.md", type: "related" }` with
  no manual `[[Foo|rel:related]]` in the body. Presence of `[[...]]` is the
  signal, so plain scalars (`type: person`, `tags: [a, b]`) never wire an edge; a
  link carrying its own `rel:` type overrides the field name. Inline
  (`related: [[Foo]], [[Bar]]`) and YAML block-list forms are both recognised.

```json
{
  "nodes": [
    { "id": "claim.md", "label": "claim", "tags": ["thesis"] },
    { "id": "evidence.md", "label": "evidence", "tags": [] },
    { "id": "ghost", "label": "ghost", "tags": [], "unresolved": true }
  ],
  "edges": [
    { "source": "claim.md", "target": "evidence.md", "type": "supports" },
    { "source": "claim.md", "target": "ghost" }
  ]
}
```

### `GET /api/schema`

Returns the vault's **schema pack** — `{ pageTypes }` — the canonical note
`type:` values with their colours and allowed typed relations. Static (the
built-in `DEFAULT_SCHEMA_PACK`), so it takes no vault read and emits no
`VaultEvent`. Agents use it to author well-typed notes; the Graph view uses the
colours; the dream-cycle maintenance scan validates notes against it and reports
violations as report-only `schema` findings (it never auto-edits frontmatter).

- `pageTypes`: `{ type, label, color, description, relations }[]`. `type` is the
  canonical (lowercase) `type:` value; `relations` is `{ name, targetTypes?,
description? }[]` — the typed **frontmatter** relations a note of that type may
  declare, with an optional allowed target-type constraint. Every type allows the
  universal `related` association, and `supersedes` for a note that
  [replaces](#replaced-notes) an older one.

```json
{
  "pageTypes": [
    {
      "type": "meeting",
      "label": "Meeting",
      "color": "#b58bc4",
      "description": "Notes from a meeting or call.",
      "relations": [
        { "name": "related" },
        { "name": "supersedes", "description": "An older note this one replaces. …" },
        { "name": "attendees", "targetTypes": ["person"] },
        { "name": "about", "targetTypes": ["topic", "project"] }
      ]
    }
  ]
}
```

### `GET /api/block?path=...&block=<id>` (or `?id=<note-id>&block=<id>`)

Reads a single block (paragraph / list-item / heading section) carrying the
`^block-id` anchor, plus a few lines of surrounding context. Address the note
by `path` or by stable `id`. Returns `404 not_found` when the anchor is not
present. Markdown only (`.html` → `400 invalid_path`), like `/api/block-anchors`.

```json
{
  "path": "notes/idea.md",
  "blockId": "claim-1",
  "startLine": 5,
  "endLine": 5,
  "text": "A claim worth citing.",
  "context": "Intro paragraph.\nA claim worth citing.\nClosing note.",
  "etag": "abc123",
  "lastModified": "2026-06-02T..."
}
```

### `GET /api/block-anchors?path=...` (or `?id=<note-id>`)

Lists every `^block-id` anchor in a note (id, 1-based line, line text). Useful
for an agent to discover stable addresses before patching by block.

### `GET /api/search?q=...&tag=...&limit=...`

Full-text search covers filenames, Markdown bodies and extracted HTML text.
HTML skips scripts, styles, templates, comments, attributes and `data:` URIs.
Its `line` refers to extracted text and `tags` is empty. Tag filters only match
Markdown. At least one of `q` or `tag` is required. Returns `SearchMatch[]`
(`{ path, format, name, score, snippet, line, tags, supersededBy? }`) sorted by
score, except that a [replaced note](#replaced-notes) comes after its replacement.

```bash
curl "http://localhost:3001/api/search?q=roadmap"
curl "http://localhost:3001/api/search?tag=project"
```

#### Replaced notes

A note says that it replaces an older one in its frontmatter, or with a typed link in
its text (`[[Use MySQL|rel:supersedes]]`):

```markdown
---
supersedes: '[[Use MySQL]]'
---
```

`/api/search`, `/api/semantic-search`, `/api/hybrid-search`, `/api/context` and
`/api/think` then lead with the current note:

- **Label.** Hits, passages and citations from the old note carry
  `supersededBy: string[]`, the paths of the current notes. A chain is followed to its
  end: if C replaces B and B replaces A, both A and B are labelled with C.
- **Order.** If both match, the current note is listed directly above the old one, unless
  it already ranks higher. This happens before `limit` cuts the list. Scores don't change,
  so a list can have a lower score above a higher one.
- **Answers.** `/api/context` and `/api/think` put a passage from the current note before
  the old one, even if it didn't match the question. If only one fits the budget, the
  current one stays. If that passage is longer than what is left of the budget, it is cut
  to fit, and the bundle ends there.

Links that form a loop, point to the note itself or have no target are ignored. Links
resolve as they do everywhere else, so a path that no longer exists falls back to a note
with the same file name. A link to one heading (`[[Handbook#Expenses]]`) still replaces
the whole note. The old note stays in the vault and in every list. An HTML document can be
replaced, but can't replace anything, because links are only read from Markdown.

### `GET /api/skills?q=...`

List the vault's **skill notes** — procedural playbooks marked with frontmatter
`type: skill`. `name` comes from frontmatter `name:`, else the first heading,
else the filename; `description` from frontmatter `description:`, else the
first body paragraph line. Optional `q` filters by a case-insensitive substring
over name, description, path, and tags. Returns `SkillSummary[]`
(`{ path, name, description, tags }`) sorted by name. Reading a skill is a
plain `GET /api/file`; creating or updating one should go through the proposal
queue so a human signs off.

```bash
curl "http://localhost:3001/api/skills"
curl "http://localhost:3001/api/skills?q=release"
```

### `GET /api/skills/curator?duplicateThreshold=...&staleAfterDays=...`

A **report-only** curator pass over the vault's skill notes (Phase 1 of the
Hermes-inspired "skill curator"). Deterministic and offline — it **files
nothing**; to act on a finding, `POST` a `propose_edit`/proposal so a human
signs off. Returns `{ findings: SkillCuratorFinding[] }` where each finding is
one of:

- `incomplete` — the skill is missing canonical sections (When to Use /
  Procedure / Pitfalls / Verification). Carries `missingSections` and an
  `update` **suggestion** that appends stubs (never rewrites existing content).
- `duplicate_skill` — two skills whose bodies are near-duplicates (note-level
  TF-IDF cosine ≥ `duplicateThreshold`, default `0.8`); carries `score`.
  Report-only (a merge is a human judgement).
- `stale_skill` — a skill unchanged for more than `staleAfterDays` (default
  `60`), derived from file mtime. Report-only.

A skill with frontmatter `pinned: true` is exempt from `duplicate_skill` and
`stale_skill` (but is still checked for `incomplete`). `duplicateThreshold`
(0–1) and `staleAfterDays` (positive integer) override the defaults; anything
unparseable is ignored.

```bash
curl "http://localhost:3001/api/skills/curator"
curl "http://localhost:3001/api/skills/curator?duplicateThreshold=0.75&staleAfterDays=30"
```

### `GET /api/semantic-search?q=...&limit=...`

Ranks Markdown passages and extracted HTML sections against the required `q`
by TF-IDF cosine similarity by default. Opt-in embeddings use the same chunks.
Returns `SemanticHit[]` (`{ path, format, heading?, snippet, score, chunkIndex,
supersededBy? }`) sorted by score, with [replaced notes](#replaced-notes) after their
replacement.

```bash
curl "http://localhost:3001/api/semantic-search?q=how%20do%20backups%20work"
```

Internally, both `/api/search` and `/api/semantic-search` read through an
in-memory cached index (chunks + IDF computed once, reused across queries and
rebuilt when a document changes), so retrieval no longer re-reads the whole vault
per request. Ranking is identical to reading the vault fresh each time.

### `GET /api/hybrid-search?q=...&limit=...`

**Hybrid retrieval.** Runs both the lexical (`/api/search`) and semantic
(`/api/semantic-search`) engines and fuses their rankings by **Reciprocal Rank
Fusion** (`hybrid.ts`), so a note found by either — or modestly by both — ranks
well without normalizing the engines' non-comparable scores. `q` is required.
Returns `HybridHit[]` (`{ path, format, name, score, snippet, heading?, line, tags,
sources, supersededBy? }`, where `sources` is a subset of `["text","semantic"]`) sorted
by the fused score, with [replaced notes](#replaced-notes) after their replacement; the
exact lexical line is preferred as the display snippet. Reads through the same cached
index, and runs locally with no API key.

```bash
curl "http://localhost:3001/api/hybrid-search?q=backup%20restore%20procedure"
```

### `GET /api/context?q=...&path=...&budget=...`

Assembles a token-budgeted **context bundle** — the passages an agent should
read before answering or editing. It uses the same ranking engine as semantic
search and runs offline by default.

- `q` (required): the query to retrieve passages for.
- `path` (optional) adds the focus document's chunks as **neighbor** context.
  Markdown notes also get backlink excerpts.
- `budget` (optional): approximate token budget (default `2000`). Tokens are
  approximated as `ceil(chars / 4)` — no tokenizer dependency.

Assembly: take the top query-ranked chunks (`kind: "match"`), then — if `path`
is given — the focus note + backlink neighbors (`kind: "neighbor"`); de-dupe by
path+heading+text, pack in priority order, and stop when the budget is hit. A passage
from a [replaced note](#replaced-notes) has `supersededBy` and follows one from the
current note. If that one didn't match the query, its `kind` is `"neighbor"`.

Returns a `ContextBundle` (from `@repo/shared`):

```json
{
  "query": "how do backups work",
  "focusPath": "ops/backups.md",
  "tokenBudget": 2000,
  "usedTokens": 184,
  "items": [
    {
      "path": "ops/backups.md",
      "format": "markdown",
      "heading": "Backup strategy",
      "text": "Snapshots run nightly…",
      "score": 0.42,
      "kind": "match"
    },
    {
      "path": "ops/runbook.md",
      "format": "markdown",
      "text": "See [[backups]] before a restore…",
      "score": 0,
      "kind": "neighbor"
    }
  ],
  "truncated": false
}
```

```bash
curl "http://localhost:3001/api/context?q=how%20do%20backups%20work&budget=1500"
curl "http://localhost:3001/api/context?q=restore&path=ops/backups.md"
```

The bundle-shaping (token estimation, de-dupe, budget packing) lives as pure,
tested helpers in `@repo/shared` (`context.ts`).

### `GET /api/think?q=...&path=...&budget=...&synthesize=...`

The **brain layer**: turns a question into a grounded, cited **answer kit**
instead of raw pages. It runs hybrid retrieval (fuse lexical + semantic by RRF),
assembles a token-budgeted context bundle from the fused passages, and returns
numbered citations + an **offline gap analysis** via the pure `assembleAnswerKit`
(`@repo/shared` `think.ts`). `q` is required (`422` otherwise). Reads through the
cached index — no extra vault read.

- `q` (required): the question to answer.
- `path` (optional) adds citable **neighbor** context from the focus document
  and, for Markdown, its backlinks.
- `budget` (optional): approximate token budget for the gathered passages
  (default `2000`).
- `synthesize` (optional): `1`/`true` to also return a synthesized prose
  `answer`. **Stays fully offline by default** — the answer is only produced when
  an OpenRouter key is configured **server-side** (`OPENROUTER_API_KEY`; model via
  `OPENROUTER_MODEL`, default `anthropic/claude-3.5-sonnet`). With no key, this
  flag is ignored and the request never fails; the agent calling the MCP tool is
  itself the LLM and composes the final cited answer from the kit. With SPIFFE
  auth enabled, this flag needs `readwrite` access.

Returns an `AnswerKit` (from `@repo/shared`), optionally with `answer`:

```json
{
  "query": "how do backups work",
  "passages": [
    {
      "path": "ops/backups.md",
      "format": "markdown",
      "heading": "Strategy",
      "text": "Snapshots run nightly…",
      "score": 0.42,
      "kind": "match"
    }
  ],
  "citations": [
    {
      "n": 1,
      "path": "ops/backups.md",
      "format": "markdown",
      "heading": "Strategy",
      "block": "claim-1",
      "score": 0.42,
      "kind": "match",
      "excerpt": "Snapshots run nightly…"
    }
  ],
  "gaps": {
    "weakCoverage": false,
    "topScore": 0.42,
    "threshold": 0.1,
    "uncoveredTerms": ["offsite"]
  },
  "coverage": { "citations": 1, "notes": 1, "topScore": 0.42 }
}
```

Each `citations[].block` is the passage's block-anchor **id only** — the bare
`claim-1`, not the on-page `^claim-1` marker — so it can be passed straight to
`/api/block?block=`. It is present only when the passage carries an anchor.

A citation from a [replaced note](#replaced-notes) has `supersededBy`, and the current
note is cited before it. With `synthesize=1`, the model is told to answer from the
current one.

The gap analysis is deterministic and computed with **no model**: `weakCoverage`
is true when the best match score is below `threshold` (or nothing matched), and
`uncoveredTerms` lists query terms (stem-compared) that no passage supports.

```bash
curl "http://localhost:3001/api/think?q=how%20do%20backups%20work"
curl "http://localhost:3001/api/think?q=restore&path=ops/backups.md&synthesize=1"
```

### `GET /api/audit?path=...&limit=...`

Returns the provenance/audit trail (`AuditEntry[]`, newest first), optionally
filtered to a single `path`. An entry has a `reason` if the author gave one, and
a `versionId` if the change replaced or deleted something (see [Undo](#undo)).

### `GET /api/history?path=...` or `?id=...`

Reads what a change replaced or deleted. On a shared vault, both forms need
`readwrite`, because old text includes what someone chose to remove.

- `?path=` lists the versions of one document, newest first and without their
  text: `HistoryVersion[]` (`{ id, path, ts, size, format }`). If nothing is at
  that path now, deleted documents that were there are listed too, with
  `deleted: true`.
- `?id=` returns one version (a `versionId` from the audit trail) with its exact
  `content`. For a deleted folder it returns `files`, the paths inside it, instead.

A malformed id is a `400`. An id that is no longer kept is a `404`.

### `POST /api/history/restore`

Puts a version, or a deleted document or folder, back.

```json
{
  "id": "20261224T092431000Z-1f2e3d4c5b6a",
  "etag": "optional-current-etag"
}
```

It is audited as `restore`, publishes an event, and keeps the text it replaces, so
a restore can be undone too. Returns the restored document, or `{ path }` for a
folder. It answers `409` when:

- `etag` doesn't match the current file (`stale_write`);
- something else is now at a deleted item's path (`conflict`);
- the version belongs to a document that was deleted later (`conflict`). Restore
  the deleted document first. Its versions come back with it.

```bash
curl "http://localhost:3001/api/history?path=notes/todo.md"
curl -X POST "http://localhost:3001/api/history/restore" \
  -H "Content-Type: application/json" \
  -d '{"id":"20261224T092431000Z-1f2e3d4c5b6a"}'
```

### `GET /api/questions?limit=...&minCount=...`

The **question log**: every `/api/think` query is persisted with its offline
gap signal (`weakCoverage` + `uncoveredTerms`, attributed via `X-Actor`) to
`CONTENT_ROOT/.fsbrain/questions.jsonl`, beside the audit log. Returns
`{ entries, gaps }`: the most recent `QuestionEntry[]` (newest first, default
limit 50) and the recurring `KnowledgeGap[]` distilled from the **whole** log —
terms left uncovered by at least `minCount` questions (default 2), sorted by
frequency (`{ term, count, queries, lastTs }`). A recurring gap is a
demand-driven prompt for what note to write next. Logging is best-effort and
never fails the `think` call itself. Questions from identities with `read`
access are answered but not logged.

```bash
curl "http://localhost:3001/api/questions"
curl "http://localhost:3001/api/questions?limit=10&minCount=3"
```

### `GET /api/events`

A [Server-Sent Events](https://developer.mozilla.org/docs/Web/API/Server-sent_events)
stream (`Content-Type: text/event-stream`) of live vault changes, so a client
(the web UI) reflects what an agent — or another process — does the instant it
happens, without polling. Each change is sent as a single frame:

```
data: {"type":"created","path":"notes/idea.md","actor":"agent:mcp","ts":"2026-06-03T...","source":"api"}
```

The payload is a `VaultEvent` (from `@repo/shared`):

- `type` — `created` | `updated` | `moved` | `deleted` | `dir_created` |
  `proposal_created` | `proposal_resolved` | `auth_updated`.
- `path` — logical path affected (source path for moves).
- `toPath` — destination path, for `moved` events.
- `actor` — who caused it (`human`, `agent:mcp`, …); `external` for out-of-band
  edits picked up by the watcher.
- `ts` — ISO timestamp.
- `source` — `api` (published by a route handler alongside its audit write) or
  `watch` (published by the filesystem watcher for edits that never went through
  the API: a direct file edit, `git`, another process).

Implementation notes:

- Events come from an in-process `EventBus`. Every mutating handler publishes to
  it right where it records the audit entry, so the stream and the audit log
  never diverge.
- A filesystem watcher (`fs.watch`, recursive) covers out-of-band edits. It
  ignores the hidden `.fsbrain/` dir (and every dotfile / dot-dir) and anything
  that isn't a supported document — `.md`, `.html`, `.htm` all emit events, so
  an HTML report regenerated on disk refreshes the open preview — and de-dupes
  against API-originated writes so a single change does not double-fire.
- The stream sends periodic heartbeat comments to keep the connection alive and
  cleans up on client disconnect. The route is never buffered or compressed.
- Access is checked again before every frame, heartbeats included. The stream
  ends once its caller would no longer be admitted.
- No CORS headers are set, matching the rest of the API. The web client reaches
  it same-origin via the Vite dev proxy; a cross-origin deployment would need
  CORS. The web UI doesn't send SPIFFE credentials, so with auth enabled use it on
  the hub itself.

```bash
curl -N "http://localhost:3001/api/events"
```

### Edit proposals (review queue)

Agents can propose Markdown and HTML changes for human approval. The Review tab shows sandboxed HTML previews alongside the source comparison.

- `POST /api/proposals` — create a proposal. Body: `{ action: "create"|"update"|"delete",
path, content?, baseEtag?, note?, category? }`. `content` is required for create/update;
  `baseEtag` (from a prior read) guards updates and deletes on approval. The optional
  `category` is a grouping key for review-queue stats (see below). The proposer is the
  `X-Actor` header. Returns the `EditProposal` (status `pending`).
- `GET /api/proposals?status=pending|approved|rejected` — list proposals (newest first).
- `GET /api/proposals/stats` — **review-queue learning**: returns
  `{ categories, recommendations }`. `categories` is the per-category approve/reject
  tally (`{ category, approved, rejected, pending, resolved, total, approvalRate }`,
  grouped by each proposal's `category` or, when absent, `actor:action`).
  `recommendations` are bounded threshold nudges derived from those rates (today: the
  dream-cycle duplicate-detection cosine, which `/api/maintenance/scan` adopts on its
  own once enough proposals are resolved). Read-only — it files and resolves nothing.
  Pure helper: `@repo/shared` `proposalStats.ts` (`summarizeOutcomes`,
  `recommendThreshold`).
- `POST /api/proposals/resolve` — body `{ id, decision: "approve"|"reject" }`. Approving
  applies the edit (recorded in the audit log as the **proposing** actor) and marks the
  proposal `approved`; rejecting discards it. Both destructive actions (`update`,
  `delete`) honor `baseEtag` and return `409 stale_write` if the file changed since the
  proposal was made. **Resolution is the human's action**; the resolver is taken from
  `X-Actor` (default `human`) and requests with an `agent:` actor are rejected `403`.
  With auth off (the default) this is convention-level, because `X-Actor` is
  unauthenticated; the MCP server also omits a resolve tool. With SPIFFE auth on, every
  verified identity is rejected `403`, admins included. Proposals are
  stored under `CONTENT_ROOT/.fsbrain/proposals/`.

```bash
# Agent proposes an edit
curl -X POST "http://localhost:3001/api/proposals" \
  -H "Content-Type: application/json" -H "X-Actor: agent:mcp" \
  -d '{"action":"update","path":"notes/todo.md","content":"# Updated by agent","note":"tidy up"}'

# Human approves it
curl -X POST "http://localhost:3001/api/proposals/resolve" \
  -H "Content-Type: application/json" \
  -d '{"id":"<proposal-id>","decision":"approve"}'
```

### Maintenance (the "dream cycle")

A scan that finds vault-hygiene problems and files each actionable one as an
**edit proposal** a human approves in the Review tab — reusing the proposal queue
above. It runs fully offline (no model, no API key) over the cached `VaultIndex`
(no extra vault read). The detector is a pure, deterministic helper in
`@repo/shared` (`maintenance.ts`, `scanVault`). It detects:

- `broken_link` — a `[[wikilink]]` that resolves to no document. Missing Markdown
  targets get a stub proposal. Missing HTML targets are report-only.
- `orphan` — a note with no inbound and no outbound **resolved** wikilinks
  (an isolated node). Report-only (no suggestion).
- `duplicate` — a pair of notes whose note-level TF-IDF cosine is ≥ a threshold.
  Suggestion (conservative): an `update` proposal appending a
  `> See also [[other]]` cross-link — never a merge.
- `stale` — a **load-bearing** note (≥ 3 inbound `[[wikilinks]]`, i.e. heavily
  cited) whose file mtime is older than 90 days: old + relied-upon is the
  highest-risk content, surfaced for an "is this still accurate?" review.
  Report-only (no suggestion). The server feeds `scanVault` a `now` reference
  and per-note mtimes (`modifiedAt`); a note with no readable mtime is never
  flagged. (Reads aren't logged, so inbound-citation count is the deterministic
  stand-in for "how often retrieved".)
- `schema` — a note that violates the **schema pack** (`GET /api/schema`): an
  unknown `type:`, a recognized **frontmatter** relation used on a type that
  doesn't allow it (an unknown field name is treated as the vault's own metadata
  and left alone), or a relation pointing at the wrong kind of note. Report-only
  (no suggestion) — the fix is a human editing frontmatter. The server passes
  `DEFAULT_SCHEMA_PACK` to `scanVault`; the validation itself is pure (`schema.ts`
  `validateVault`).

Each finding is `{ kind, paths, detail, score?, suggestion? }`, where
`suggestion` (when present) is a safe, reversible `{ action, path, content?,
note }` that maps 1:1 onto a proposal.

- `GET /api/maintenance` — a **dry preview**: returns `{ findings }`; files
  nothing.
- `POST /api/maintenance/scan` — files each finding's suggestion as a proposal
  (attributed to the `agent:maintenance` actor) and returns
  `{ findings, proposalsFiled, tuning? }`. **Self-tuning**: before scanning it
  reads the review queue's `maintenance:duplicate` approve/reject history (via
  `proposalStats.ts`) and nudges the duplicate-detection threshold — raising it
  when the human keeps rejecting cross-links (fewer, more confident matches),
  lowering it when they keep approving. Below the sample floor it uses the
  default; the applied nudge (if any) is echoed back as `tuning`. The human
  stays the gate — only the propensity to propose changes. **Idempotent**: a
  suggestion whose
  `action`+`path` already matches a still-relevant proposal — `pending` (awaiting
  review) or `rejected` (the human already declined it) — is skipped, so
  re-running never spams the Review queue and never re-surfaces a rejected fix. An
  `update` suggestion (the duplicate
  cross-link) is stamped with the target note's current `baseEtag`, so approving
  it after the note changed returns `409 stale_write` rather than overwriting the
  edit. Resolution stays human-only — the scan only proposes; it never applies an
  edit.

Scheduling is on-demand by default. Setting `MAINTENANCE_INTERVAL_MS` to a
positive number makes `createServer` also run the scan on that interval (the
timer is `unref`'d so it never keeps the process alive); leave it unset to
disable. Contradiction detection is intentionally out of scope for v1 (it needs
an LLM, which would break the offline guarantee).

```bash
curl "http://localhost:3001/api/maintenance"                  # preview, files nothing
curl -X POST "http://localhost:3001/api/maintenance/scan"     # scan + file proposals
```

### Outreach feedback loop (learn from human review)

Closes the "learn from human review" loop: when an agent drafts outreach (an X
post, a LinkedIn message, an email) and a human edits it before it ships, the
**diff between draft and final** is high-value procedural signal that today
evaporates. This scan captures it as a growing, human-audited playbook — reusing
the same proposal queue, fully offline. The detector is a pure, deterministic
helper in `@repo/shared` (`feedback.ts`, `scanFeedback`).

A **feedback pairing** is an ordinary note whose frontmatter declares
`type: feedback` plus a `channel` (`x` | `linkedin` | `email`), a `draftPath`,
and a `finalPath` (optionally a `targetPath` playbook and a free-text
`reviewReason`):

```yaml
---
type: feedback
channel: x
draftPath: social/x/drafts/launch.md
finalPath: social/x/old-posts/launch.md
targetPath: social/x/post-patterns.md # optional; default feedback/<channel>.md
reviewReason: Avoid claiming we make customers compliant; say audit evidence map.
---
```

For each pairing the scan distills a deterministic **lesson** — words trimmed,
phrases the human removed/added, and any `reviewReason` — and suggests growing
the target playbook. When the target does not exist yet it is proposed as a new
`type: skill` note at `feedback/<channel>.md`.

- `GET /api/feedback` — a **dry preview**: returns `{ findings }`; files nothing.
- `POST /api/feedback/scan` — files each lesson as a proposal (attributed to the
  `agent:feedback-loop` actor) and returns `{ findings, proposalsFiled }`.
  **Idempotent** on two levels: a suggestion whose `action`+`path` already matches
  a `pending`/`rejected` proposal is skipped, and each lesson carries a hidden
  marker so an already-approved lesson is never re-filed. An `update` is stamped
  with the target's `baseEtag` (`409 stale_write` on a stale approval). Resolution
  stays human-only, and **no draft is ever posted or sent** — the loop only
  proposes notes.

Scheduling is on-demand by default; setting `FEEDBACK_INTERVAL_MS` to a positive
number makes `createServer` also run the scan on that interval (the timer is
`unref`'d). The lesson is a mechanical diff summary, not an LLM-written rule — a
model-backed paraphrase would sit behind the same key gate `think`'s synthesis
uses.

```bash
curl "http://localhost:3001/api/feedback"                  # preview, files nothing
curl -X POST "http://localhost:3001/api/feedback/scan"     # scan + file proposals
```

## Provenance: the `X-Actor` header

Mutating requests (`POST`/`PUT`/`PATCH`/`DELETE`) may send an `X-Actor` header
identifying who is making the change (e.g. `human`, `agent:mcp`). It defaults to
`human`. Each successful mutation is appended to an append-only audit log at
`CONTENT_ROOT/.fsbrain/audit.jsonl` and surfaced via `GET /api/audit` and the
web **Activity** tab.

The header is self-declared. With the optional SPIFFE auth enabled, a verified
identity replaces it, so the entry carries the caller's `spiffe://…` ID.

```bash
curl -X POST "http://localhost:3001/api/file" \
  -H "Content-Type: application/json" \
  -H "X-Actor: agent:mcp" \
  -d '{"path":"notes/from-agent.md","content":"# Written by an agent"}'
```

### Reasons

Create, update, patch, move and delete take an optional `reason`: one line of up to
500 characters, stored in the audit entry. Line breaks become spaces, and a longer
reason is refused with `422 validation_error`. On `DELETE` it is a query parameter.
An approved proposal uses its `note`, cut to fit.

## Undo

Every change made through the API can be undone. The API keeps what a change is
about to replace **before** it writes, and refuses the change if it can't.

| What                                 | Kept in `CONTENT_ROOT/.fsbrain/history/`                                   | For how long                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Text replaced by a write             | `versions/<path>/<id>.md`                                                  | The 50 newest per document, and about 200 MB in all (oldest go first, but never a document's newest). |
| A deleted document or folder (whole) | `deleted/<id>/files/<path>`, with its versions in `deleted/<id>/versions/` | 30 days.                                                                                              |

- Dry runs, replayed `idempotencyKey`s and writes that change nothing keep nothing.
- Versions follow a document when it, or a folder above it, is renamed. A new
  document at the old path starts with none.
- The limits are applied after a change, not by a timer. In a vault that nobody
  changes, a deleted note can stay longer than 30 days.
- Files are readable by their owner only, and Git ignores the folder. History
  never shows up in the tree, search, `GET /api/file` or `GET /api/asset`.
- Changes made outside the API (an editor, `git`) aren't kept.

### Erase something for good

Editing a password out of a note, or deleting the note, leaves the old text in the
history. To remove it:

1. Change the password. Assume that anyone who could read the vault has it.
2. Edit the note, or delete it.
3. Look in `.fsbrain/history/versions/` under the note's path, and in
   `.fsbrain/history/deleted/`. Delete every file that holds the text. To erase
   everything the vault ever replaced or deleted, delete `.fsbrain/history/`; it
   is created again when needed.
4. Check `.fsbrain/proposals/` as well: proposals keep the text they proposed.

This command, run in the vault, lists every file that still has the text:

```bash
grep -rlF 'the old text' .
```

Backups, synced copies and Git history have their own copies.

## Error model

All failures use this shape:

```json
{
  "success": false,
  "error": {
    "code": "validation_error",
    "message": "\"path\" must be a string"
  }
}
```

Standard error codes:

- `invalid_path`: path traversal/absolute path/not-allowed extension.
- `not_found`: missing file or directory.
- `validation_error`: invalid JSON schema/field type/empty value.
- `io_error`: unexpected filesystem errors.
- `conflict`: path already exists or destination conflicts.
- `stale_write`: optimistic concurrency check failed.
- `bad_request`: malformed request body or unsupported shape.
- `forbidden`: unknown hostname or another website (see _Access_), or an agent
  trying to resolve a proposal.

Vault auth adds its own codes, such as `unauthorized` and `read_only`. They are listed
in [distributed auth](../../docs/distributed-auth.md#api-reference).
