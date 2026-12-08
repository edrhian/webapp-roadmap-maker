import { z } from 'zod';

// Zod's compiled mode relies on eval, which the Content-Security-Policy forbids.
z.config({ jitless: true });

export const LIMITS = {
  fileBytes: 10 * 1024 * 1024,
  roadmaps: 500,
  // One import selection, across all its files.
  selectionFiles: 100,
  selectionBytes: 50 * 1024 * 1024,
  selectionRoadmaps: 1000,
  nodes: 200,
  children: 50,
  resources: 50,
  title: 200,
  tags: 10,
  tag: 30,
  notes: 50,
  note: 500,
  cells: 2000, // free layout: positions are whole grid cells, 0..cells in each direction (20000px)
  offset: 100, // free layout: a sub-node's offset from its parent, in cells, -offset..offset
  cols: 4,
  text: 20_000,
  url: 2048,
} as const;

/** Returns a normalised http(s) URL, or null for anything else (javascript:, data:, file:, …). */
export function safeUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null; // no credentials hidden in links
    return u.href.length <= LIMITS.url ? u.href : null;
  } catch {
    return null;
  }
}

const id = z.string().min(1).max(100);
const title = z.string().trim().min(1).max(LIMITS.title);
const text = z.string().max(LIMITS.text).default('');
// Stored tags are always in the form the editor produces: single spaces, no commas, no control characters.
const tag = z.string().transform((s) => s.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1).max(LIMITS.tag).regex(/^[^,\p{Cc}]*$/u, 'No commas or control characters.'));
// toLowerCase (not toLocaleLowerCase): uniqueness must not depend on the reader's locale.
const tags = z.array(tag).max(LIMITS.tags).default([])
  .refine((t) => new Set(t.map((x) => x.toLowerCase())).size === t.length, 'Duplicate tags.');

const resource = z.object({
  id,
  label: title,
  url: z.string().max(LIMITS.url)
    .refine((v) => safeUrl(v) !== null, 'Only http and https links without credentials are allowed')
    .transform((v) => safeUrl(v)!)
    .optional(),
  note: z.string().max(LIMITS.text).optional(),
});

const item = {
  id,
  title,
  description: text,
  resources: z.array(resource).max(LIMITS.resources).default([]),
  status: z.enum(['unstarted', 'done', 'skipped']).default('unstarted'),
};

// z.object drops unknown keys, so nothing unexpected reaches the database.
// Free layout (all optional, in grid cells). A node's x/y is its card's top-left corner; `side` and `cols`
// choose where and in how many columns its sub-nodes sit; a sub-node's dx/dy (from its parent's corner) is
// only present once it was dragged away from that arrangement.
const cell = z.number().int().min(0).max(LIMITS.cells);
const offset = z.number().int().min(-LIMITS.offset).max(LIMITS.offset);
const subNode = z.object({ ...item, dx: offset.optional(), dy: offset.optional(), children: z.array(z.never()).max(0).default([]) });
const node = z.object({
  ...item,
  // A header is a title-only item on the path: it can't hold a status, description, resources or sub-nodes.
  kind: z.enum(['node', 'header']).optional(),
  x: cell.optional(),
  y: cell.optional(),
  side: z.enum(['right', 'left', 'top', 'bottom']).optional(),
  cols: z.number().int().min(1).max(LIMITS.cols).optional(),
  children: z.array(subNode).max(LIMITS.children).default([]),
}).transform((n) => (n.kind === 'header'
  ? { ...n, description: '', resources: [], status: 'unstarted' as const, children: [], side: undefined, cols: undefined }
  : n));

// A note is free text outside the path. x/y (grid cells) are only present once it was placed by dragging.
const note = z.object({ id, text: z.string().trim().min(1).max(LIMITS.note), x: cell.optional(), y: cell.optional() });

// Older payloads predate some keys (v1: tags; v1 and v2: notes), so those are unknown fields there and are ignored.
// If normalising an older row fails, the row is passed on as unusable (null) so it shows up as damaged; it is
// never handed to the v3 rules, which would read an ignored legacy field differently.
const dropNewerKeys = (v: unknown): unknown => {
  try { return dropNewerKeysUnsafe(v); } catch { return null; }
};
const dropNewerKeysUnsafe = (v: unknown) => {
  const ver = v && typeof v === 'object' ? (v as { schemaVersion?: unknown }).schemaVersion : undefined;
  if (ver !== 1 && ver !== 2) return v;
  // Headers exist from v3 on: an older file's node `kind` is an unknown field and is ignored, as before.
  const nodes = (v as { nodes?: unknown }).nodes;
  // Array.from reads elements by index and ignores own `map`/`constructor` properties that structured cloning can
  // leave on a stored array; it must not make this throw (that would fail the whole library read instead of just this row's validation).
  const plain = Array.isArray(nodes)
    ? Array.from(nodes, (n: unknown) => (n && typeof n === 'object' ? { ...n, kind: undefined } : n))
    : nodes;
  return { ...(v as object), nodes: plain, notes: undefined, ...(ver === 1 ? { tags: undefined } : {}) };
};

export const roadmapSchema = z.preprocess(dropNewerKeys, z.object({
  // v1 (no tags) and v2 (no notes) files and stored rows are accepted and come out as v3.
  schemaVersion: z.union([z.literal(1), z.literal(2), z.literal(3)]).transform(() => 3 as const),
  id,
  title,
  description: text,
  tags,
  nodes: z.array(node).max(LIMITS.nodes).default([]),
  notes: z.array(note).max(LIMITS.notes).default([]),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
}));

export type Roadmap = z.infer<typeof roadmapSchema>;
export type RoadmapNode = Roadmap['nodes'][number];
export type SubNode = RoadmapNode['children'][number];
export type Note = Roadmap['notes'][number];
export type Item = RoadmapNode | SubNode;
export const isHeader = (i: Item) => 'kind' in i && i.kind === 'header';
export type Resource = Item['resources'][number];
export type Status = Item['status'];

export const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

export function newItem(name: string): RoadmapNode {
  return { id: newId(), title: name, description: '', resources: [], status: 'unstarted', children: [] };
}

export const newHeader = (name: string): RoadmapNode => ({ ...newItem(name), kind: 'header' });
export const newNote = (text: string): Note => ({ id: newId(), text });

export function newRoadmap(name: string, description = ''): Roadmap {
  const t = now();
  return { schemaVersion: 3, id: newId(), title: name, description, tags: [], nodes: [], notes: [], createdAt: t, updatedAt: t };
}
