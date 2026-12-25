/**
 * Pure helpers for **replaced notes**. A note says what it replaces with
 * `supersedes: "[[Old note]]"` in its frontmatter, or with
 * `[[Old note|rel:supersedes]]` in its text. Search, `get_context` and `think`
 * use this to label the old note and to list the current one above it.
 *
 * The links come from `buildGraph`, so these helpers never disagree with the
 * graph about what links where.
 */
import { buildGraph, type GraphDocument } from './graph.js';

/** The relation that marks its target as replaced. */
export const SUPERSEDES_RELATION = 'supersedes';

/** Path of each replaced document → sorted paths of the notes that are current. */
export type SupersededBy = ReadonlyMap<string, string[]>;

/**
 * Find every replaced document and follow the replacements to the current notes:
 * when C replaces B and B replaces A, both A and B lead to C. A document replaced
 * by two notes leads to both. Links to missing notes and to the note itself are
 * ignored, and so are the links of a loop, which never say which note is current.
 */
export function findSuperseded(documents: readonly GraphDocument[]): SupersededBy {
  // Resolving links is slow on a large vault, and this runs after every write. A
  // note without the word can't declare the relation, so only its path is needed.
  const declares = (doc: GraphDocument) => doc.content.includes(SUPERSEDES_RELATION);
  if (!documents.some(declares)) {
    return new Map();
  }
  const graph = buildGraph(
    documents.map((doc) => (declares(doc) ? doc : { path: doc.path, content: '' })),
  );

  const missing = new Set(graph.nodes.filter((node) => node.unresolved).map((node) => node.id));
  const replacements = new Map<string, string[]>();
  for (const { source, target, type } of graph.edges) {
    if (type === SUPERSEDES_RELATION && !missing.has(target)) {
      replacements.set(target, [...(replacements.get(target) ?? []), source]);
    }
  }

  const withoutLoops = new Map(
    [...replacements].map(([path, newer]) => [
      path,
      newer.filter((next) => !follow(next, replacements).has(path)),
    ]),
  );

  const supersededBy = new Map<string, string[]>();
  for (const path of withoutLoops.keys()) {
    const current = [...follow(path, withoutLoops)].filter(
      (next) => !withoutLoops.get(next)?.length,
    );
    if (current.length > 0) {
      supersededBy.set(
        path,
        current.sort((a, b) => a.localeCompare(b)),
      );
    }
  }
  return supersededBy;
}

/** Every note reached from `path` by going from old to new. */
function follow(path: string, replacements: ReadonlyMap<string, string[]>): Set<string> {
  const reached = new Set<string>();
  const queue = [path];
  for (const old of queue) {
    for (const newer of replacements.get(old) ?? []) {
      if (!reached.has(newer)) {
        reached.add(newer);
        queue.push(newer);
      }
    }
  }
  return reached;
}

/**
 * Move each current note that ranks below a note it replaced to directly above
 * it. Everything else keeps its order. When a note has several items (search
 * hits can be passages), its best one moves. Call this before cutting the list.
 *
 * A current note that isn't in the list is skipped. Pass `find` to choose the item
 * yourself, including one that isn't in the list.
 */
export function listCurrentFirst<T extends { path: string }>(
  items: readonly T[],
  supersededBy: SupersededBy,
  find?: (path: string) => T | undefined,
): T[] {
  if (supersededBy.size === 0) {
    return [...items];
  }

  const best = new Map<string, { item: T; rank: number }>();
  items.forEach((item, rank) => {
    if (!best.has(item.path)) {
      best.set(item.path, { item, rank });
    }
  });
  const rankOf = (path: string) => best.get(path)?.rank ?? items.length;

  const listed = new Set<string>();
  const ordered = new Set<T>();
  for (const item of items) {
    const current = supersededBy.get(item.path) ?? [];
    for (const path of [...current].sort((a, b) => rankOf(a) - rankOf(b))) {
      const newer = listed.has(path) ? undefined : (find?.(path) ?? best.get(path)?.item);
      if (newer) {
        ordered.add(newer);
        listed.add(path);
      }
    }
    ordered.add(item);
    listed.add(item.path);
  }
  return [...ordered];
}

/** Label the replaced documents in a list with the notes that are current. */
export function labelSuperseded<T extends { path: string }>(
  items: readonly T[],
  supersededBy: SupersededBy,
): (T & { supersededBy?: string[] })[] {
  return items.map((item) => {
    const current = supersededBy.get(item.path);
    return current ? { ...item, supersededBy: current } : item;
  });
}
