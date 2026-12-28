---
type: skill
name: HTML report
description: Create a responsive, script-free HTML report and submit it for human review in fsbrain.
---

# HTML report

## When to Use

Use this skill for a report that needs its own layout, colours or charts.
The vault stores the original HTML and shows it in an isolated preview.

To install, copy `docs/skills/html-report.md` to `skills/html-report.md` in the
vault. Alternatively, have an agent call
`propose_edit({ action: "create", path: "skills/html-report.md", content: markdown })`
with this entire Markdown file, including frontmatter, as `markdown`. A human
approves the proposal in **Review**.

## Procedure

1. Choose a vault-relative path such as `reports/deliveries.html`. Start with
   one self-contained UTF-8 file. Put CSS in `<style>` and use system fonts.
   To embed images and fonts, use `data:` URIs such as
   `<img src="data:image/png;base64,…" alt="Acme" />` and
   `@font-face { font-family: Report; src: url("data:font/woff2;base64,…"); }`.
   Replace the ellipses with the encoded bytes.
2. Give the preview caption a distinctive title and a one-sentence description.
   A theme colour can tint the frame border and caption marker if it has at
   least 3:1 contrast against both app backgrounds.
3. Draw charts as inline SVG with a scalable `viewBox`. Include the values in
   text so readers can understand the result without the chart. Previews default
   to an isolated light canvas so reports don't have to ship a dark theme to stay
   readable in dark mode; optionally add `color-scheme` and
   `prefers-color-scheme` to enable the **Light / Dark** toggle in the preview
   toolbar, and use a width media query for small screens.

### Working template

Copy just the HTML below. Replace the sample figures, chart and caption together.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>June deliveries</title>
    <meta name="description" content="On-time deliveries rose from 60% in May to 80% in June." />
    <meta name="theme-color" content="#007f80" />
    <style>
      :root {
        color-scheme: light dark;
        color: #172331;
        background: #fff;
      }
      body {
        max-width: 36rem;
        margin: auto;
        padding: 2rem;
        font:
          1rem/1.5 system-ui,
          sans-serif;
      }
      svg {
        width: 100%;
        height: auto;
        fill: currentColor;
      }
      @media (prefers-color-scheme: dark) {
        :root {
          color: #eef6ff;
          background: #172331;
        }
      }
      @media (max-width: 30rem) {
        body {
          padding: 1rem;
        }
      }
    </style>
  </head>
  <body>
    <h1>June deliveries</h1>
    <p>80% of June deliveries arrived on time, up from 60% in May.</p>
    <svg viewBox="0 0 320 60" role="img" aria-label="On time in May 60%, June 80%">
      <text x="0" y="20">May</text>
      <rect x="50" y="5" width="150" height="18" />
      <text x="206" y="20">60%</text>
      <text x="0" y="50">June</text>
      <rect x="50" y="35" width="200" height="18" />
      <text x="256" y="50">80%</text>
    </svg>
  </body>
</html>
```

### Write the report

Use the complete HTML string as `html` in **one** of these MCP calls.

- **Propose anything a human will read.** Call
  `propose_edit({ action: "create", path: "reports/deliveries.html", content: html })`.
  Only a human can approve it in **Review**.
- For a new machine-only document, an audited direct write is available via
  `create_note({ path: "reports/deliveries.html", content: html })`.

For a revision, first call `read_note({ path: "reports/deliveries.html" })`.
Propose the full replacement with `action: "update"` and the returned `etag`
as `baseEtag`. This prevents approval over a newer version.

### Optional vault assets

If the report shares files with other reports, use relative paths such as
`<img src="logo.png" alt="Acme" />` and `<link rel="stylesheet" href="css/report.css" />`.
Inside that sheet, `url("../fonts/main.woff2")` resolves relative to the sheet.
The app fetches and inlines vault assets before rendering. Reopen the report
after changing an asset. Relative links to existing `.md`, `.html` or `.htm`
files appear as buttons below the preview.

## Pitfalls

- The frame blocks scripts and network requests. Never use JavaScript for
  charts. Remote fonts and CDN stylesheets will fail to load. The preview shows
  a notice above any report that includes them.
- Keep HTML source, including embedded data, within **5 MiB (5,242,880 UTF-8
  bytes)**. Larger writes and proposals return 413. Separate assets have a
  5 MiB per-file limit. Each preview allows 32 asset requests, 10 MiB of
  reads and 16 MiB of inlined content.
- HTML uses whole-file writes. `patch_note` and block operations require Markdown.

## Verification

1. After a direct write or **human approval**, call
   `read_note({ path: "reports/deliveries.html" })`. Check for `format: "html"`,
   `mimeType: "text/html"` and `content` matching the submitted source.
   A pending proposal leaves the vault file unchanged.
2. Open **Preview** in both themes. Check the caption, chart labels and images
   at **Fit**, **Desktop 1280**, **Tablet 768** and **Phone 390**. The report
   should fit each frame without clipping or horizontal scrolling.
3. To verify installation, confirm `list_skills({ query: "HTML report" })`
   includes `skills/html-report.md`. Check that `curate_skills({})` returns no
   `incomplete` finding for that path.
