import Dexie, { type IndexableType, type Table } from 'dexie';
import { LIMITS, newId, roadmapSchema, type Roadmap } from '../domain/model';
import { restorableBytes } from '../domain/transfer';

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
  // Not via the updatedAt index: it omits rows whose timestamp is missing or not a valid key.
  const rows = await db.roadmaps.toArray();
  const valid: Roadmap[] = [];
  const damaged: IndexableType[] = []; // exact primary keys: converting them could hit another row
  for (const row of rows) {
    const r = roadmapSchema.safeParse(row);
    if (r.success) valid.push(r.data);
    else damaged.push(row.id);
  }
  // Newest first, ties by id descending (the order the index gave).
  const desc = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);
  valid.sort((a, b) => desc(a.updatedAt, b.updatedAt) || desc(a.id, b.id));
  return { valid, damaged };
}

/** An already oversized roadmap (`old`) may still be changed if the result is smaller. */
export function canStore(next: Roadmap, oldBytes?: number) {
  const size = restorableBytes(next);
  return size <= LIMITS.fileBytes || (oldBytes !== undefined && size < oldBytes);
}

/**
 * Which entries of an import can be written, taking them in order: under Replace, an entry
 * is compared with whatever an earlier entry with the same id will have stored by then.
 */
export function planImport(list: Roadmap[], onConflict: 'copy' | 'replace', previewed: (string | null)[]) {
  const written = new Map<string, number>(); // id -> size of what an earlier entry will have stored
  return list.map((r, i) => {
    const row = previewed[i];
    if (onConflict === 'replace' && row === UNCOMPARABLE) return false;
    const old = onConflict === 'replace' ? (written.get(r.id) ?? (row ? Number(row.split('|')[0]) : undefined)) : undefined;
    const fits = canStore(r, old);
    if (fits) written.set(r.id, restorableBytes(r));
    return fits;
  });
}

export async function saveRoadmap(r: Roadmap) {
  const next = roadmapSchema.parse(r);
  if (!canStore(next)) {
    const old = await db.roadmaps.get(next.id);
    if (!old || !canStore(next, restorableBytes(old))) throw new Error('This roadmap would be too large to restore from a backup (10 MB limit).');
  }
  await db.roadmaps.put(next);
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

/** Deletes only rows that are still damaged at the moment of deletion. */
export async function deleteDamaged(keys: IndexableType[]) {
  await db.transaction('rw', db.roadmaps, async () => {
    const table = db.roadmaps as unknown as Table<unknown, IndexableType>;
    for (const key of keys) {
      const row = await table.get(key);
      if (row !== undefined && !roadmapSchema.safeParse(row).success) await table.delete(key);
    }
  });
}

export class LibraryChangedError extends Error {
  constructor() {
    super('Your library changed since the import preview. Nothing was imported. Please review and confirm again.');
  }
}

/** A stored row that exists but cannot be serialized, so Replace cannot compare it. */
export const UNCOMPARABLE = 'uncomparable';

/** 53-bit non-cryptographic hash (cyrb53): only detects that a row changed, so previews don't hold whole rows in memory. */
function hash(text: string) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${text.length}:${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

function fingerprint(row: unknown) {
  try {
    // size (for planning a Replace) and a hash (to detect changes); never the row itself
    return `${restorableBytes(row as Roadmap)}|${hash(JSON.stringify(row))}`;
  } catch {
    return UNCOMPARABLE; // e.g. a BigInt or a cycle written by something other than this app
  }
}

/** The stored rows an import would collide with, for comparing preview and commit. */
export async function snapshotMatches(list: Roadmap[]) {
  const rows = await db.roadmaps.bulkGet(list.map((r) => r.id));
  return rows.map((row) => (row ? fingerprint(row) : null));
}

/** The title suffix is dropped when it would be what pushes the copy over the size limit. */
function asCopy(r: Roadmap): Roadmap {
  const copy = { ...r, id: newId() };
  const labelled = { ...copy, title: `${r.title.slice(0, LIMITS.title - 7)} (copy)` };
  return canStore(labelled) ? labelled : copy;
}

/** `previewed` is the snapshot the user saw; Replace only overwrites rows still in that state. */
export async function importRoadmaps(list: Roadmap[], onConflict: 'copy' | 'replace', previewed?: (string | null)[]) {
  await db.transaction('rw', db.roadmaps, async () => {
    if (onConflict === 'replace' && previewed) {
      const current = await snapshotMatches(list);
      if (current.some((row, i) => row === UNCOMPARABLE || row !== previewed[i])) throw new LibraryChangedError();
    }
    for (const r of list) {
      const exists = await db.roadmaps.get(r.id);
      await saveRoadmap(exists && onConflict === 'copy' ? asCopy(r) : r);
    }
  });
}
