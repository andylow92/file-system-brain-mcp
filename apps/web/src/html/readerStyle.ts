/** Any styling at all, even a single attribute, means the document has a design
 * of its own. A declarative shadow root may carry one we can't see from here. */
const AUTHOR_STYLING =
  'style, [style], [bgcolor], [background], [text], [align], [valign], [border], ' +
  '[cellpadding], [cellspacing], font, center, frameset, template[shadowrootmode]';

/** Typography only. Colours stay the browser's own, so inline SVG and transparent
 * images made for a white page keep working. */
const READER_CSS = `
body { max-width: 72rem; margin: 0 auto; padding: 2rem clamp(1rem, 4vw, 3rem); font: 1rem/1.6 system-ui, sans-serif; overflow-wrap: break-word; }
h1, h2, h3, h4, h5, h6 { margin: 1.6em 0 0.5em; line-height: 1.25; }
body > :first-child { margin-top: 0; }
p, li, dd, blockquote { max-width: 72ch; }
table { margin: 1.25rem 0; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { padding: 0.4rem 0.75rem; border-bottom: 1px solid #8886; text-align: start; }
pre, code, kbd, samp { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.9em; }
pre { overflow-x: auto; }
pre code { font-size: inherit; }
blockquote { margin-inline: 0; padding-inline-start: 1rem; border-inline-start: 3px solid #8886; }
img { max-width: 100%; object-fit: contain; }
`;

/** Default typography for a document that ships none, or `null` when it has any
 * design of its own. Call it on the sanitised document, once blocked stylesheet
 * links are gone. */
export function readerStyleFor(doc: Document): string | null {
  return doc.querySelector(AUTHOR_STYLING) ? null : READER_CSS;
}
