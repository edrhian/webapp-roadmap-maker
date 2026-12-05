import Dexie, { type Table } from 'dexie';
import { LIMITS, newId, roadmapSchema, type Roadmap } from '../domain/model';

class Library extends Dexie {
  roadmaps!: Table<Roadmap, string>;
  constructor() {
    super('local-roadmaps');
    this.version(1).stores({ roadmaps: 'id, updatedAt' });
  }
}
export const db = new Library();

/** Stored data is re-validated on the way out: other code on this origin or devtools could have changed it. */
export async function listRoadmaps() {
  const rows = await db.roadmaps.orderBy('updatedAt').reverse().toArray();
  const valid: Roadmap[] = [];
  const damaged: string[] = [];
  for (const row of rows) {
    const r = roadmapSchema.safeParse(row);
    if (r.success) valid.push(r.data);
    else damaged.push(String(row.id));
  }
  return { valid, damaged };
}

export async function saveRoadmap(r: Roadmap) {
  await db.roadmaps.put(roadmapSchema.parse(r));
}

/** Read-modify-write in one transaction, so two open tabs don't overwrite each other's changes. */
export async function editRoadmap(id: string, change: (r: Roadmap) => Roadmap) {
  await db.transaction('rw', db.roadmaps, async () => {
    const current = await db.roadmaps.get(id);
    if (!current) throw new Error('This roadmap no longer exists.');
    await saveRoadmap({ ...change(roadmapSchema.parse(current)), updatedAt: new Date().toISOString() });
  });
}

export const deleteRoadmap = (id: string) => db.roadmaps.delete(id);
export const wipeAll = () => db.roadmaps.clear();

export async function importRoadmaps(list: Roadmap[], onConflict: 'copy' | 'replace') {
  await db.transaction('rw', db.roadmaps, async () => {
    for (const r of list) {
      const exists = await db.roadmaps.get(r.id);
      await saveRoadmap(exists && onConflict === 'copy' ? { ...r, id: newId(), title: `${r.title.slice(0, LIMITS.title - 7)} (copy)` } : r);
    }
  });
}
