import { positioned, offsetsOf, own, relBounds, resolve, subWidth, type Layout, type Side } from './layout';
import { LIMITS, isHeader, type Item, type Note, type Roadmap, type RoadmapNode, type SubNode } from './model';

export const allItems = (r: Roadmap): Item[] => r.nodes.flatMap((n) => [n, ...n.children]);

export function progress(r: Roadmap) {
  const items = allItems(r).filter((i) => !isHeader(i)); // headers carry no status
  const done = items.filter((i) => i.status === 'done').length;
  const skipped = items.filter((i) => i.status === 'skipped').length;
  const counted = items.length - skipped;
  return {
    total: items.length,
    done,
    skipped,
    left: counted - done,
    percent: counted === 0 ? null : Math.floor((done * 100) / counted),
  };
}

export function findItem(r: Roadmap, id: string): Item | undefined {
  return allItems(r).find((i) => i.id === id);
}

export function updateItem(r: Roadmap, id: string, patch: Partial<Omit<Item, 'id' | 'children'>>): Roadmap {
  return {
    ...r,
    nodes: r.nodes.map((n) => ({
      ...(n.id === id ? { ...n, ...patch } : n),
      children: n.children.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    })),
  };
}

export function removeItem(r: Roadmap, id: string): Roadmap {
  return {
    ...r,
    nodes: r.nodes.filter((n) => n.id !== id).map((n) => ({ ...n, children: n.children.filter((c) => c.id !== id) })),
  };
}

function swap<T extends { id: string }>(list: T[], id: string, by: -1 | 1): T[] {
  const i = list.findIndex((x) => x.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const copy = [...list];
  [copy[i], copy[j]] = [copy[j], copy[i]];
  return copy;
}

/** Where an item sits among its siblings: a node among nodes, a sub-node among its parent's sub-nodes. */
export function canMove(r: Roadmap, id: string): { up: boolean; down: boolean } {
  const list = r.nodes.some((n) => n.id === id) ? r.nodes : r.nodes.find((n) => n.children.some((c) => c.id === id))?.children;
  const i = list ? list.findIndex((x) => x.id === id) : -1;
  return { up: i > 0, down: i >= 0 && i < list!.length - 1 };
}

/** Moves a node (with its sub-nodes) or a sub-node one place up (-1) or down (1) among its siblings. */
export function moveItem(r: Roadmap, id: string, by: -1 | 1): Roadmap {
  const nodes: RoadmapNode[] = swap(r.nodes, id, by);
  return { ...r, nodes: nodes.map((n) => ({ ...n, children: swap(n.children, id, by) })) };
}

/** Inserts `node` right after `afterId`. An empty `afterId` means "at the end"; a stale one is an error. */
export function addNodeAfter(r: Roadmap, afterId: string, node: RoadmapNode): Roadmap {
  if (r.nodes.length >= LIMITS.nodes) throw new Error(`A roadmap can have at most ${LIMITS.nodes} nodes.`);
  const i = afterId === '' ? r.nodes.length - 1 : r.nodes.findIndex((n) => n.id === afterId);
  if (i < -1 || (afterId !== '' && i < 0)) throw new Error('This item no longer exists.');
  const nodes = [...r.nodes];
  // In a free layout the new node must be placed too, or the layout would fall back to automatic:
  // directly below the node it follows (the canvas clamp keeps it inside; the user can drag it).
  const before = i >= 0 ? r.nodes[i] : undefined;
  const placed = before && positioned(r.nodes)
    ? { x: before.x!, y: Math.min(Math.ceil(before.y! + relBounds(offsetsOf(before), subWidth(before)).maxY) + 4, LIMITS.cells) }
    : null;
  nodes.splice(i + 1, 0, placed ? { ...node, ...placed } : node);
  return { ...r, nodes };
}

/** On a path node, appends a sub-node to it. On a sub-node, inserts a sibling right after it. */
export function addSubNode(r: Roadmap, targetId: string, sub: SubNode): Roadmap {
  const parent = r.nodes.find((n) => n.id === targetId || n.children.some((c) => c.id === targetId));
  if (!parent) throw new Error('This item no longer exists.');
  if (isHeader(parent)) throw new Error('A header can’t have sub-nodes.');
  if (parent.children.length >= LIMITS.children) throw new Error(`A node can have at most ${LIMITS.children} sub-nodes.`);
  const children = [...parent.children];
  const i = parent.id === targetId ? children.length - 1 : children.findIndex((c) => c.id === targetId);
  children.splice(i + 1, 0, sub);
  return { ...r, nodes: r.nodes.map((n) => (n === parent ? { ...n, children } : n)) };
}

/** Turns "a, B,  c" into clean tags: trimmed, spaces collapsed, no empties, no case-insensitive duplicates, within the limits. */
export function parseTags(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input.split(',')) {
    const t = raw.replace(/\s+/g, ' ').trim();
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    if (t.length > LIMITS.tag) throw new Error(`A tag can have at most ${LIMITS.tag} characters: "${t.slice(0, 12)}…"`);
    seen.add(key);
    out.push(t);
  }
  if (out.length > LIMITS.tags) throw new Error(`A roadmap can have at most ${LIMITS.tags} tags.`);
  return out;
}

/** Every tag in use, one spelling each (the first seen), sorted. */
export function allTags(roadmaps: Roadmap[]): string[] {
  const byKey = new Map<string, string>();
  for (const r of roadmaps) for (const t of r.tags) if (!byKey.has(t.toLowerCase())) byKey.set(t.toLowerCase(), t);
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

/** True when the roadmap has every one of `wanted` (case-insensitive). */
export const hasTags = (r: Roadmap, wanted: string[]) => wanted.every((w) => r.tags.some((t) => t.toLowerCase() === w.toLowerCase()));

/** Appends a note (it has no place on the path). */
export function addNote(r: Roadmap, note: Note): Roadmap {
  if (r.notes.length >= LIMITS.notes) throw new Error(`A roadmap can have at most ${LIMITS.notes} notes.`);
  const next = { ...r, notes: [...r.notes, note] };
  // A saved free layout has to stay showable: refuse a note that would leave it no place to go.
  if (positioned(r.nodes) && resolve(r.nodes, null, r.notes) && !resolve(next.nodes, null, next.notes)) {
    throw new Error('There is no room left on the canvas for another note. Move or delete something first.');
  }
  return next;
}

export function updateNote(r: Roadmap, id: string, text: string): Roadmap {
  if (!r.notes.some((n) => n.id === id)) throw new Error('This note no longer exists.');
  return { ...r, notes: r.notes.map((n) => (n.id === id ? { ...n, text } : n)) };
}

export const removeNote = (r: Roadmap, id: string): Roadmap => ({ ...r, notes: r.notes.filter((n) => n.id !== id) });

/** Saves a drag: parent positions and sub-node offsets, for the ids that still exist (stale ids are ignored). */
export function setLayout(r: Roadmap, layout: Layout): Roadmap {
  const cell = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));
  return {
    ...r,
    notes: r.notes.map((n) => {
      const p = own(layout.pos, n.id);
      return p ? { ...n, x: cell(p.x, 0, LIMITS.cells), y: cell(p.y, 0, LIMITS.cells) } : n;
    }),
    nodes: r.nodes.map((n) => {
      const p = own(layout.pos, n.id);
      return {
        ...n,
        ...(p ? { x: cell(p.x, 0, LIMITS.cells), y: cell(p.y, 0, LIMITS.cells) } : {}),
        children: n.children.map((c) => {
          const o = own(layout.off, c.id);
          return o ? { ...c, dx: cell(o.x, -LIMITS.offset, LIMITS.offset), dy: cell(o.y, -LIMITS.offset, LIMITS.offset) } : c;
        }),
      };
    }),
  };
}

/**
 * Chooses the side and/or column count of a node's sub-nodes and arranges all of them that way. A setting that
 * is not given is taken from the stored node, so two quick changes can't undo each other.
 */
export function setSubLayout(r: Roadmap, id: string, choice: { side?: Side; cols?: number }): Roadmap {
  if (!r.nodes.some((n) => n.id === id)) throw new Error('This item no longer exists.');
  return {
    ...r,
    nodes: r.nodes.map((n) => (n.id !== id ? n : {
      ...n,
      side: choice.side ?? n.side ?? 'right',
      cols: choice.cols ?? n.cols ?? 1,
      children: n.children.map(({ dx: _x, dy: _y, ...c }) => c),
    })),
  };
}

/** Back to the automatic layout: drops every position, side, column count and sub-node offset. */
export function resetLayout(r: Roadmap): Roadmap {
  return {
    ...r,
    notes: r.notes.map(({ x: _x, y: _y, ...n }) => n),
    nodes: r.nodes.map(({ x: _x, y: _y, side: _s, cols: _c, ...n }) => ({ ...n, children: n.children.map(({ dx: _dx, dy: _dy, ...c }) => c) })),
  };
}
