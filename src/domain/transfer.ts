import { z } from 'zod';
import { LIMITS, newId, roadmapSchema, type Roadmap } from './model';

const bundleSchema = z.object({
  format: z.literal('local-roadmaps'),
  roadmaps: z.array(roadmapSchema).min(1).max(LIMITS.roadmaps),
});

export const exportJson = (roadmaps: Roadmap[]) =>
  JSON.stringify({ format: 'local-roadmaps', roadmaps }, null, 2);

/** Parses an untrusted file. Throws an Error with a readable message. */
export function parseImport(raw: string): Roadmap[] {
  if (new TextEncoder().encode(raw).length > LIMITS.fileBytes) throw new Error('File is larger than 10 MB.');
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
  return result.data.roadmaps.map(uniqueItemIds);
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
