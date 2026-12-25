/**
 * Pure helpers for assembling a token-budgeted "context bundle" — the passages
 * an agent should read before answering or editing. The retrieval (semantic
 * ranking, reading the focus note, computing backlinks) happens in the API
 * route against the cached index; everything here is pure and unit-tested:
 * token estimation, de-duping, budget packing, and bundle shaping.
 *
 * Tokens are approximated as `ceil(chars / 4)` so there is no tokenizer
 * dependency — close enough to pack a budget for a local, offline tool.
 */

import { documentFormatForPath, type DocumentFormat } from './documents.js';
import { labelSuperseded, listCurrentFirst, type SupersededBy } from './supersession.js';

/** A retrieved passage, before it is placed into a bundle. */
export interface ContextCandidate {
  path: string;
  heading?: string;
  /** The passage text fed to the LLM. */
  text: string;
  /** Relevance score (cosine similarity for matches; 0 for neighbors). */
  score: number;
}

/** A passage included in the assembled bundle. */
export interface ContextItem extends ContextCandidate {
  format: DocumentFormat;
  /**
   * `match` = ranked for the query; `neighbor` = the focus note, its backlinks, or a
   * current note that didn't match but replaced one that is in the bundle.
   */
  kind: 'match' | 'neighbor';
  /** Paths of the current notes, when other notes have replaced this one. */
  supersededBy?: string[];
}

/**
 * A token-budgeted set of passages, ready to feed an LLM. Returned by
 * `GET /api/context` and the `get_context` MCP tool.
 */
export interface ContextBundle {
  query: string;
  /** The note the bundle was centered on, when one was requested. */
  focusPath?: string;
  /** Approximate token budget requested. */
  tokenBudget: number;
  /** Approximate tokens used by the included items. */
  usedTokens: number;
  items: ContextItem[];
  /** True when the budget was hit and at least one candidate was omitted. */
  truncated: boolean;
}

export interface AssembleContextInput {
  query: string;
  focusPath?: string;
  tokenBudget: number;
  /** Query-ranked passages (highest priority). */
  matches: ContextCandidate[];
  /** Focus-note + backlink context, included after matches if the budget allows. */
  neighbors?: ContextCandidate[];
  /** Which notes have been replaced, and by what. */
  supersededBy?: SupersededBy;
  /** A passage from a current note that isn't among the matches. */
  findPassage?: (path: string) => ContextCandidate | undefined;
}

/** Approximate the token count of a string as `ceil(chars / 4)`. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Approximate the tokens a candidate contributes (its heading counts too). */
function estimateCandidateTokens(candidate: ContextCandidate): number {
  return estimateTokens(
    candidate.heading ? `${candidate.heading}\n${candidate.text}` : candidate.text,
  );
}

/**
 * The start of a passage, up to `tokens` with its heading. It ends after a whole word if
 * there is one, so as not to cut a number or a `^block` id in two. Unchanged if no text
 * would be left.
 */
function cutToFit<T extends ContextCandidate>(candidate: T, tokens: number): T {
  const chars = tokens * 4 - (candidate.heading ? candidate.heading.length + 1 : 0);
  if (chars <= 0 || candidate.text.length <= chars) {
    return candidate;
  }
  const lastBreak = candidate.text.slice(0, chars + 1).search(/\s+\S*$/);
  return { ...candidate, text: candidate.text.slice(0, lastBreak > 0 ? lastBreak : chars) };
}

/**
 * Stable, collision-proof de-dupe key for a passage. JSON-encoding the
 * path/heading/text triple keeps the key plain text (no magic separator byte)
 * while disambiguating any separator that could legitimately appear inside the
 * values, so distinct passages never collide.
 */
function dedupeKey(candidate: ContextCandidate): string {
  return JSON.stringify([candidate.path, candidate.heading ?? '', candidate.text]);
}

/**
 * Pack candidates into a bundle within `tokenBudget`. Matches are considered
 * before neighbors; duplicates (same path+heading+text) are dropped, with the
 * earlier (higher-priority) copy kept. Packing stops at the first candidate that
 * would exceed the budget, marking the bundle `truncated`.
 *
 * A passage from a replaced note always follows one from the note that replaced it,
 * so when the budget has room for only one, the current note stays. If that passage is
 * too long for what is left of the budget, the bundle ends with the start of it.
 */
export function assembleContextBundle(input: AssembleContextInput): ContextBundle {
  const { query, focusPath, tokenBudget, supersededBy = new Map() } = input;

  type Candidate = ContextCandidate & Pick<ContextItem, 'kind'>;
  const matches: Candidate[] = input.matches.map((m) => ({ ...m, kind: 'match' }));
  const neighbors: Candidate[] = (input.neighbors ?? []).map((n) => ({ ...n, kind: 'neighbor' }));
  const findCurrent = (path: string): Candidate | undefined => {
    const match = matches.find((m) => m.path === path);
    if (match) {
      return match;
    }
    const passage = input.findPassage?.(path);
    return passage && { ...passage, kind: passage.score > 0 ? 'match' : 'neighbor' };
  };
  const ordered = labelSuperseded(
    listCurrentFirst([...matches, ...neighbors], supersededBy, findCurrent),
    supersededBy,
  );

  // The current notes that go ahead of an old passage in this list.
  const currentPaths = new Set(ordered.flatMap((item) => item.supersededBy ?? []));

  const seen = new Set<string>();
  const listed = new Set<string>();
  const items: ContextItem[] = [];
  let usedTokens = 0;
  let truncated = false;

  for (const candidate of ordered) {
    const key = dedupeKey(candidate);
    if (seen.has(key)) {
      continue;
    }

    // Without the start of the current note, an answer could lose both it and the old
    // one that would have fitted.
    const standsIn = currentPaths.has(candidate.path) && !listed.has(candidate.path);
    const passage = standsIn ? cutToFit(candidate, tokenBudget - usedTokens) : candidate;

    const cost = estimateCandidateTokens(passage);
    if (usedTokens + cost > tokenBudget) {
      // Budget hit — stop adding and report the bundle as truncated.
      truncated = true;
      break;
    }

    seen.add(key);
    listed.add(candidate.path);
    items.push({ ...passage, format: documentFormatForPath(candidate.path) ?? 'markdown' });
    usedTokens += cost;
    if (passage !== candidate) {
      truncated = true;
      break;
    }
  }

  return {
    query,
    ...(focusPath ? { focusPath } : {}),
    tokenBudget,
    usedTokens,
    items,
    truncated,
  };
}
