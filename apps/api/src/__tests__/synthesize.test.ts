import { afterEach, describe, expect, it, vi } from 'vitest';
import { assembleAnswerKit, assembleContextBundle } from '@repo/shared';

import { synthesizeAnswer } from '../think/synthesize.js';

/** The two prompts sent for a question about an old note and an unrelated one. */
async function prompts(supersededBy: Map<string, string[]>): Promise<string[]> {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    Response.json({ choices: [{ message: { content: 'Answer [1].' } }] }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const bundle = assembleContextBundle({
    query: 'Which database?',
    tokenBudget: 1000,
    matches: [
      { path: 'mysql.md', heading: 'Database', text: 'We use MySQL.', score: 0.9 },
      { path: 'postgres.md', text: 'We use Postgres.', score: 0.2 },
    ],
    supersededBy,
  });
  const answer = await synthesizeAnswer({
    config: { apiKey: 'test', model: 'test' },
    kit: assembleAnswerKit('Which database?', bundle),
  });
  expect(answer).toBe('Answer [1].');
  const { messages } = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
    messages: { content: string }[];
  };
  return messages.map((message) => message.content);
}

describe('synthesizeAnswer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('marks a replaced source and tells the model to answer from the current one', async () => {
    const [system, user] = await prompts(new Map([['mysql.md', ['postgres.md']]]));
    expect(user).toBe(
      'Question: Which database?\n\nSources:\n' +
        '[1] postgres.md\nWe use Postgres.\n\n' +
        '[2] mysql.md › Database (replaced by postgres.md)\nWe use MySQL.',
    );
    expect(system).toContain('Answer from the source that replaced it');
  });

  it('says nothing about replaced sources when there are none', async () => {
    const [system, user] = await prompts(new Map());
    expect(user).toContain('[1] mysql.md › Database\nWe use MySQL.');
    expect(system + user).not.toMatch(/replaced/);
  });
});
