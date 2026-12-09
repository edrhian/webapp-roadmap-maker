import { z } from 'zod';
import { migrate } from './migrate';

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
  note: 500,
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
  resources: z.array(resource).max(LIMITS.resources).default([])
    .refine((list) => new Set(list.map((r) => r.id)).size === list.length, 'Resource ids must be unique.'), // edits and reordering go by id
  status: z.enum(['unstarted', 'done', 'skipped']).default('unstarted'),
};

// z.object drops unknown keys, so nothing unexpected reaches the database (this also removes the x/y/side/dx/dy
// keys of the old free layout). `cols` is how many columns a node's sub-nodes flow into, left to right, then down.
const subNode = z.object({ ...item, children: z.array(z.never()).max(0).default([]) });
const node = z.object({
  ...item,
  // A header is a title-only item on the path: no status, description, resources, note or sub-nodes.
  kind: z.enum(['node', 'header']).optional(),
  cols: z.number().int().min(1).max(LIMITS.cols).optional(),
  // One short note per node, shown on its left.
  note: z.string().trim().min(1).max(LIMITS.note).optional(),
  children: z.array(subNode).max(LIMITS.children).default([]),
}).transform((n) => (n.kind === 'header'
  ? { ...n, description: '', resources: [], status: 'unstarted' as const, children: [], cols: undefined, note: undefined }
  : n));

export const roadmapSchema = z.preprocess(migrate, z.object({
  // v1-v3 files and stored rows are accepted and come out as v4 (see migrate.ts).
  schemaVersion: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).transform(() => 4 as const),
  id,
  title,
  description: text,
  tags,
  nodes: z.array(node).max(LIMITS.nodes).default([]),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
}));

export type Roadmap = z.infer<typeof roadmapSchema>;
export type RoadmapNode = Roadmap['nodes'][number];
export type SubNode = RoadmapNode['children'][number];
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

export function newRoadmap(name: string, description = ''): Roadmap {
  const t = now();
  return { schemaVersion: 4, id: newId(), title: name, description, tags: [], nodes: [], createdAt: t, updatedAt: t };
}
