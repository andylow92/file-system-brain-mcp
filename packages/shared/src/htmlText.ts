/** Positions refer to the extracted text, never to the HTML source. */
export interface HtmlHeading {
  line: number;
  level: number;
  text: string;
}

export interface HtmlText {
  title: string;
  /** Plain text, with the title and each heading on their own lines. */
  text: string;
  headings: HtmlHeading[];
}

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  colon: ':',
  comma: ',',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
  euro: '€',
  pound: '£',
  yen: '¥',
  cent: '¢',
  deg: '°',
  plusmn: '±',
  larr: '←',
  rarr: '→',
  uarr: '↑',
  darr: '↓',
  le: '≤',
  ge: '≥',
  ne: '≠',
  frac14: '¼',
  frac12: '½',
  frac34: '¾',
  laquo: '«',
  raquo: '»',
};

// HTML's Latin-1 letter names follow Unicode order from U+00C0 to U+00FF.
const latin1 = [
  'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml',
  'ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig',
  'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml',
  'eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml',
];
latin1
  .join(' ')
  .split(' ')
  .forEach((name, i) => {
    entities[name] = String.fromCodePoint(0xc0 + i);
  });

function decodeEntity(match: string, name: string): string {
  if (name[0] !== '#') {
    const key = /^(AMP|LT|GT|QUOT)$/.test(name) ? name.toLowerCase() : name;
    return Object.prototype.hasOwnProperty.call(entities, key) ? entities[key] : match;
  }
  const code =
    name[1].toLowerCase() === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
    ? String.fromCodePoint(code)
    : '�';
}

// Consume quoted attribute values even when they contain '>' or fake tags.
// An unfinished tag consumes the rest of the input.
function tagEnd(source: string, start: number): number {
  let quote = '';
  for (let i = start; i < source.length; i++) {
    const char = source[i];
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      return i + 1;
    }
  }
  return source.length;
}

const block =
  /^(?:address|article|aside|blockquote|br|caption|dd|div|dl|dt|fieldset|figcaption|figure|footer|form|header|hr|li|main|nav|ol|p|pre|section|table|td|th|tr|ul)$/;

/** Inert, single-pass text extraction for retrieval. This is not a sanitizer. */
export function htmlToText(source: string): HtmlText {
  const lines: string[] = [];
  const headings: HtmlHeading[] = [];
  let title = '';
  let section = '';
  let templateDepth = 0;
  let parts: string[] = [];

  function flush() {
    // Join inline runs before filtering so markup cannot split a data URI.
    const text = parts
      .join('')
      .replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]*);/gi, decodeEntity)
      .replace(/data:\S+/gi, (uri) => (uri.includes(',') ? ' ' : uri))
      .replace(/\s+/g, ' ')
      .trim();
    parts = [];
    if (!text) return;
    lines.push(text);
    if (section === 'title') {
      title ||= text;
    } else if (section) {
      headings.push({ line: lines.length, level: Number(section[1]), text });
    }
  }

  const tags = /<!--|<!|<\?|<(\/?)([a-z][^\s/>]*)/gi;
  let cursor = 0;
  for (let match = tags.exec(source); match; match = tags.exec(source)) {
    if (!templateDepth) parts.push(source.slice(cursor, match.index));
    const name = match[2]?.toLowerCase();
    const closing = Boolean(match[1]);
    if (match[0] === '<!--') {
      const end = source.indexOf('-->', tags.lastIndex);
      cursor = end < 0 ? source.length : end + 3;
    } else {
      cursor = tagEnd(source, tags.lastIndex);
      if (!closing && (name === 'script' || name === 'style')) {
        // Raw text may itself contain comments, fake tags or template closers.
        const end = name === 'script' ? /<\/script(?=[\s/>])/gi : /<\/style(?=[\s/>])/gi;
        end.lastIndex = cursor;
        cursor = end.exec(source) ? tagEnd(source, end.lastIndex) : source.length;
      } else if (name === 'template') {
        templateDepth = Math.max(0, templateDepth + (closing ? -1 : 1));
      } else if (!templateDepth && name) {
        if (/^(?:title|h[1-6])$/.test(name)) {
          flush();
          section = closing ? '' : name;
        } else if (block.test(name)) {
          if (section) parts.push(' ');
          else flush();
        }
      }
    }
    tags.lastIndex = cursor;
  }
  if (!templateDepth) parts.push(source.slice(cursor));
  flush();
  return { title, text: lines.join('\n'), headings };
}
