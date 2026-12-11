import { isHeader, type Item, type Roadmap, type Status } from '../domain/model';

/** A visitor's own progress on a shared roadmap: item id to done or skipped (unstarted is just absent). */
export type Marks = Map<string, 'done' | 'skipped'>;

export const marksKey = (roadmapId: string) => `local-roadmaps-progress:${roadmapId}`;

const items = (r: Roadmap): Item[] => r.nodes.flatMap((n) => [n, ...n.children]).filter((i) => !isHeader(i));

const MAX_MARKS = 20000; // far above any roadmap; stops a corrupt record from growing without bound

/**
 * Reads the stored progress record. It is untrusted: other values and bad JSON are ignored. Ids that this page does not
 * have are KEPT: the record is shared by every copy of the roadmap on this site (another tab, or a re-imported
 * revision with new item ids), and a write from this page must not delete their marks.
 */
export function parseMarks(raw: string | null): Marks {
  const marks: Marks = new Map();
  if (!raw) return marks;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return marks; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return marks;
  for (const [id, status] of Object.entries(data)) {
    if (marks.size >= MAX_MARKS) break;
    if (id.length <= 100 && (status === 'done' || status === 'skipped')) marks.set(id, status);
  }
  return marks;
}

/**
 * What may be written back: never more than the reader accepts. This page's own marks always fit (a roadmap holds far
 * fewer items than MAX_MARKS); marks of other revisions are dropped, last first, only when the record would overflow.
 */
export function fitMarks(marks: Marks, roadmap: Roadmap): Marks {
  if (marks.size <= MAX_MARKS) return marks;
  const mine = forRoadmap(marks, roadmap);
  const others = [...marks].filter(([id]) => !mine.has(id));
  return new Map([...mine, ...others.slice(0, MAX_MARKS - mine.size)]);
}

/** The marks that belong to this page's items. */
export function forRoadmap(marks: Marks, roadmap: Roadmap): Marks {
  const known = new Set(items(roadmap).map((i) => i.id));
  return new Map([...marks].filter(([id]) => known.has(id)));
}

export const stringifyMarks = (marks: Marks) => JSON.stringify(Object.fromEntries(marks));

/** The roadmap as this visitor sees it: every item starts unstarted, then their marks apply. */
export function applyMarks(roadmap: Roadmap, marks: Marks): Roadmap {
  const status = (i: Item): Status => marks.get(i.id) ?? 'unstarted';
  const mark = <T extends Item>(i: T): T => (isHeader(i) ? i : { ...i, status: status(i) });
  return { ...roadmap, nodes: roadmap.nodes.map((n) => ({ ...mark(n), children: n.children.map(mark) })) };
}

/**
 * Changes made on this page that are not saved yet: whether this page's marks were reset (that comes first), then the
 * latest status of each item changed since. Only the latest per item is kept, so the size is bounded by the roadmap.
 */
export type Pending = { reset: boolean; marks: Map<string, Status> };
export const noPending = (): Pending => ({ reset: false, marks: new Map() });
export const pendingReset = (): Pending => ({ reset: true, marks: new Map() });
export const pendingMark = (p: Pending, id: string, status: Status): Pending => ({ reset: p.reset, marks: new Map(p.marks).set(id, status) });

/**
 * The stored record with the pending changes on top, in one pass over one copy. A reset removes this page's marks only
 * (the shared record also holds other revisions' and other tabs' marks, which stay).
 */
export function applyPending(stored: Marks, pending: Pending, roadmap: Roadmap): Marks {
  const next = new Map(stored);
  if (pending.reset) for (const i of items(roadmap)) next.delete(i.id);
  for (const [id, status] of pending.marks) {
    if (status === 'done' || status === 'skipped') next.set(id, status);
    else next.delete(id);
  }
  return next;
}

/** Item ids must be unique, since progress is kept per id. */
export const hasUniqueIds = (roadmap: Roadmap) => {
  const all = roadmap.nodes.flatMap((n) => [n, ...n.children]);
  return new Set(all.map((i) => i.id)).size === all.length;
};
