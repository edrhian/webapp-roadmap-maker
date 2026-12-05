import type { Item, Roadmap, RoadmapNode } from './model';

export const allItems = (r: Roadmap): Item[] => r.nodes.flatMap((n) => [n, ...n.children]);

export function progress(r: Roadmap) {
  const items = allItems(r);
  const done = items.filter((i) => i.status === 'done').length;
  const skipped = items.filter((i) => i.status === 'skipped').length;
  const counted = items.length - skipped;
  return {
    total: items.length,
    done,
    skipped,
    left: counted - done,
    percent: counted === 0 ? null : Math.floor((done / counted) * 100),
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

export function moveItem(r: Roadmap, id: string, by: -1 | 1): Roadmap {
  const nodes: RoadmapNode[] = swap(r.nodes, id, by);
  return { ...r, nodes: nodes.map((n) => ({ ...n, children: swap(n.children, id, by) })) };
}
