import { isHeader, type Item, type Roadmap, type Status } from '../domain/model';

/** A visitor's own progress on a shared roadmap: item id to done or skipped (unstarted is just absent). */
export type Marks = Map<string, 'done' | 'skipped'>;

export const marksKey = (roadmapId: string) => `local-roadmaps-progress:${roadmapId}`;

const items = (r: Roadmap): Item[] => r.nodes.flatMap((n) => [n, ...n.children]).filter((i) => !isHeader(i));

/** Reads stored progress. It is untrusted: unknown items, other values and bad JSON are ignored. */
export function parseMarks(raw: string | null, roadmap: Roadmap): Marks {
  const marks: Marks = new Map();
  if (!raw) return marks;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return marks; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return marks;
  const known = new Set(items(roadmap).map((i) => i.id));
  for (const [id, status] of Object.entries(data)) {
    if (known.has(id) && (status === 'done' || status === 'skipped')) marks.set(id, status);
  }
  return marks;
}

export const stringifyMarks = (marks: Marks) => JSON.stringify(Object.fromEntries(marks));

/** The roadmap as this visitor sees it: every item starts unstarted, then their marks apply. */
export function applyMarks(roadmap: Roadmap, marks: Marks): Roadmap {
  const status = (i: Item): Status => marks.get(i.id) ?? 'unstarted';
  const mark = <T extends Item>(i: T): T => (isHeader(i) ? i : { ...i, status: status(i) });
  return { ...roadmap, nodes: roadmap.nodes.map((n) => ({ ...mark(n), children: n.children.map(mark) })) };
}

export function setMark(marks: Marks, id: string, status: Status): Marks {
  const next = new Map(marks);
  if (status === 'done' || status === 'skipped') next.set(id, status);
  else next.delete(id);
  return next;
}

/** Item ids must be unique, since progress is kept per id. */
export const hasUniqueIds = (roadmap: Roadmap) => {
  const all = roadmap.nodes.flatMap((n) => [n, ...n.children]);
  return new Set(all.map((i) => i.id)).size === all.length;
};
