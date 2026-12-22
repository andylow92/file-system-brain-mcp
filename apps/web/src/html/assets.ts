// Budgets are per preview. Count failed requests and repeated substitutions too:
// one small document must not be able to expand a cached 5 MiB image indefinitely.
const MAX_REQUESTS = 32;
const MAX_FILE = 5 * 1024 * 1024;
const MAX_TOTAL = 10 * 1024 * 1024;
const MAX_INSERTED = 16 * 1024 * 1024;

const unsafeSegment = (part: string) =>
  !part ||
  part.startsWith('.') ||
  /[\\/:\u007f\u202a-\u202e\u2066-\u2069]/.test(part) ||
  Array.from(part).some((char) => char < ' ');

/** Resolve a relative URL against a logical vault file, ignoring any author base.
 * Reject root escapes instead of silently clamping them like new URL() would. */
export function relativeVaultPath(value: string, from: string): string | null {
  const relative = value.trim().split(/[?#]/, 1)[0];
  if (
    !relative ||
    relative.length > 4096 ||
    relative.startsWith('/') ||
    /(?:^|\/)\.\.?$/.test(relative)
  )
    return null;
  const parts = from.split('/');
  if (parts.some(unsafeSegment)) return null;
  parts.pop();
  for (const raw of relative.split('/')) {
    if (raw === '.') continue;
    if (raw === '..') {
      if (!parts.pop()) return null;
      continue;
    }
    try {
      const part = decodeURIComponent(raw);
      if (unsafeSegment(part)) return null;
      parts.push(part);
    } catch {
      return null;
    }
  }
  const path = parts.join('/');
  return path && path === path.trim() ? path : null;
}

type FetchAsset = (path: string) => Promise<Response>;
type Asset = { value: string; size: number };

function readAsset(blob: Blob, sheet: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    if (sheet) reader.readAsText(blob);
    else reader.readAsDataURL(blob);
  });
}

// Consume comments through their terminator or EOF, including malformed ones.
// Escapes consume a pair, so an escaped space is part of an unquoted URL.
const CSS_TOKENS =
  /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|\burl\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|((?:\\[\da-f]{1,6}\s|\\.|[^'"\s()\\])+))\s*\)/gi;

function decodeCssUrl(value: string) {
  return value.replace(/\\(?:([\da-f]{1,6})\s?|(.))/gi, (_, hex, char) => {
    if (!hex) return char;
    const code = parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code)
      : '\ufffd';
  });
}
// A srcset URL runs to whitespace, with trailing commas as separators. A comma
// inside a data URI belongs to the URL, not a second candidate.
const SRCSET = /(?:^|,)\s*([^\s,]+(?:,[^\s,]+)*)(?:\s+[^,]*)?/g;

export async function inlineAssets(source: string, documentPath: string, fetchAsset: FetchAsset) {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const cache = new Map<string, Asset | null>();
  let remaining = MAX_TOTAL;
  let space = MAX_INSERTED;
  let limited = false;

  async function load(path: string, sheet: boolean): Promise<Asset | null> {
    if (cache.has(path)) return cache.get(path) ?? null;
    if (!remaining || !space || cache.size >= MAX_REQUESTS) {
      limited = true;
      return null;
    }
    cache.set(path, null);
    try {
      const response = await fetchAsset(path);
      const mime = response.headers.get('content-type')?.split(';')[0];
      const length = Number(response.headers.get('content-length'));
      const limit = Math.min(remaining, MAX_FILE);
      if (response.status === 413 || length > limit) limited = true;
      if (
        !response.ok ||
        !response.body ||
        length > limit ||
        !mime ||
        (sheet ? mime !== 'text/css' : !/^(?:image|font)\/[a-z0-9+.-]+$/i.test(mime))
      ) {
        await response.body?.cancel();
        return null;
      }

      // Enforce the budget even for a missing or incorrect Content-Length.
      const reader = response.body.getReader();
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        remaining = Math.max(0, remaining - value.byteLength);
        size += value.byteLength;
        if (size > limit) {
          limited = true;
          await reader.cancel();
          return null;
        }
        chunks.push(new Uint8Array(value));
      }
      const blob = new Blob(chunks, { type: mime });
      const decoded = await readAsset(blob, sheet);
      // Style is raw text in srcdoc. Escape before caching so every reuse
      // counts the escaped UTF-8 bytes against the insertion budget.
      const value = sheet ? decoded.replace(/<\/style/gi, '<\\/style') : decoded;
      const asset = { value, size: sheet ? new TextEncoder().encode(value).length : value.length };
      cache.set(path, asset);
      return asset;
    } catch {
      // Missing files, interrupted reads and aborted previews are non-fatal.
      return null;
    }
  }

  async function resolve(raw: string, from: string, sheet = false) {
    const path = relativeVaultPath(raw, from);
    if (
      !path ||
      !(sheet ? /\.css$/i : /\.(?:png|jpe?g|gif|webp|avif|svg|woff2?|ttf|otf)$/i).test(path)
    ) {
      return null;
    }
    const asset = await load(path, sheet);
    if (!asset) return null;
    const hash = raw.indexOf('#');
    const fragment =
      !sheet && hash >= 0
        ? '#' + encodeURIComponent(raw.slice(hash + 1)).replace(/%25([\da-f]{2})/gi, '%$1')
        : '';
    if (asset.size + fragment.length > space) {
      limited = true;
      return null;
    }
    space -= asset.size + fragment.length;
    return { path, value: asset.value + fragment };
  }

  async function rewrite(text: string, from: string, srcset = false) {
    let output = '';
    let start = 0;
    for (const match of text.matchAll(srcset ? SRCSET : CSS_TOKENS)) {
      const raw = match[1] ?? match[2] ?? match[3];
      if (!raw) continue;
      const asset = await resolve(srcset ? raw : decodeCssUrl(raw), from);
      if (!asset) continue;
      const index = match.index + (srcset ? match[0].indexOf(raw) : 0);
      output += text.slice(start, index) + (srcset ? asset.value : 'url("' + asset.value + '")');
      start = index + (srcset ? raw.length : match[0].length);
    }
    return output + text.slice(start);
  }

  const stylesheet = 'link[rel~="stylesheet" i][href]';
  const targets = doc.querySelectorAll(`img, source[srcset], image, ${stylesheet}, style, [style]`);
  for (const el of Array.from(targets)) {
    if (
      el.localName === 'link' &&
      el.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
      el.matches(stylesheet)
    ) {
      const sheet = await resolve(el.getAttribute('href') ?? '', documentPath, true);
      if (sheet) {
        const style = doc.createElement('style');
        if (el.hasAttribute('media')) style.setAttribute('media', el.getAttribute('media')!);
        style.textContent = await rewrite(sheet.value, sheet.path);
        el.replaceWith(style);
      }
      continue;
    } else if (el.localName === 'style') {
      el.textContent = await rewrite(el.textContent ?? '', documentPath);
    } else if (el.localName === 'img' || el.localName === 'image') {
      const attr = el.localName === 'img' ? 'src' : el.hasAttribute('href') ? 'href' : 'xlink:href';
      const asset = await resolve(el.getAttribute(attr) ?? '', documentPath);
      if (asset) el.setAttribute(attr, asset.value);
    }
    if ((el.localName === 'img' || el.localName === 'source') && el.hasAttribute('srcset')) {
      el.setAttribute('srcset', await rewrite(el.getAttribute('srcset')!, documentPath, true));
    }
    if (el.localName !== 'link' && el.hasAttribute('style')) {
      el.setAttribute('style', await rewrite(el.getAttribute('style')!, documentPath));
    }
  }
  return { doc, limited };
}
