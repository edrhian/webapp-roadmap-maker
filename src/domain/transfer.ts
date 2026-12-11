import { z } from 'zod';
import { LIMITS, newId, roadmapSchema, type Roadmap } from './model';

/** Present when "Export all" had to split a library, so an import can tell which files are missing. */
const backupSchema = z.object({
  id: z.string().min(1).max(36),
  part: z.number().int().min(1).max(99_999),
  total: z.number().int().min(2).max(99_999),
}).refine((b) => b.part <= b.total, 'Part number exceeds the total');

export type Backup = z.infer<typeof backupSchema>;

const MAX_OMITTED = 9_999_999;

const FULL = 'local-roadmaps';
/**
 * Marks a split or incomplete backup. Readers that predate it reject the file instead of
 * restoring it as if it were the whole library.
 */
const PARTIAL = 'local-roadmaps-partial';

const bundleSchema = z.object({
  format: z.enum([FULL, PARTIAL]), // older partial backups still carry the FULL marker
  backup: backupSchema.optional(),
  /** How many roadmaps "Export all" had to leave out of this backup. */
  omitted: z.number().int().min(1).max(MAX_OMITTED).optional(),
  roadmaps: z.array(roadmapSchema).min(1).max(LIMITS.roadmaps),
});

// An empty tag list is left out of files (the reader defaults it), so a roadmap without tags is exactly
// as large as it was before tags existed and a backup that was restorable stays restorable.
// Raw stored rows may predate tags (or be damaged), so only a real empty array is dropped.
const slim = (r: Roadmap) => ({
  ...r,
  ...(Array.isArray(r.tags) && r.tags.length === 0 ? { tags: undefined } : {}),
});

export const exportJson = (roadmaps: Roadmap[], backup?: Backup, omitted?: number) =>
  JSON.stringify({ format: backup || omitted ? PARTIAL : FULL, backup, omitted: omitted || undefined, roadmaps: roadmaps.map(slim) }, null, 2);

/** A copy of data the app cannot restore. The different `format` stops it passing for a backup. */
export const rawJson = (roadmaps: Roadmap[]) => JSON.stringify({ format: 'local-roadmaps-raw', roadmaps: roadmaps.map(slim) }, null, 2);

export const byteLength = (s: string) => new TextEncoder().encode(s).length;

const UUID_SIZED = 'x'.repeat(36);
const LARGEST_BACKUP: Backup = { id: UUID_SIZED, part: 99_999, total: 99_999 };

/** `x` with its id lengthened to a UUID's size if shorter. Tolerates damaged stored data. */
function withRoomyId(x: any): any {
  if (!x || typeof x !== 'object') return x;
  const idBytes = (id: unknown) => byteLength(JSON.stringify(id) ?? '');
  return idBytes(x.id) < idBytes(UUID_SIZED) ? { ...x, id: UUID_SIZED } : x;
}

const mapList = (v: unknown, f: (x: any) => any) => (Array.isArray(v) ? Array.from(v, f) : v);

function roomyItem(item: any): any {
  if (!item || typeof item !== 'object') return item;
  return { ...withRoomyId(item), resources: mapList(item.resources, withRoomyId), children: mapList(item.children, roomyItem) };
}

/**
 * Worst-case size of a file holding this roadmap: as one part of a split or incomplete backup,
 * and after restoring has given it new (UUID) ids. Within the limit means it can be restored.
 */
export function restorableBytes(r: Roadmap): number {
  const roomy = { ...withRoomyId(r), nodes: mapList(r.nodes, roomyItem) } as Roadmap;
  return byteLength(exportJson([roomy], LARGEST_BACKUP, MAX_OMITTED));
}

/**
 * Splits a library into bundles that each pass `parseImport`. Roadmaps too large to be
 * restored are left out and returned in `omitted`, so the caller can say so.
 */
export function exportParts(roadmaps: Roadmap[]): { parts: string[]; omitted: Roadmap[] } {
  const groups: Roadmap[][] = [];
  const omitted: Roadmap[] = [];
  let size = 0;
  for (const r of roadmaps) {
    const own = restorableBytes(r); // summing these slightly overestimates a combined bundle
    if (own > LIMITS.fileBytes) {
      omitted.push(r);
      continue;
    }
    const group = groups.at(-1);
    if (group && group.length < LIMITS.roadmaps && size + own <= LIMITS.fileBytes) {
      group.push(r);
      size += own;
    } else {
      groups.push([r]);
      size = own;
    }
  }
  const id = newId();
  const parts = groups.map((g, i) => {
    const json = exportJson(g, groups.length > 1 ? { id, part: i + 1, total: groups.length } : undefined, omitted.length);
    parseImport(json);
    return json;
  });
  return { parts, omitted };
}

const LISTED_PARTS = 10;

/**
 * Backup sets among the imported files that do not have all their parts. Totals come from
 * the files, so only the first few missing numbers are listed and the rest are just counted.
 */
export function missingParts(backups: Backup[]) {
  const sets = new Map<string, { total: number; have: Set<number> }>();
  for (const b of backups) {
    const key = JSON.stringify([b.id, b.total]);
    const set = sets.get(key) ?? { total: b.total, have: new Set<number>() };
    set.have.add(b.part);
    sets.set(key, set);
  }
  return [...sets.values()]
    .filter(({ total, have }) => have.size < total)
    .map(({ total, have }) => {
      const listed: number[] = [];
      const count = total - have.size;
      for (let n = 1; listed.length < Math.min(count, LISTED_PARTS); n++) if (!have.has(n)) listed.push(n);
      return { total, count, listed };
    });
}

/** Bounds the memory and main-thread work of one selection. Call before reading any file. */
export function checkSelection(sizes: number[]) {
  if (sizes.length > LIMITS.selectionFiles || sizes.reduce((a, b) => a + b, 0) > LIMITS.selectionBytes) {
    throw new Error('Selection is too large (at most 100 files and 50 MB together). Import in smaller batches.');
  }
}

export type Bundle = { roadmaps: Roadmap[]; backup?: Backup; omitted?: number };

/**
 * Combines the files of one selection. A file selected twice is read once; two different
 * files claiming the same backup part are rejected.
 */
export function mergeFiles(files: { name: string; text: string }[]) {
  const seen = new Set<string>();
  const parts = new Set<string>();
  const list: Roadmap[] = [];
  const backups: Backup[] = [];
  let omitted = 0;
  let duplicates = 0;
  for (const { name, text } of files) {
    if (seen.has(text)) {
      duplicates++;
      continue;
    }
    seen.add(text);
    try {
      const bundle = parseBundle(unwrapHtml(text));
      if (bundle.backup) {
        const key = JSON.stringify([bundle.backup.id, bundle.backup.total, bundle.backup.part]);
        if (parts.has(key)) throw new Error(`A different file in this selection is also part ${bundle.backup.part} of this backup.`);
        parts.add(key);
        backups.push(bundle.backup);
      }
      omitted = Math.max(omitted, bundle.omitted ?? 0);
      list.push(...bundle.roadmaps);
      if (list.length > LIMITS.selectionRoadmaps) throw new Error('Selection holds more than 1000 roadmaps. Import in smaller batches.');
    } catch (e) {
      throw new Error(`${name}: ${(e as Error).message}`);
    }
  }
  return { list, backups, omitted, duplicates };
}

/** Parses an untrusted file. Throws an Error with a readable message. */
export const parseImport = (raw: string): Roadmap[] => parseBundle(raw).roadmaps;

/** A roadmap exported as a web page carries its data in this block (see viewerExport.ts). */
const DATA_OPEN = '<script type="application/json" id="roadmap-data">';

/** The JSON of a file: the file itself, or the roadmap inside an exported web page. */
export function unwrapHtml(text: string): string {
  if (!/^\s*<(?:!doctype|html)/i.test(text)) return text;
  // Plain searches, so the time taken is linear in the size of the file. The data never contains a closing tag.
  const start = text.indexOf(DATA_OPEN);
  const end = start < 0 ? -1 : text.indexOf('</script>', start + DATA_OPEN.length);
  if (end < 0) throw new Error('This web page has no roadmap data. Only pages exported from this app can be imported.');
  return text.slice(start + DATA_OPEN.length, end);
}

/** `keepIds` keeps the ids as written (for the viewer, which keys a visitor's progress by item id). */
export function parseBundle(raw: string, options: { keepIds?: boolean } = {}): Bundle {
  if (byteLength(raw) > LIMITS.fileBytes) throw new Error('File is larger than 10 MB.');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('File is not valid JSON.');
  }
  const result = bundleSchema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error(`Invalid roadmap file at "${issue.path.join('.') || '(root)'}": ${issue.message}`);
  }
  const { roadmaps, backup, omitted } = result.data;
  return { roadmaps: options.keepIds ? roadmaps : roadmaps.map(uniqueItemIds), backup, omitted };
}

/** Item and resource ids from a file are never trusted to be unique. */
function uniqueItemIds(r: Roadmap): Roadmap {
  const fresh = <T extends { resources: { id: string }[] }>(i: T) => ({
    ...i, id: newId(), resources: i.resources.map((x) => ({ ...x, id: newId() })),
  });
  return { ...r, nodes: r.nodes.map((n) => ({ ...fresh(n), children: n.children.map(fresh) })) };
}

export function resetProgress(r: Roadmap): Roadmap {
  return {
    ...r,
    nodes: r.nodes.map((n) => ({
      ...n, status: 'unstarted' as const,
      children: n.children.map((c) => ({ ...c, status: 'unstarted' as const })),
    })),
  };
}
