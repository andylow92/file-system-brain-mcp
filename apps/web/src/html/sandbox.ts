/**
 * Render-time isolation for read-only HTML documents.
 *
 * The API returns an HTML document's source verbatim; everything that makes it
 * safe to show happens here, in two layers:
 *
 * 1. **Browser-enforced isolation — the security boundary.** The preview is an
 *    `<iframe sandbox="" srcdoc=…>`. The empty sandbox gives the document an
 *    opaque origin (no access to the app's DOM, storage, cookies, or APIs) and
 *    disables scripts, forms, popups, plugins, and top-level navigation. A
 *    restrictive CSP, injected as the first element of `<head>`, blocks every
 *    network load: only inline styles and `data:` images / fonts are allowed.
 * 2. **Light sanitising — UX and defense in depth.** Strip what could never
 *    work anyway (scripts, inline handlers, `javascript:` URLs, `<link>`,
 *    author `<base>`, `meta http-equiv`) and pin link targets so a click can't
 *    navigate the frame: in-page `#fragment` links scroll in place, every other
 *    link becomes a popup the sandbox blocks. SVG animation (SMIL) that would
 *    rewrite a link's `href` / `target` after pinning is dropped too.
 *
 * Security must never depend on layer 2.
 *
 * A document with no styling whatsoever also gets default typography
 * (`readerStyle.ts`); one with any design of its own is never restyled.
 *
 * Coupling to know about: a `srcdoc` document inherits the embedding page's
 * CSP. The app sets none today; if it ever adds one, that policy must still
 * allow inline styles and `data:` images / fonts, or previews lose their design.
 */

import { readerStyleFor } from './readerStyle';

export type HtmlPreviewColorScheme = 'auto' | 'light' | 'dark';

export interface SandboxedSrcdocOptions {
  /**
   * Pin the preview's simulated color scheme so documents do not implicitly
   * inherit dark mode from a dark-themed host or OS.
   * - `'auto'` (default): preserve author `color-scheme` and `prefers-color-scheme`.
   * - `'light'` / `'dark'`: resolve dual-scheme (`light dark`) declarations and
   *   `prefers-color-scheme` media queries to the chosen scheme while leaving
   *   single-scheme authored designs untouched.
   */
  colorScheme?: HtmlPreviewColorScheme;
  /** Whether the host browser currently matches `(prefers-color-scheme: dark)`. */
  hostDark?: boolean;
}

/** CSP for previewed HTML. No `base-uri`: it would also block our own `<base>`. */
export const HTML_PREVIEW_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'";

/** The preview frame's sandbox: empty — no `allow-*` token, ever. */
export const HTML_PREVIEW_SANDBOX = '';

const REMOVED_ELEMENTS = new Set(['script', 'base', 'link']);
const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'xlink:href']);
/** SVG animation elements (lower-cased): SMIL runs without scripts, so the sandbox doesn't stop it. */
const SMIL_ELEMENTS = new Set(['set', 'animate', 'animatemotion', 'animatetransform']);

/**
 * SMIL that rewrites a link's `href` / `target` (under any prefix, e.g. `xlink:href`)
 * would undo the target pinned below once the frame renders, so a click could
 * navigate the frame after all. Harmless animations (opacity, transforms…) stay.
 */
function animatesLinkAttribute(element: Element): boolean {
  if (!SMIL_ELEMENTS.has(element.localName.toLowerCase())) {
    return false;
  }
  const name = (element.getAttribute('attributeName') ?? '').trim().toLowerCase();
  const localName = name.slice(name.lastIndexOf(':') + 1);
  return localName === 'href' || localName === 'target';
}

/** Browsers ignore whitespace and control characters around/inside a URL scheme. */
function isJavascriptUrl(value: string): boolean {
  const compact = Array.from(value)
    .filter((char) => char > ' ' && char !== '\u007f')
    .join('');
  return compact.toLowerCase().startsWith('javascript:');
}

/**
 * Every element in a parsed document, including those inside `<template>`
 * contents — declarative shadow DOM renders a template's content, so it must
 * be sanitised like the rest of the document.
 */
function collectElements(root: ParentNode): Element[] {
  const elements: Element[] = [];
  for (const element of Array.from(root.querySelectorAll('*'))) {
    elements.push(element);
    if (element.localName === 'template') {
      elements.push(...collectElements((element as HTMLTemplateElement).content));
    }
  }
  return elements;
}

function sanitizeElement(element: Element): void {
  const tag = element.localName;
  if (
    REMOVED_ELEMENTS.has(tag) ||
    (tag === 'meta' && element.hasAttribute('http-equiv')) ||
    animatesLinkAttribute(element)
  ) {
    element.remove();
    return;
  }

  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name.toLowerCase();
    if (
      name.startsWith('on') ||
      name === 'ping' ||
      (URL_ATTRIBUTES.has(name) && isJavascriptUrl(attribute.value))
    ) {
      element.removeAttribute(attribute.name);
    }
  }

  if (tag === 'a' || tag === 'area') {
    const href = element.getAttribute('href') ?? element.getAttribute('xlink:href');
    if (href === null) {
      return;
    }
    if (href.trim().startsWith('#')) {
      // In-page fragment: resolved against `about:srcdoc`, so it scrolls in place.
      element.setAttribute('target', '_self');
    } else {
      // Anything else would navigate the frame (and fetch); as a popup it is blocked.
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noopener noreferrer');
    }
  }
}

const CSS_NOISE = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)/g;
const CSS_SCHEME_TOKENS =
  /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|((?<![-\w])prefers-color-scheme\s*:\s*)(dark|light)\b|((?<![-\w])color-scheme\s*:\s*)([^;{}!]+)/gi;
const MEDIA_PREFERS_SCHEME = /((?<![-\w])prefers-color-scheme\s*:\s*)(dark|light)\b/gi;
const CSS_ADAPTIVE_FEATURE =
  /(?<![-\w])(?:prefers-color-scheme\s*:\s*(?:dark|light)\b|light-dark\s*\()/i;
const CSS_COLOR_SCHEME_DECL = /(?<![-\w])color-scheme\s*:\s*([^;{}!]+)/gi;

function isDualColorScheme(value: string): boolean {
  return /\blight\b/i.test(value) && /\bdark\b/i.test(value);
}

function pinDualColorSchemeValue(value: string, target: 'light' | 'dark'): string {
  const trailing = /\s+$/.exec(value)?.[0] ?? '';
  const only = /\bonly\b/i.test(value) ? 'only ' : '';
  return `${only}${target}${trailing}`;
}

function rewriteColorSchemeCss(css: string, target: 'light' | 'dark', swapMedia: boolean): string {
  return css.replace(
    CSS_SCHEME_TOKENS,
    (match, mediaPrefix?: string, mediaValue?: string, propPrefix?: string, propValue?: string) => {
      if (mediaPrefix && mediaValue) {
        if (!swapMedia) return match;
        return `${mediaPrefix}${mediaValue.toLowerCase() === 'dark' ? 'light' : 'dark'}`;
      }
      if (propPrefix && propValue && isDualColorScheme(propValue)) {
        return `${propPrefix}${pinDualColorSchemeValue(propValue, target)}`;
      }
      return match;
    },
  );
}

function rewriteMediaColorScheme(media: string, swapMedia: boolean): string {
  if (!swapMedia) return media;
  return media.replace(
    MEDIA_PREFERS_SCHEME,
    (_match, prefix: string, value: string) =>
      `${prefix}${value.toLowerCase() === 'dark' ? 'light' : 'dark'}`,
  );
}

function cssHasAdaptiveScheme(css: string): boolean {
  const stripped = css.replace(CSS_NOISE, ' ');
  if (CSS_ADAPTIVE_FEATURE.test(stripped)) return true;
  for (const match of stripped.matchAll(CSS_COLOR_SCHEME_DECL)) {
    if (isDualColorScheme(match[1])) return true;
  }
  return false;
}

/**
 * True when a parsed HTML document declares adaptive light/dark styling
 * (`prefers-color-scheme`, dual `color-scheme: light dark`, or `light-dark()`).
 * Single-scheme documents (light-only or dark-only) return `false`.
 */
export function hasAdaptiveColorScheme(doc: Document): boolean {
  for (const element of collectElements(doc)) {
    const tag = element.localName;
    if (
      tag === 'meta' &&
      element.getAttribute('name')?.trim().toLowerCase() === 'color-scheme' &&
      isDualColorScheme(element.getAttribute('content') ?? '')
    ) {
      return true;
    }
    if (tag === 'style' && cssHasAdaptiveScheme(element.textContent ?? '')) {
      return true;
    }
    if (
      (tag === 'style' || tag === 'source') &&
      /(?<![-\w])prefers-color-scheme\s*:\s*(?:dark|light)\b/i.test(
        element.getAttribute('media') ?? '',
      )
    ) {
      return true;
    }
    const inlineStyle = element.getAttribute('style');
    if (inlineStyle && cssHasAdaptiveScheme(inlineStyle)) {
      return true;
    }
  }
  return false;
}

function applyColorScheme(elements: Element[], target: 'light' | 'dark', hostDark: boolean): void {
  const swapMedia = (target === 'dark') !== hostDark;
  for (const element of elements) {
    const tag = element.localName;
    if (tag === 'meta' && element.getAttribute('name')?.trim().toLowerCase() === 'color-scheme') {
      const content = element.getAttribute('content') ?? '';
      if (isDualColorScheme(content)) {
        element.setAttribute('content', pinDualColorSchemeValue(content, target).trim());
      }
      continue;
    }
    if (tag === 'style') {
      const text = element.textContent ?? '';
      if (text) {
        const next = rewriteColorSchemeCss(text, target, swapMedia);
        if (next !== text) element.textContent = next;
      }
      const media = element.getAttribute('media');
      if (media) {
        const nextMedia = rewriteMediaColorScheme(media, swapMedia);
        if (nextMedia !== media) element.setAttribute('media', nextMedia);
      }
    } else if (tag === 'source') {
      const media = element.getAttribute('media');
      if (media) {
        const nextMedia = rewriteMediaColorScheme(media, swapMedia);
        if (nextMedia !== media) element.setAttribute('media', nextMedia);
      }
    }
    const inlineStyle = element.getAttribute('style');
    if (inlineStyle) {
      const nextStyle = rewriteColorSchemeCss(inlineStyle, target, false);
      if (nextStyle !== inlineStyle) element.setAttribute('style', nextStyle);
    }
  }
}

/**
 * Build the `srcdoc` for a sandboxed HTML preview from a document's raw source.
 * The source is parsed inertly (`DOMParser` never runs scripts or fetches), the
 * light sanitiser runs, and the CSP + `<base>` are prepended to `<head>` —
 * the CSP first, so it governs everything that follows. Styles, structure,
 * classes, `data:` images, and SVG are kept as authored. Fragments without
 * `<html>` / `<head>` work too: the parser synthesises them.
 */
export function buildSandboxedSrcdoc(
  source: string,
  parser: Pick<DOMParser, 'parseFromString'> = new DOMParser(),
  options: SandboxedSrcdocOptions = {},
): string {
  const doc = parser.parseFromString(source, 'text/html');

  for (const element of collectElements(doc)) {
    sanitizeElement(element);
  }

  const scheme = options.colorScheme ?? 'auto';
  if (scheme === 'light' || scheme === 'dark') {
    applyColorScheme(collectElements(doc), scheme, options.hostDark ?? false);
  }

  const readerCss = readerStyleFor(doc);
  if (readerCss) {
    const style = doc.createElement('style');
    style.textContent = readerCss;
    doc.head.prepend(style);
  }

  const csp = doc.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute('content', HTML_PREVIEW_CSP);
  // `about:srcdoc` keeps `#fragment` links in the frame (without it they resolve
  // against the app's URL); `_blank` makes any other link a blocked popup.
  const base = doc.createElement('base');
  base.setAttribute('href', 'about:srcdoc');
  base.setAttribute('target', '_blank');
  const referrer = doc.createElement('meta');
  referrer.setAttribute('name', 'referrer');
  referrer.setAttribute('content', 'no-referrer');
  doc.head.prepend(csp, base, referrer);

  return `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
}
