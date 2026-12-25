# @repo/mcp — Vault MCP server

An [MCP](https://modelcontextprotocol.io) server that exposes the markdown vault
as tools an AI agent can call. It is a **single-command launcher**: the storage
API (`apps/api`) runs in-process on `127.0.0.1` by default, so an MCP host
(OpenClaw, Claude Desktop, Claude Code, Cursor) only needs to spawn one stdio
process.

Agent writes are attributed via the `X-Actor` header (default `agent:mcp`,
override via `MCP_ACTOR`), so they appear in the human-facing **Activity**
feed and the audit log at `<CONTENT_ROOT>/.fsbrain/audit.jsonl`.

Embedded mode ignores proxy credentials. For a shared vault, set `API_BASE_URL`
to the hub's HTTPS URL and configure `FSBRAIN_API_TOKEN_FILE` for a rotating
JWT-SVID or `FSBRAIN_API_TOKEN` for a static token. A static token takes
precedence. The client also supports `FSBRAIN_CLIENT_TLS_CERT` and
`FSBRAIN_CLIENT_TLS_KEY` together, plus `FSBRAIN_CLIENT_TLS_CA` for private
server trust. A verified identity replaces `MCP_ACTOR` on the hub.

Auth on the vault is optional and off by default, so a local vault needs none
of this.

The built entry point needs the installed MCP SDK and `undici` at runtime.
`undici` stays on 7.x because 8.x crashes at startup on earlier Node 22 releases.
Run `npm run build` before `npm test` to exercise the built stdio server.
For a fresh clone, launch it with `node apps/mcp/dist/server.js` from the
repo root. If you want the local `fsbrain-mcp` shortcut and npm installed
before the bundle existed, run `npm rebuild --workspace @repo/mcp` after
building and use `node_modules/.bin/fsbrain-mcp`.
See [distributed auth](../../docs/distributed-auth.md) for deployment details.

## Tools

| Tool                | Description                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------- |
| `list_notes`        | List all markdown note paths (optionally under a subtree).                               |
| `list_documents`    | List every document with `format` + `mimeType` (Markdown notes and HTML).                |
| `read_note`         | Read a document by path, or a note by id (content + etag + `format`/`mimeType` + `id`).  |
| `read_block`        | Read a single `^block-id` block + surrounding context.                                   |
| `get_block_anchors` | List every `^block-id` anchor in a note.                                                 |
| `create_note`       | Create a Markdown or HTML document.                                                      |
| `update_note`       | Replace Markdown or HTML (pass `etag` for safe writes).                                  |
| `patch_note`        | Markdown-only append/prepend/replace_section/replace_block/ensure_id, etag + dry-run.    |
| `search_notes`      | Full-text and/or tag search.                                                             |
| `semantic_search`   | Relevance-ranked retrieval for RAG (TF-IDF, or embeddings if enabled).                   |
| `hybrid_search`     | Fuses keyword + semantic ranking via Reciprocal Rank Fusion.                             |
| `get_context`       | Token-budgeted RAG context bundle (matches + focus-note neighbors).                      |
| `think`             | Cited answer kit (citations + passages) + offline gap analysis.                          |
| `get_backlinks`     | Markdown notes linking to a note or HTML document, with the relation of each link.       |
| `get_graph`         | Whole vault graph (`nodes`/`edges`); edges self-wire from `related:`-style frontmatter.  |
| `schema_pack`       | Canonical note `type:`s (person, meeting…) with colours + allowed frontmatter relations. |
| `recent_activity`   | Read the provenance/audit trail: who changed what, and why.                              |
| `recent_questions`  | Question log + recurring knowledge gaps (what the vault can't answer yet).               |
| `create_folder`     | Create a folder.                                                                         |
| `move_path`         | Move/rename a Markdown or HTML document or folder.                                       |
| `delete_path`       | Delete a Markdown or HTML document or folder.                                            |
| `propose_edit`      | Propose a create/update/delete for human review.                                         |
| `list_proposals`    | List proposals + review status (resolve is human).                                       |
| `proposal_stats`    | Per-category approve/reject rates + threshold nudges (review-queue learning).            |
| `list_skills`       | List skill notes (`type: skill`) — reusable procedural playbooks.                        |
| `curate_skills`     | Report-only skill-library curator: incomplete / near-duplicate / stale skills.           |
| `run_maintenance`   | Dream-cycle scan: broken-link/orphan/duplicate fixes + stale-note & schema flags.        |
| `run_feedback`      | Learn from reviewed draft→final outreach pairs; file lessons as proposals.               |

Pass the `etag` from `read_note` to `update_note`, `move_path`, or `delete_path`
to reject stale file changes. Proposal resolution is human-only.

**Say why.** `create_note`, `update_note`, `patch_note`, `move_path` and
`delete_path` take an optional `reason`: one line, up to 500 characters. The human
sees it in the Activity tab, and `recent_activity` returns it. An approved
`propose_edit` uses its `note`.

**Replaced notes.** When a note replaces an older one, say so on the new note with
`supersedes: "[[Old note]]"` in its frontmatter, or `[[Old note|rel:supersedes]]` in its
text. The old note can stay as it is. `search_notes`, `semantic_search`, `hybrid_search`,
`get_context` and `think` then list the current note first and mark the old one with
`supersededBy`, the paths of the current notes. Answer from those. Details:
[_Replaced notes_](../api/README.md#replaced-notes).

**Undo.** The vault keeps the text that a write replaces, and what a delete removes
for 30 days. The human restores it from the Activity tab. There is no MCP tool for
it. If you removed a secret from a note, tell the human that the old text is still
kept, and point them to
[_Erase something for good_](../api/README.md#erase-something-for-good).

**HTML documents.** Use `list_documents` to find `.html` and `.htm` files.
`read_note` returns the source verbatim with `format: "html"`, `mimeType: "text/html"`,
and no note ID. `list_notes`, `patch_note`, and block reads remain Markdown-only.

`create_note`, `update_note`, `move_path`, `delete_path`, and `propose_edit`
return `format` for documents. HTML source is limited to 5 MiB of UTF-8.
Moves preserve format. Direct writes are audited. **Prefer `propose_edit` for
reports a human will read.** Include `baseEtag` for updates and deletes so
approval fails if the file changed. Review shows the source and isolated
previews with scripts and network access disabled.

`search_notes`, `semantic_search`, `hybrid_search`, `get_context` and `think`
include extracted HTML titles, headings and text. Check `format` on each hit,
passage or citation. Cite HTML by path without a Markdown block anchor.

See the [HTML report skill](../../docs/skills/html-report.md) for a script-free
template, MCP calls for writing and verifying reports, and installation steps.

Use `[[reports/q3.html|Results]]` in Markdown to link a report. Include the
`.html` or `.htm` extension. `get_backlinks` accepts the report path and
`get_graph` returns linked reports as leaves with `format: "html"`.

**Skill notes (procedural memory).** A note whose frontmatter declares
`type: skill` (plus optional `name:` / `description:`) is a reusable playbook —
goal, steps, gotchas. `list_skills` finds them; read one with `read_note`.
After completing a task that taught you a reusable procedure, contribute it
back with `propose_edit` (a `type: skill` note) so the human approves it — the
skill library grows from real work, with review. `curate_skills` is a
report-only pass over that library: it flags skills that are structurally
**incomplete** (missing canonical sections), near-**duplicate**, or **stale**
(long unchanged), so you can `propose_edit` a fleshed-out or consolidated skill.
A skill with frontmatter `pinned: true` is exempt from the duplicate/stale
flags. It files nothing — resolution stays human-only.

**Schema packs (typed page types).** `schema_pack` returns the canonical note
`type:` values (person, meeting, project, idea…), each with a colour and the
typed **frontmatter** relations it may declare (e.g. a `meeting` allows
`attendees: [[Person]]`, `about: [[Topic]]`). Consult it before creating or
editing a note so you pick a canonical `type:` and only wire relations that type
permits — `run_maintenance` reports a note that declares an unknown type or a
disallowed/mis-targeted relation as a report-only `schema` finding for human
review.

Build once, then launch:

```bash
npm install
npm run build              # produces apps/mcp/dist/server.js
npm run start:agent        # from the repo root — runs `fsbrain-mcp` on stdio
```

The server prints a one-line readiness banner on stderr:

```
fsbrain-mcp ready · mode=embedded · vault=/home/me/.fsbrain/vault · tools=28 · actor=agent:mcp
```

For active development with auto-reload:

```bash
npm --workspace @repo/mcp run dev
```

Or attach to an externally-running API:

```bash
API_BASE_URL=http://localhost:3001 npm --workspace @repo/mcp run start
```

After building, the bin is reachable as `fsbrain-mcp` (npm `bin`) or directly
as `node apps/mcp/dist/server.js`.

## Configuration

| Env var        | Default              | Purpose                                                          |
| -------------- | -------------------- | ---------------------------------------------------------------- |
| `CONTENT_ROOT` | `~/.fsbrain/vault`   | Vault directory; auto-created on first run.                      |
| `MCP_ACTOR`    | `agent:mcp`          | Actor label recorded on writes.                                  |
| `API_BASE_URL` | _(unset)_            | When set, proxy this URL instead of starting the in-process API. |
| `PORT`         | _(ephemeral)_        | Port for the in-process API (use `0` or omit for any).           |
| `HOST`         | `127.0.0.1` in embed | Bind address for the in-process API.                             |

When the vault is empty on first launch in embedded mode, the server seeds a
`welcome.md` so an MCP host has something to list. (Running `npm run dev:api`
against an empty vault does **not** auto-seed — only the MCP launcher does.)

## Connect an MCP host

Copy-paste config snippets for OpenClaw / Claude Desktop / Claude Code / Cursor:
[`../../docs/CONNECT.md`](../../docs/CONNECT.md).

## Fresh-clone guarantee

`src/__tests__/freshClone.test.ts` spawns the server as a real stdio child
against a temp `CONTENT_ROOT` and drives it via the official MCP SDK client.
It asserts `tools/list` returns all 28 expected names, round-trips
`create_note` → `read_note` → `search_notes` → `semantic_search` →
`hybrid_search` → `think` → `propose_edit` → `list_proposals` → `recent_activity`
→ `run_maintenance`, and confirms the write landed both on disk and in
`.fsbrain/audit.jsonl`. It also drops a `report.html` straight into the vault
and checks that `list_documents` lists it as `html`, `list_notes` does not, and
`read_note` returns its source verbatim. It also creates, reads, updates, moves, deletes, and proposes HTML through MCP. A second test exercises
the bundled `dist/server.js` (skipped if `npm run build` hasn't been run).
Runs in `npm test`.
