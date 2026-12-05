import { z } from 'zod';
import { LIMITS, newId, roadmapSchema, type Roadmap } from './model';

/** Present when "Export all" had to split a library, so an import can tell which files are missing. */
const backupSchema = z.object({
  id: z.string().min(1).max(36),
  part: z.number().int().min(1).max(99_999),
  total: z.number().int().min(2).max(99_999),
}).refine((b) => b.part <= b.total, 'Part number exceeds the total');

export type Backup = z.infer<typeof backupSchema>;

const bundleSchema = z.object({
  format: z.literal('local-roadmaps'),
  backup: backupSchema.optional(),
  roadmaps: z.array(roadmapSchema).min(1).max(LIMITS.roadmaps),
});

export const exportJson = (roadmaps: Roadmap[], backup?: Backup) =>
  JSON.stringify({ format: 'local-roadmaps', backup, roadmaps }, null, 2);

const byteLength = (s: string) => new TextEncoder().encode(s).length;

const UUID_SIZED = 'x'.repeat(36);
const LARGEST_BACKUP: Backup = { id: UUID_SIZED, part: 99_999, total: 99_999 };

/**
 * Worst-case size of a file holding this roadmap: as one part of a split backup, and after
 * "Keep both" has given it a new (UUID) id. Within the limit means it can always be restored.
 */
export function restorableBytes(r: Roadmap): number {
  const idBytes = (id: unknown) => byteLength(JSON.stringify(id) ?? '');
  const id = idBytes(r.id) < idBytes(UUID_SIZED) ? UUID_SIZED : r.id;
  return byteLength(exportJson([{ ...r, id }], LARGEST_BACKUP));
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
    const json = exportJson(g, groups.length > 1 ? { id, part: i + 1, total: groups.length } : undefined);
    parseImport(json);
    return json;
  });
  return { parts, omitted };
}

/** Backup sets among the imported files that do not have all their parts. */
export function missingParts(backups: Backup[]) {
  const sets = new Map<string, { total: number; have: Set<number> }>();
  for (const b of backups) {
    const key = `${b.id}/${b.total}`;
    const set = sets.get(key) ?? { total: b.total, have: new Set<number>() };
    set.have.add(b.part);
    sets.set(key, set);
  }
  return [...sets.values()]
    .map(({ total, have }) => ({ total, missing: Array.from({ length: total }, (_, i) => i + 1).filter((n) => !have.has(n)) }))
    .filter((set) => set.missing.length > 0);
}

/** Parses an untrusted file. Throws an Error with a readable message. */
export const parseImport = (raw: string): Roadmap[] => parseBundle(raw).roadmaps;

export function parseBundle(raw: string): { roadmaps: Roadmap[]; backup?: Backup } {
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
  return { roadmaps: result.data.roadmaps.map(uniqueItemIds), backup: result.data.backup };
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
