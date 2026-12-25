import { describe, expect, it } from 'vitest';
import {
  assembleAnswerKit,
  assembleContextBundle,
  findSuperseded,
  labelSuperseded,
  listCurrentFirst,
  type ContextCandidate,
  type GraphDocument,
} from '@repo/shared';

/** A note that replaces the given targets through its frontmatter. */
function note(path: string, ...replaces: string[]): GraphDocument {
  const field = replaces.map((target) => `\n  - "[[${target}]]"`).join('');
  return { path, content: replaces.length ? `---\nsupersedes:${field}\n---\nText` : 'Text' };
}

const find = (...documents: GraphDocument[]) => Object.fromEntries(findSuperseded(documents));

describe('findSuperseded', () => {
  it('reads the frontmatter field and the typed link in the text', () => {
    expect(
      find(
        note('a.md'),
        note('b.md'),
        { path: 'new-a.md', content: '---\nsupersedes: "[[a]]"\n---\nText' },
        { path: 'new-b.md', content: 'We dropped [[b|rel:supersedes]].' },
      ),
    ).toEqual({ 'a.md': ['new-a.md'], 'b.md': ['new-b.md'] });
  });

  it('ignores other links, other relations, and links in code', () => {
    expect(
      find(note('a.md'), {
        path: 'b.md',
        content: '---\nrelated: "[[a]]"\n---\nThis supersedes [[a]]. Write `[[a|rel:supersedes]]`.',
      }),
    ).toEqual({});
  });

  it('follows a chain to the current note', () => {
    expect(find(note('1.md'), note('2.md', '1'), note('3.md', '2'), note('4.md', '3'))).toEqual({
      '1.md': ['4.md'],
      '2.md': ['4.md'],
      '3.md': ['4.md'],
    });
  });

  it('gives both current notes when two replace one, and one when it replaces two', () => {
    expect(find(note('old.md'), note('b.md', 'old'), note('a.md', 'old'))).toEqual({
      'old.md': ['a.md', 'b.md'],
    });
    expect(find(note('a.md'), note('b.md'), note('new.md', 'a', 'b'))).toEqual({
      'a.md': ['new.md'],
      'b.md': ['new.md'],
    });
  });

  it('lists a note once when two chains lead to it', () => {
    expect(
      find(note('old.md'), note('b.md', 'old'), note('c.md', 'old'), note('new.md', 'b', 'c')),
    ).toMatchObject({ 'old.md': ['new.md'] });
  });

  it('ignores self-links and missing targets', () => {
    expect(find(note('a.md', 'a'), note('b.md', 'gone'))).toEqual({});
  });

  it('ignores the links of a loop, and keeps the ones around it', () => {
    expect(find(note('a.md', 'b'), note('b.md', 'a'))).toEqual({});
    expect(find(note('a.md', 'c'), note('b.md', 'a'), note('c.md', 'b'))).toEqual({});
    // `b` and `c` replace each other. That doesn't make `old` current again.
    expect(find(note('old.md'), note('b.md', 'old', 'c'), note('c.md', 'b'))).toEqual({
      'old.md': ['b.md'],
    });
    expect(find(note('a.md', 'b'), note('b.md', 'a'), note('new.md', 'a'))).toEqual({
      'a.md': ['new.md'],
    });
  });

  it('flags a replaced HTML document, and never reads links from HTML', () => {
    expect(
      find(
        { path: 'reports/q2.html', content: '[[note|rel:supersedes]]' },
        note('note.md'),
        note('q3.md', 'reports/q2.html'),
      ),
    ).toEqual({ 'reports/q2.html': ['q3.md'] });
  });
});

describe('listCurrentFirst', () => {
  const hits = (...paths: string[]) => paths.map((path, rank) => ({ path, rank }));
  const order = (paths: string[], replaced: Record<string, string[]>) =>
    listCurrentFirst(hits(...paths), new Map(Object.entries(replaced))).map((hit) => hit.path);

  it('moves the current note to directly above the one it replaced', () => {
    expect(order(['x', 'old', 'y', 'new', 'z'], { old: ['new'] })).toEqual([
      'x',
      'new',
      'old',
      'y',
      'z',
    ]);
  });

  it('changes nothing when the current note already ranks higher or did not match', () => {
    expect(order(['new', 'x', 'old'], { old: ['new'] })).toEqual(['new', 'x', 'old']);
    expect(order(['x', 'old'], { old: ['new'] })).toEqual(['x', 'old']);
    expect(order(['x', 'y'], {})).toEqual(['x', 'y']);
  });

  it('puts a note above everything it replaced, and keeps the rank of two that replaced one', () => {
    expect(order(['a', 'x', 'b', 'new'], { a: ['new'], b: ['new'] })).toEqual([
      'new',
      'a',
      'x',
      'b',
    ]);
    expect(order(['old', 'c', 'b'], { old: ['b', 'c'] })).toEqual(['c', 'b', 'old']);
  });

  it('moves only the best passage of the current note', () => {
    const ordered = listCurrentFirst(hits('old', 'old', 'new', 'new'), new Map([['old', ['new']]]));
    expect(ordered.map((hit) => `${hit.path}${hit.rank}`)).toEqual([
      'new2',
      'old0',
      'old1',
      'new3',
    ]);
  });
});

describe('labelSuperseded', () => {
  it('adds the field to replaced documents only', () => {
    const labelled = labelSuperseded(
      [{ path: 'old.md' }, { path: 'new.md' }],
      new Map([['old.md', ['new.md']]]),
    );
    expect(labelled).toEqual([{ path: 'old.md', supersededBy: ['new.md'] }, { path: 'new.md' }]);
    expect(labelled[1]).not.toHaveProperty('supersededBy');
  });
});

describe('replaced notes in a context bundle', () => {
  const passage = (path: string, score: number, text = path.repeat(10)): ContextCandidate => ({
    path,
    text,
    score,
  });
  const supersededBy = new Map([['old', ['new']]]);
  const assemble = (input: Partial<Parameters<typeof assembleContextBundle>[0]>) =>
    assembleContextBundle({ query: 'q', tokenBudget: 1000, matches: [], supersededBy, ...input });
  const list = (bundle: ReturnType<typeof assemble>) =>
    bundle.items.map((item) => `${item.path}:${item.kind}:${item.score}`);

  it('lists the current passage first and labels the old one', () => {
    const bundle = assemble({
      matches: [passage('x', 0.9), passage('old', 0.5), passage('new', 0.1)],
    });
    expect(list(bundle)).toEqual(['x:match:0.9', 'new:match:0.1', 'old:match:0.5']);
    expect(bundle.items.map((item) => item.supersededBy)).toEqual([undefined, undefined, ['new']]);
    expect(bundle.truncated).toBe(false);

    const kit = assembleAnswerKit('q', bundle);
    expect(kit.citations.map(({ n, path, supersededBy: by }) => [n, path, by])).toEqual([
      [1, 'x', undefined],
      [2, 'new', undefined],
      [3, 'old', ['new']],
    ]);
  });

  it('adds a passage from a current note that did not match', () => {
    const bundle = assemble({
      matches: [passage('old', 0.5)],
      findPassage: (path) => passage(path, 0),
    });
    expect(list(bundle)).toEqual(['new:neighbor:0', 'old:match:0.5']);
  });

  it('lists a current note that matched before one that did not', () => {
    const bundle = assemble({
      supersededBy: new Map([['old', ['a', 'b']]]),
      matches: [passage('old', 0.5), passage('b', 0)],
      findPassage: (path) => passage(path, 0),
    });
    expect(list(bundle)).toEqual(['b:match:0', 'a:neighbor:0', 'old:match:0.5']);
  });

  it('adds it once, whatever number of old passages there are', () => {
    const bundle = assemble({
      matches: [passage('old', 0.5, 'one'), passage('old', 0.4, 'two')],
      findPassage: (path) => passage(path, 0.2),
    });
    expect(list(bundle)).toEqual(['new:match:0.2', 'old:match:0.5', 'old:match:0.4']);
  });

  it('does the same for an old focus note', () => {
    const bundle = assemble({
      focusPath: 'old',
      matches: [passage('x', 0.9)],
      neighbors: [passage('old', 0), passage('new', 0, 'short excerpt')],
      findPassage: (path) => passage(path, 0, 'full passage'),
    });
    expect(bundle.items.map((item) => [item.path, item.text])).toEqual([
      ['x', 'xxxxxxxxxx'],
      ['new', 'full passage'],
      ['old', 'oldoldoldoldoldoldoldoldoldold'],
      ['new', 'short excerpt'],
    ]);
  });

  it('keeps the current passage when only one fits the budget', () => {
    const matches = [passage('old', 0.9, 'o'.repeat(40)), passage('new', 0.1, 'n'.repeat(40))];
    const bundle = assemble({ matches, tokenBudget: 12 });
    expect(list(bundle)).toEqual(['new:match:0.1']);
    expect(bundle.truncated).toBe(true);
  });

  it('cuts a current passage that is too long, rather than lose both notes', () => {
    const long = { ...passage('new', 0, 'n'.repeat(400)), heading: 'Storage' };
    const old = passage('old', 0.5, 'o'.repeat(40));
    const cut = (matches: ContextCandidate[], tokenBudget: number) => {
      const bundle = assemble({ matches, tokenBudget, findPassage: () => long });
      expect(bundle.usedTokens).toBe(tokenBudget);
      expect(bundle.truncated).toBe(true);
      return bundle.items.map((item) => [item.path, item.text]);
    };
    // The heading and its line break take 8 of the 48 characters.
    expect(cut([old], 12)).toEqual([['new', 'n'.repeat(40)]]);
    expect(cut([passage('x', 0.9, 'x'.repeat(40)), old], 22)).toEqual([
      ['x', 'x'.repeat(40)],
      ['new', 'n'.repeat(40)],
    ]);
    // With no room for any of its text, it is left out.
    const full = [passage('x', 0.9, 'x'.repeat(40)), old, passage('new', 0.1, 'n'.repeat(400))];
    expect(cut(full, 10)).toEqual([['x', 'x'.repeat(40)]]);
  });

  it('ends a cut passage after a whole word', () => {
    const cut = (text: string, tokenBudget: number) => {
      const matches = [passage('old', 0.5, 'MySQL'), passage('new', 0.1, text)];
      const bundle = assemble({ matches, tokenBudget });
      expect(bundle.truncated).toBe(true);
      return bundle.items.map((item) => item.text);
    };
    expect(cut('It costs 15000 dollars a year', 3)).toEqual(['It costs']);
    // These are exactly the 16 characters that fit, so the last word stays.
    expect(cut('It costs 1500000 dollars a year', 4)).toEqual(['It costs 1500000']);
    // The cut leaves room for the old passage, but the bundle ends there.
    expect(cut('Moved to https://example.com/a/long/path', 8)).toEqual(['Moved to']);
  });

  it('leaves out a passage that is too long when it does not stand in for an old one', () => {
    for (const path of ['x', 'new']) {
      const bundle = assemble({ matches: [passage(path, 0.9, 'x'.repeat(400))], tokenBudget: 12 });
      expect([bundle.items, bundle.truncated]).toEqual([[], true]);
    }
    // Only the first passage of the current note stands in for the old one.
    const matches = [
      passage('new', 0.9, 'n'.repeat(40)),
      passage('new', 0.8, 'm'.repeat(400)),
      passage('old', 0.5),
    ];
    const bundle = assemble({ matches, tokenBudget: 12 });
    expect(bundle.items.map((item) => item.text)).toEqual(['n'.repeat(40)]);
  });
});
