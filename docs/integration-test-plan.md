# Integration Test Plan (Manual Checklist)

## Scope

Validate end-to-end confidence for filesystem CRUD, markdown editing, preview parity, HTML documents, search and review, small screens, and persistence behavior across restarts.

## Preconditions

- Backend is running with a writable `CONTENT_ROOT` (`npm run dev:api`).
- Frontend is running and connected to backend API (`npm run dev:web`).
- API health check succeeds before UI validation (example: `curl -sf http://localhost:3001/health`).
- `CONTENT_ROOT` points to a mounted host directory when testing persistence.

## Checklist

### 1) Create directory and file

- [ ] Create a directory (example: `docs/guides`).
- [ ] Create a markdown file in that directory (example: `docs/guides/getting-started.md`).
- [ ] Confirm file appears in file tree immediately.
- [ ] Confirm backend returns success and no path traversal errors.

### 2) Edit markdown

- [ ] Open the markdown file from the tree.
- [ ] Switch to `Edit` tab.
- [ ] Update content with headings, lists, links, and code block.
- [ ] Trigger save and confirm UI indicates save completion.

### 3) Preview render parity

- [ ] Switch to `Preview` tab.
- [ ] Validate visible output is consistent with edited markdown content.
- [ ] Confirm no stale content remains after repeated edit/preview toggles.

### 4) Persist and reload

- [ ] Refresh browser.
- [ ] Re-open edited file and verify latest content is present.
- [ ] Restart backend process.
- [ ] Re-open file and confirm content remains available.
- [ ] If containerized, restart container and verify files still exist via mounted host volume.

### 5) HTML documents

Automated proof lives in `npm run test:browser` (real Chromium); this is the manual pass.

- [ ] Put a self-contained styled report (e.g. `reports/q3.html`, inline `<style>`) and a second, differently styled `.htm` file in `CONTENT_ROOT`.
- [ ] Confirm both appear in the tree with an **HTML** badge and the code-bracket icon. Rename one, drag it into another folder, and delete a copy: each works as it does for a note.
- [ ] Open the report: it renders with its own background, colours, and fonts; the app shell (tree, top bar, tabs) is unchanged.
- [ ] Switch to the second document: its design replaces the first's, with nothing carried over in either direction.
- [ ] **Source** shows the raw markup as text; **Split** and **Edit** are visibly disabled, show the read-only explanation on hover, and can't be activated by mouse or keyboard; the top bar reads **Read-only**.
- [ ] Choose **Desktop 1280**, **Tablet 768** and **Phone 390**: the page lays out at that width and is scaled down to fit, never cropped. **Full screen** opens it and **Esc** returns.
- [ ] Open a report that uses a relative image and stylesheet from the vault: both load. Its links to other vault documents appear as buttons below the preview.
- [ ] Select a folder with several reports: a gallery of previews opens, the arrow keys move between cards, and **Back to viewer** returns to the open file with unsaved edits intact.
- [ ] Edit the open `.html` file on disk: the preview refreshes on its own.
- [ ] Open a document containing `<script>`, an `onclick` handler, a form, external `<img>` / `<link>`, and `target="_top"` links; with DevTools open, confirm nothing runs, nothing is requested, clicking links or submit leaves the app where it is, and a line above the preview says what was blocked.
- [ ] Open a markdown note again: Preview, Split, and Edit work as before and Source is gone.
- [ ] Check the tab bar in light and dark OS themes: each active tab shows its accent bar, and a keyboard focus ring (Tab into the bar, then arrow keys) is distinct from the active indicator.

### 6) Optional SPIFFE auth (shared vaults)

Automated proof lives in `npm test` (`auth.test.ts`, `spiffeAuth.test.ts`, `mtls.test.ts`); this is the manual pass. Setup: [`distributed-auth.md`](distributed-auth.md).

- [ ] On a vault with no `.fsbrain/auth.json`, open the shield icon: status is **Disabled**, and the web UI and local MCP server work as before.
- [ ] Save a trust domain, a JWKS and one `readwrite` rule, test a token in the dialog, then enable auth. The web UI on the hub keeps working.
- [ ] From another machine, a request without a token gets `401`. One with the token works, and a write shows its `spiffe://…` ID with the agent badge in **Activity**.
- [ ] Change the rule to `read`: the same identity's next write gets `403`. The settings changes appear in **Activity**.
- [ ] As that identity, try to approve a proposal: `403`.
- [ ] Disable auth again: the vault behaves as it did at the start.

### 7) Search, graph, review, and small screens

- [ ] Open search with Ctrl/⌘ K, then with the search button in the sidebar. **Text**, **Semantic** and **Hybrid** each return results, and choosing one opens the file.
- [ ] In **Graph**, click a node to open its note. Zoom in, zoom out and reset keep the graph in view.
- [ ] In **Review**, approve one proposal and reject another: the badge counts down, and **Activity** shows the approved edit under the agent that proposed it.
- [ ] Change a note, then in **Activity** choose **See old version**: the old and current text are side by side. **Restore** asks first, then the note has its old text and the feed shows `restored`. Undo that restore the same way.
- [ ] Delete a folder that holds a note and an image. **See what was deleted** lists both, and **Restore** brings both back. The note turns up in search again.
- [ ] At a phone width (390px), the menu button opens the file list as a drawer, picking a file closes it, the tabs stay on one row, and the page never scrolls sideways.
- [ ] Repeat a quick pass in the other colour theme, and once with reduced motion turned on.

## Exit Criteria

- All checklist items pass without data loss.
- No filesystem operations are allowed outside `CONTENT_ROOT`.
- HTML documents change only through whole-file writes, approved proposals, and moves or deletes. Their previews never reach the network or the app's state.
- Preview and editor maintain consistent markdown state after repeated saves and reloads.
