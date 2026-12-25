import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AnswerKit,
  Backlink,
  ContextBundle,
  HybridHit,
  MaintenanceFinding,
  SearchMatch,
  SemanticHit,
} from '@repo/shared';

const OLD = 'decisions/mysql.md';
const NEW = 'decisions/postgres.md';

const OLD_NOTE = `---
type: decision
---
# Database

Our database is MySQL. Every service shares the one database, and database backups run at night.
`;
const NEW_NOTE = `---
type: decision
supersedes: "[[mysql]]"
---
# Storage

Postgres stores everything since September. It is the only database that the platform team runs now.
`;
/** The same text without the relation, for checking that only the relation matters. */
const NEW_NOTE_UNLINKED = NEW_NOTE.replace('supersedes: "[[mysql]]"', 'status: "accepted"');

/** Replaced notes, through a live server: labels, order, and current passages. */
describe('replaced notes', () => {
  let contentRoot = '';
  let baseUrl = '';
  let server: http.Server | undefined;

  async function request(method: string, pathname: string, body?: unknown): Promise<Response> {
    const response = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    expect(response.ok, `${method} ${pathname}`).toBe(true);
    return response;
  }
  async function get<T>(pathname: string): Promise<T> {
    return ((await (await request('GET', pathname)).json()) as { data: T }).data;
  }
  const write = (notePath: string, content: string) =>
    request('POST', '/api/file', { path: notePath, content });

  /** `path` of every result, with the labels of the replaced ones. */
  const outline = (items: { path: string; supersededBy?: string[] }[]) =>
    items.map((item) => (item.supersededBy ? [item.path, item.supersededBy] : item.path));

  async function everyEndpoint(query: string) {
    const q = encodeURIComponent(query);
    return {
      search: await get<SearchMatch[]>(`/api/search?q=${q}`),
      semantic: await get<SemanticHit[]>(`/api/semantic-search?q=${q}`),
      hybrid: await get<HybridHit[]>(`/api/hybrid-search?q=${q}`),
      context: (await get<ContextBundle>(`/api/context?q=${q}`)).items,
      think: (await get<AnswerKit>(`/api/think?q=${q}`)).citations,
    };
  }

  beforeEach(async () => {
    contentRoot = await mkdtemp(path.join(os.tmpdir(), 'supersession-root-'));
    process.env.CONTENT_ROOT = contentRoot;
    vi.stubEnv('OPENROUTER_API_KEY', '');
    vi.stubEnv('FSBRAIN_EMBEDDINGS', '');
    vi.resetModules();

    const { createServer } = await import('../server.js');
    const created = createServer();
    server = created;
    await new Promise<void>((resolve) => created.listen(0, () => resolve()));
    const address = created.address();
    if (!address || typeof address === 'string') {
      throw new Error('Unable to determine server address');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await new Promise<void>((resolve, reject) => {
      if (!server) {
        resolve();
        return;
      }
      server.close((error) => (error ? reject(error) : resolve()));
    });
    server = undefined;
    await rm(contentRoot, { recursive: true, force: true });
  });

  it('labels the old decision and lists the current one above it, on all five endpoints', async () => {
    await write(OLD, OLD_NOTE);
    await write(NEW, NEW_NOTE_UNLINKED);
    const before = await everyEndpoint('database');
    for (const [endpoint, items] of Object.entries(before)) {
      expect(outline(items), endpoint).toEqual([OLD, NEW]);
    }

    await request('PUT', '/api/file', { path: NEW, content: NEW_NOTE });
    const after = await everyEndpoint('database');
    for (const [endpoint, items] of Object.entries(after)) {
      expect(outline(items), endpoint).toEqual([NEW, [OLD, [NEW]]]);
      // Only the order and the label change: every score stays with its note.
      const scores = (list: { path: string; score: number }[]) =>
        Object.fromEntries(list.map((item) => [item.path, item.score]));
      expect(scores(items), endpoint).toEqual(scores(before[endpoint as keyof typeof before]));
    }
  });

  it('puts the current note first before `limit` cuts the list', async () => {
    await write(OLD, OLD_NOTE);
    await write(NEW, NEW_NOTE);
    for (const endpoint of ['search', 'semantic-search', 'hybrid-search']) {
      const hits = await get<SearchMatch[]>(`/api/${endpoint}?q=database&limit=1`);
      expect(outline(hits), endpoint).toEqual([NEW]);
    }
  });

  /** Write notes that all match "database" better than `padded` ones do. */
  async function fillVault(count: number) {
    await mkdir(path.join(contentRoot, 'filler'));
    await Promise.all(
      Array.from({ length: count }, (_, i) =>
        writeFile(
          path.join(contentRoot, 'filler', `${String(i).padStart(3, '0')}.md`),
          `Database ${i}: one database, two database copies.`,
        ),
      ),
    );
  }
  const padding = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');

  it('finds a current note that ranks below the notes hybrid search fuses', async () => {
    await fillVault(60);
    // Alike, so it ranks among the filler notes, in the order of the paths.
    const old = 'filler/030-old.md';
    await write(old, 'Database 30: one database, two database copies.');
    const once = `Postgres is the database now. ${padding}`;
    const twice = `Postgres is the database now.\nThe database is Postgres. ${padding}`;
    await write('a-once.md', once);
    await write('b-twice.md', twice);
    const added = ['b-twice.md', 'a-once.md'];
    const before = await get<HybridHit[]>('/api/hybrid-search?q=database&limit=100');
    expect(before.filter((hit) => added.includes(hit.path))).toEqual([]);

    const supersedes = '---\nsupersedes: "[[030-old]]"\n---\n';
    await request('PUT', '/api/file', { path: 'a-once.md', content: supersedes + once });
    await request('PUT', '/api/file', { path: 'b-twice.md', content: supersedes + twice });
    const after = await get<HybridHit[]>('/api/hybrid-search?q=database&limit=100');
    const position = after.findIndex((hit) => hit.path === old);
    expect(position).toBeGreaterThan(12);
    expect(after[position].supersededBy).toEqual(['a-once.md', 'b-twice.md']);
    // Directly above it, the better match first. Every other hit stays as it was.
    const above = after.slice(position - 2, position);
    expect(above.map((hit) => hit.path)).toEqual(added);
    expect(above[0]).toMatchObject({
      sources: ['text', 'semantic'],
      snippet: twice.split('\n')[0],
    });
    expect(above[0].score).toBeLessThan(after[position].score);
    expect(
      after.filter((hit) => !added.includes(hit.path)).map((hit) => [hit.path, hit.score]),
    ).toEqual(before.map((hit) => [hit.path, hit.score]));
  });

  it('uses the best passage of a current note that ranks far down', async () => {
    await fillVault(60);
    await write(OLD, 'Database, database, database, database.');
    await write(
      NEW,
      `---\nsupersedes: "[[mysql]]"\n---\n# Intro\n\nHello.\n\n# Storage\n\nThe database is Postgres. ${padding}`,
    );
    const best = await get<SemanticHit[]>('/api/semantic-search?q=database&limit=1');
    expect(best).toMatchObject([{ path: NEW, heading: 'Storage' }]);

    const bundle = await get<ContextBundle>('/api/context?q=database');
    const kit = await get<AnswerKit>('/api/think?q=database');
    for (const items of [bundle.items, kit.citations]) {
      const position = items.findIndex((item) => item.path === OLD);
      expect(items[position].supersededBy).toEqual([NEW]);
      expect(items[position - 1]).toMatchObject({ path: NEW, heading: 'Storage', kind: 'match' });
      expect(items[position - 1].score).toBeGreaterThan(0);
    }
  });

  /** One note with more passages about a database engine than any search asks for. */
  const writeLongNote = () =>
    write('long.md', Array(230).fill('# Part\n\nDatabase engine.').join('\n\n'));

  it('finds a current note that matches by its words, but not by the phrase', async () => {
    await writeLongNote();
    await write(OLD, 'Engine: database');
    await write(NEW, `---\nsupersedes: "[[mysql]]"\n---\nThe engine runs one database. ${padding}`);
    const hits = await get<HybridHit[]>('/api/hybrid-search?q=database%20engine');
    expect(outline(hits)).toEqual(['long.md', NEW, [OLD, [NEW]]]);
    expect(hits[1]).toMatchObject({ sources: ['semantic'], line: 0 });
    expect(hits[1].snippet).toContain('The engine runs one database.');
  });

  it('changes nothing for a question that has no replaced note among its results', async () => {
    await writeLongNote();
    await write('other.md', `${padding} The database engine is fast.`);
    await write('lunch-old.md', 'Pizza on Friday.');
    const lunch = (field: string) => `---\n${field}: "[[lunch-old]]"\n---\nPasta on Friday.`;
    await write('lunch-new.md', lunch('related'));
    const read = () =>
      Promise.all(
        ['search', 'semantic-search', 'hybrid-search', 'context', 'think'].map((endpoint) =>
          get(`/api/${endpoint}?q=database%20engine&budget=8000`),
        ),
      );
    const before = await read();

    await request('PUT', '/api/file', { path: 'lunch-new.md', content: lunch('supersedes') });
    expect(outline(await get<SearchMatch[]>('/api/search?q=pizza'))).toEqual([
      ['lunch-old.md', ['lunch-new.md']],
    ]);
    expect(await read()).toEqual(before);
  });

  it('orders tag search too', async () => {
    await write('a-old.md', 'Text #storage');
    await write('b-new.md', '---\nsupersedes: "[[a-old]]"\n---\nText #storage');
    expect(outline(await get<SearchMatch[]>('/api/search?tag=storage'))).toEqual([
      'b-new.md',
      ['a-old.md', ['b-new.md']],
    ]);
  });

  it('answers with the current note first, even when it did not match the question', async () => {
    await write(OLD, OLD_NOTE);
    await write(NEW, NEW_NOTE);

    // "MySQL" and "backups" are only in the old note.
    const results = await everyEndpoint('MySQL backups');
    expect(outline(results.semantic)).toEqual([[OLD, [NEW]]]);
    expect(outline(results.hybrid)).toEqual([[OLD, [NEW]]]);

    const kit = await get<AnswerKit>('/api/think?q=MySQL%20backups');
    expect(kit.citations).toMatchObject([
      { n: 1, path: NEW, kind: 'neighbor', score: 0 },
      { n: 2, path: OLD, kind: 'match', supersededBy: [NEW] },
    ]);
    expect(kit.passages[0].text).toContain('Postgres stores everything');
    // The added passage carries no score, so it can't make coverage look better or worse.
    expect(kit.gaps.topScore).toBe(kit.citations[1].score);

    const bundle = await get<ContextBundle>('/api/context?q=MySQL%20backups');
    expect(outline(bundle.items)).toEqual([NEW, [OLD, [NEW]]]);
  });

  it('quotes the title of a current note that has no text', async () => {
    await write(OLD, OLD_NOTE);
    await write(NEW, '---\nsupersedes: "[[mysql]]"\n---\n# We use Postgres since September');
    const bundle = await get<ContextBundle>('/api/context?q=MySQL');
    const kit = await get<AnswerKit>('/api/think?q=MySQL');
    for (const items of [bundle.items, kit.passages]) {
      expect(outline(items)).toEqual([NEW, [OLD, [NEW]]]);
      expect(items[0]).toMatchObject({ text: 'We use Postgres since September', score: 0 });
    }

    // Without any text at all, there is nothing to quote.
    await request('PUT', '/api/file', {
      path: NEW,
      content: '---\nsupersedes: "[[mysql]]"\n---\n',
    });
    expect(outline((await get<AnswerKit>('/api/think?q=MySQL')).citations)).toEqual([[OLD, [NEW]]]);
  });

  it('keeps the current note when the budget has room for one passage', async () => {
    await write(OLD, OLD_NOTE);
    await write(NEW, NEW_NOTE);
    for (const query of ['database', 'MySQL%20backups']) {
      const bundle = await get<ContextBundle>(`/api/context?q=${query}&budget=35`);
      expect(outline(bundle.items), query).toEqual([NEW]);
      expect(bundle.truncated).toBe(true);
      const kit = await get<AnswerKit>(`/api/think?q=${query}&budget=35`);
      expect(outline(kit.citations), query).toEqual([NEW]);
    }
  });

  it('follows the new note as it is created, edited, and deleted', async () => {
    const label = async () => {
      // First after the write is semantic search, which reads the labels before the notes.
      const labels: (string[] | undefined)[] = [];
      for (const endpoint of ['semantic-search', 'search']) {
        const hits = await get<SearchMatch[]>(`/api/${endpoint}?q=MySQL`);
        labels.push(hits.find((hit) => hit.path === OLD)?.supersededBy);
      }
      expect(labels[0]).toEqual(labels[1]);
      return labels[0];
    };

    await write(OLD, OLD_NOTE);
    expect(await label()).toBeUndefined();
    await write(NEW, NEW_NOTE);
    expect(await label()).toEqual([NEW]);
    await write('decisions/sqlite.md', '---\nsupersedes: "[[postgres]]"\n---\nBack to SQLite.');
    expect(await label()).toEqual(['decisions/sqlite.md']);
    await request('DELETE', '/api/path?path=decisions/sqlite.md');
    expect(await label()).toEqual([NEW]);
    await request('PUT', '/api/file', { path: NEW, content: NEW_NOTE_UNLINKED });
    expect(await label()).toBeUndefined();
  });

  it('flags a replaced HTML report', async () => {
    await write('reports/q2.html', '<title>Q2</title><h1>Revenue</h1><p>Revenue grew 4%.</p>');
    await write('reports/q3.md', '---\nsupersedes: "[[reports/q2.html]]"\n---\nQ3 is flat.');
    const kit = await get<AnswerKit>('/api/think?q=revenue');
    expect(outline(kit.citations)).toEqual([
      'reports/q3.md',
      ['reports/q2.html', ['reports/q3.md']],
    ]);
  });

  it('gives backlinks the type of a frontmatter link, and prefers `supersedes`', async () => {
    await write('target.md', 'Text');
    await write('plain.md', 'See [[target]].');
    await write('related.md', '---\nrelated: "[[target]]"\n---\nText');
    await write(
      'new.md',
      '---\nrelated: "[[target]]"\nsupersedes:\n  - "[[target]]"\n---\nReplaces [[target]].',
    );
    await write('typed.md', 'See [[target]], or [[target|rel:supersedes]].');
    await write('both.md', '---\nrelated: "[[target]]"\n---\n[[target|rel:supports]]');
    await write('elsewhere.md', '---\nsupersedes: "[[plain]]"\n---\nSee [[target]].');
    expect(await get<Backlink[]>('/api/backlinks?path=target.md')).toEqual([
      { path: 'both.md', name: 'both.md', type: 'related' },
      { path: 'elsewhere.md', name: 'elsewhere.md' },
      { path: 'new.md', name: 'new.md', type: 'supersedes' },
      { path: 'plain.md', name: 'plain.md' },
      { path: 'related.md', name: 'related.md', type: 'related' },
      { path: 'typed.md', name: 'typed.md', type: 'supersedes' },
    ]);
  });

  it('no longer reports `supersedes` as a schema problem', async () => {
    await write('old-plan.md', '---\ntype: project\n---\n[[new-plan]]');
    await write('new-plan.md', '---\ntype: project\nsupersedes: "[[old-plan]]"\n---\nText');
    const { findings } = await get<{ findings: MaintenanceFinding[] }>('/api/maintenance');
    expect(findings.filter((finding) => finding.kind === 'schema')).toEqual([]);
  });
});
