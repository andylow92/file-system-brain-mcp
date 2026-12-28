import { describe, expect, it } from 'vitest';

import {
  createWikilinkResolver,
  documentFormatForPath,
  extractTags,
  extractWikilinks,
  parseFrontmatter,
  parseNote,
  parseWikilinkToken,
  resolveWikilink,
  splitFrontmatter,
} from '@repo/shared';

describe('parseWikilinkToken', () => {
  it('parses a plain target', () => {
    expect(parseWikilinkToken('Note')).toEqual({ raw: 'Note', target: 'Note' });
  });

  it('parses target with heading and alias', () => {
    expect(parseWikilinkToken('folder/Note#Section|Display')).toEqual({
      raw: 'folder/Note#Section|Display',
      target: 'folder/Note',
      heading: 'Section',
      alias: 'Display',
    });
  });

  it('treats a `rel:` alias as a typed relation, not a display alias', () => {
    expect(parseWikilinkToken('Target|rel:supports')).toEqual({
      raw: 'Target|rel:supports',
      target: 'Target',
      type: 'supports',
    });
  });

  it('still treats non-`rel:` aliases as display names', () => {
    expect(parseWikilinkToken('Target|My display')).toEqual({
      raw: 'Target|My display',
      target: 'Target',
      alias: 'My display',
    });
  });
});

describe('parseFrontmatter', () => {
  it('returns the raw body when there is no frontmatter', () => {
    const result = parseFrontmatter('# Title\n\nBody');
    expect(result.hasFrontmatter).toBe(false);
    expect(result.body).toBe('# Title\n\nBody');
    expect(result.frontmatter).toEqual({});
  });

  it('parses scalars, inline arrays, and block lists', () => {
    const raw = [
      '---',
      'title: Hello World',
      'tags: [alpha, beta]',
      'aliases:',
      '  - one',
      '  - two',
      '---',
      'Body text',
    ].join('\n');

    const result = parseFrontmatter(raw);
    expect(result.hasFrontmatter).toBe(true);
    expect(result.frontmatter).toEqual({
      title: 'Hello World',
      tags: ['alpha', 'beta'],
      aliases: ['one', 'two'],
    });
    expect(result.body).toBe('Body text');
  });

  it('treats an unterminated fence as plain body', () => {
    const raw = '---\ntitle: x\nstill going';
    const result = parseFrontmatter(raw);
    expect(result.hasFrontmatter).toBe(false);
    expect(result.body).toBe(raw);
  });

  it.each(['see also:', 'véase:', '"related":', 'plain text'])(
    'does not add the items under `%s` to the key above it',
    (line) => {
      const raw = `---\ntags:\n  - a\n${line}\n  - b\naliases:\n  - c\n---\nBody`;
      expect(parseFrontmatter(raw).frontmatter).toEqual({ tags: ['a'], aliases: ['c'] });
      expect(extractTags(raw)).toEqual(['a']);
    },
  );

  it('keeps a list going over blank lines, comments, and empty or indented lines', () => {
    const raw = '---\ntags:\n\n# first\n- a\n-\n#second\n  more text\n- b\n---\nBody';
    expect(parseFrontmatter(raw).frontmatter).toEqual({ tags: ['a', 'b'] });
  });

  it('reads a block scalar as its marker only', () => {
    const raw = '---\nsummary: |\n  Text\n\n  - item\ntags:\n  - a\n---\nBody';
    expect(parseFrontmatter(raw).frontmatter).toEqual({ summary: '|', tags: ['a'] });
  });
});

describe('splitFrontmatter', () => {
  it('returns null when there is no opening fence', () => {
    expect(splitFrontmatter('# Title\n\nBody')).toBeNull();
  });

  it('returns null for an unterminated fence', () => {
    expect(splitFrontmatter('---\ntitle: x\nstill going')).toBeNull();
  });

  it('returns the raw inner lines and the trimmed body', () => {
    const raw = ['---', 'title: Hello', 'related: [[Foo]]', '---', '', 'Body text'].join('\n');
    expect(splitFrontmatter(raw)).toEqual({
      lines: ['title: Hello', 'related: [[Foo]]'],
      body: 'Body text',
    });
  });
});

describe('extractWikilinks', () => {
  it('extracts links and ignores those inside code', () => {
    const raw = 'See [[Alpha]] and [[b/Beta|B]].\n\n```\n[[NotALink]]\n```\n`[[AlsoNot]]`';
    const links = extractWikilinks(raw);
    expect(links.map((link) => link.target)).toEqual(['Alpha', 'b/Beta']);
    expect(links[1].alias).toBe('B');
  });
});

describe('extractTags', () => {
  it('merges frontmatter tags with inline tags and de-dupes', () => {
    const raw = ['---', 'tags: [project, idea]', '---', 'Body #idea #todo/now'].join('\n');
    expect(extractTags(raw)).toEqual(['project', 'idea', 'todo/now']);
  });

  it('does not treat markdown headings as tags', () => {
    expect(extractTags('# Heading\n## Sub')).toEqual([]);
  });
});

describe('parseNote', () => {
  it('returns frontmatter, body, tags, and links together', () => {
    const raw = ['---', 'title: T', '---', 'Hello [[World]] #note'].join('\n');
    const note = parseNote(raw);
    expect(note.frontmatter).toEqual({ title: 'T' });
    expect(note.body).toBe('Hello [[World]] #note');
    expect(note.tags).toEqual(['note']);
    expect(note.links.map((link) => link.target)).toEqual(['World']);
  });
});

describe('resolveWikilink', () => {
  const paths = ['notes/Alpha.md', 'notes/sub/Beta.md', 'Gamma.md'];

  it('resolves by basename', () => {
    expect(resolveWikilink('Alpha', paths)).toBe('notes/Alpha.md');
    expect(resolveWikilink('Beta', paths)).toBe('notes/sub/Beta.md');
  });

  it('resolves by full path with or without extension', () => {
    expect(resolveWikilink('notes/Alpha', paths)).toBe('notes/Alpha.md');
    expect(resolveWikilink('Gamma.md', paths)).toBe('Gamma.md');
  });

  it('resolves explicit HTML extensions without crossing formats or changing bare links', () => {
    const reports = ['archive/q3.html', 'reports/Q3.HTML', 'reports/Q3.md', 'Q4.htm'];
    expect(resolveWikilink('./reports/q3.html', reports)).toBe('reports/Q3.HTML');
    expect(resolveWikilink('q3.html', reports)).toBe('archive/q3.html');
    expect(resolveWikilink('Q4.HTM', reports)).toBe('Q4.htm');
    expect(resolveWikilink('q3', reports)).toBe('reports/Q3.md');
    expect(resolveWikilink('q4', reports)).toBeNull();
    expect(resolveWikilink('q4.html', reports)).toBeNull();
    expect(resolveWikilink('q3.html', ['q3.html.md'])).toBeNull();
    expect(resolveWikilink('q3.html.md', ['q3.html'])).toBeNull();
  });

  it('is case-insensitive and returns null when unresolved', () => {
    expect(resolveWikilink('alpha', paths)).toBe('notes/Alpha.md');
    expect(resolveWikilink('Missing', paths)).toBeNull();
  });
});

describe('createWikilinkResolver', () => {
  /** The original implementation: sort every path on every call. Kept as the reference. */
  function resolveBySorting(target: string, allPaths: readonly string[]): string | null {
    const cleaned = target.replace(/^\.\//, '').trim();
    if (!cleaned) {
      return null;
    }
    const lower = cleaned.toLowerCase();
    const wantedPath = documentFormatForPath(lower) ? lower : `${lower}.md`;
    const wantedBase = wantedPath.slice(wantedPath.lastIndexOf('/') + 1);
    let basenameMatch: string | null = null;
    for (const candidate of [...allPaths].sort((a, b) => a.localeCompare(b))) {
      const candidateLower = candidate.toLowerCase();
      if (candidateLower === wantedPath) {
        return candidate;
      }
      const candidateBase = candidateLower.slice(candidateLower.lastIndexOf('/') + 1);
      if (basenameMatch === null && candidateBase === wantedBase) {
        basenameMatch = candidate;
      }
    }
    return basenameMatch;
  }

  // Folders and names chosen to collide: case variants, accents (composed and
  // decomposed), punctuation, digits, and a folder that looks like a document.
  const folders = [
    '',
    'a/',
    'A/',
    'b/',
    'a-b/',
    'a b/',
    'a/b/',
    '_x/',
    '10/',
    '9/',
    'é/',
    'Z.html/',
  ];
  const names = [
    'Note',
    'note',
    'NOTE',
    'Note 2',
    'note-2',
    'Caf\u00e9',
    'Cafe\u0301',
    'cafe',
    'q3.html',
  ];
  const extensions = ['.md', '.MD', '.html', '.htm'];
  const paths = folders.flatMap((folder) =>
    names.flatMap((name) => extensions.map((extension) => `${folder}${name}${extension}`)),
  );
  // A fixed shuffle, so the input order is neither sorted nor grouped by folder.
  const shuffled = paths
    .map((path, i) => ({ path, key: (i * 7919) % paths.length }))
    .sort((a, b) => a.key - b.key)
    .map(({ path }) => path);

  const targets = [
    ...paths,
    ...paths.map((path) => path.replace(/\.[^.]+$/, '')),
    ...paths.map((path) => `./${path.toUpperCase()}`),
    ...names.map((name) => `missing/${name}`),
    ...['', '  ', './', '/', 'a/', '.md', 'Missing', 'missing.html', 'constructor', '__proto__'],
  ];

  it.each([
    ['every path', shuffled],
    ['every path, reversed', [...shuffled].reverse()],
    ['a third of the paths', shuffled.filter((_, i) => i % 3 === 0)],
    ['no HTML', shuffled.filter((path) => documentFormatForPath(path) === 'markdown')],
    ['no paths', []],
    // `localeCompare` calls these two folders equal, so the input order decides.
    ['composed folder first', ['\u00e9/Note.md', 'e\u0301/Note.md']],
    ['decomposed folder first', ['e\u0301/Note.md', '\u00e9/Note.md']],
  ])('matches the sort-per-call implementation: %s', (_label, allPaths) => {
    const resolve = createWikilinkResolver(allPaths);
    for (const target of targets) {
      const expected = resolveBySorting(target, allPaths);
      expect(resolve(target), `target "${target}"`).toBe(expected);
    }
  });
});
