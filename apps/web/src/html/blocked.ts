export interface BlockedContent {
  scripts: boolean;
  remote: boolean;
}

/** Absent, empty, `module` and JavaScript MIME types execute. JSON, templates and
 * other data blocks never do, so their absence can't leave a hole in the page. */
const EXECUTABLE_TYPE = /^(?:|module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/i;
const WEB_URL = /^\s*(?:https?:)?\/\//i;
const CSS_WEB_URL = /(?:url\(|@import)\s*["']?\s*(?:https?:)?\/\//i;
const LOADERS =
  'img, image, source, video, audio, iframe, frame, embed, object, link[rel~="stylesheet" i]';

/**
 * What a document asks for that its preview never provides. Purely informational:
 * the sandbox and CSP do the blocking (see `sandbox.ts`), this only lets the app
 * explain a blank or broken-looking page. Read it before the document is sanitised.
 */
export function findBlockedContent(doc: Document): BlockedContent {
  return {
    scripts: Array.from(doc.querySelectorAll('script')).some((script) =>
      EXECUTABLE_TYPE.test((script.getAttribute('type') ?? '').trim()),
    ),
    remote:
      Array.from(doc.querySelectorAll(LOADERS)).some((element) =>
        ['src', 'srcset', 'href', 'xlink:href', 'data'].some((name) =>
          WEB_URL.test(element.getAttribute(name) ?? ''),
        ),
      ) ||
      Array.from(doc.querySelectorAll('style')).some((style) =>
        CSS_WEB_URL.test(style.textContent ?? ''),
      ),
  };
}

export function blockedContentNotice({ scripts, remote }: BlockedContent): string | null {
  if (scripts && remote) {
    return 'This document uses scripts and files from the web. The preview blocks both, so some content may be missing.';
  }
  if (scripts) {
    return 'This document uses scripts, which the preview never runs. Anything they draw is missing.';
  }
  if (remote) {
    return 'This document uses files from the web, which the preview blocks. Some images, styles or fonts may be missing.';
  }
  return null;
}
