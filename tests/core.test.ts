import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { newItem, newRoadmap, safeUrl, LIMITS, type Status } from '../src/domain/model';
import { progress } from '../src/domain/logic';
import { exportJson, exportParts, parseImport, resetProgress } from '../src/domain/transfer';
import { sampleRoadmap } from '../src/data/sample';
import { LibraryChangedError, db, editRoadmap, importRoadmaps, listRoadmaps, saveRoadmap, snapshotMatches } from '../src/data/db';

const withStatuses = (...s: Status[]) => ({ ...newRoadmap('x'), nodes: s.map((status) => ({ ...newItem('n'), status })) });
const shape = (r: ReturnType<typeof sampleRoadmap>) => JSON.parse(JSON.stringify(r, (k, v) => (k === 'id' ? undefined : v)));

describe('progress', () => {
  it('excludes skipped and rounds down', () => {
    expect(progress(withStatuses('done', 'done', 'unstarted', 'skipped')).percent).toBe(66);
  });
  it('has no percentage when empty or all skipped', () => {
    expect(progress(withStatuses()).percent).toBeNull();
    expect(progress(withStatuses('skipped')).percent).toBeNull();
  });
});

describe('untrusted input', () => {
  it('allows only plain http(s) links', () => {
    for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'https://u:p@example.com', '//example.com'])
      expect(safeUrl(bad)).toBeNull();
    expect(safeUrl('https://example.com')).toBe('https://example.com/');
  });
  it('rejects bad files', () => {
    const r = sampleRoadmap();
    r.nodes[0].resources[0].url = 'javascript:alert(1)';
    expect(() => parseImport(exportJson([r]))).toThrow(/http/);
    expect(() => parseImport('nope')).toThrow(/JSON/);
    expect(() => parseImport(' '.repeat(LIMITS.fileBytes + 1))).toThrow(/10 MB/);
    expect(() => parseImport('{"format":"local-roadmaps","roadmaps":[]}')).toThrow();
  });
  it('drops unknown keys', () => {
    const file = JSON.parse(exportJson([sampleRoadmap()]));
    file.roadmaps[0].evil = '<script>';
    expect(parseImport(JSON.stringify(file))[0]).not.toHaveProperty('evil');
  });
});

describe('round trip and storage', () => {
  beforeEach(() => db.roadmaps.clear());
  it('preserves content and progress, and can reset it', () => {
    const r = sampleRoadmap();
    r.nodes[1].children[0].status = 'done';
    const back = parseImport(exportJson([r]))[0];
    expect(shape(back)).toEqual(shape(r));
    expect(progress(resetProgress(back)).done).toBe(0);
  });
  it('copies or replaces on conflict', async () => {
    const r = sampleRoadmap();
    await importRoadmaps([r], 'copy');
    await importRoadmaps([r], 'copy');
    await importRoadmaps([r], 'replace');
    expect((await listRoadmaps()).valid).toHaveLength(2);
  });
  it('keeps both of two concurrent edits and flags damaged rows', async () => {
    const r = sampleRoadmap();
    await saveRoadmap(r);
    await Promise.all([
      editRoadmap(r.id, (x) => ({ ...x, title: 'new' })),
      editRoadmap(r.id, (x) => ({ ...x, description: 'also' })),
    ]);
    await db.roadmaps.put({ id: 'bad', updatedAt: 'z' } as never);
    const { valid, damaged } = await listRoadmaps();
    expect(valid[0]).toMatchObject({ title: 'new', description: 'also' });
    expect(damaged).toEqual(['bad']);
  });
});

describe('review regressions', () => {
  beforeEach(() => db.roadmaps.clear());
  const big = (nodes: number) => ({
    ...newRoadmap('big'),
    nodes: Array.from({ length: nodes }, () => ({ ...newItem('n'), description: 'x'.repeat(LIMITS.text) })),
  });
  const huge = () => {
    const r = big(LIMITS.nodes);
    r.nodes.forEach((n) => { n.children = Array.from({ length: 3 }, () => ({ ...newItem('c'), description: n.description, children: [] })); });
    return r;
  };

  it('does not lose a percent to floating point', () => {
    const statuses = Array.from({ length: 100 }, (_, i): Status => (i < 29 ? 'done' : 'unstarted'));
    expect(progress(withStatuses(...statuses)).percent).toBe(29);
  });
  it('reports rows without a usable timestamp and keeps newest-first order', async () => {
    const at = (id: string, updatedAt: string) => ({ ...newRoadmap(id), id, updatedAt });
    await saveRoadmap(at('a', '2026-01-01T00:00:00.000Z'));
    await saveRoadmap(at('c', '2026-02-01T00:00:00.000Z'));
    await saveRoadmap(at('b', '2026-01-01T00:00:00.000Z'));
    await db.roadmaps.bulkPut([{ id: 'missing' }, { id: 'null', updatedAt: null }, { id: 'object', updatedAt: {} }] as never);
    const { valid, damaged } = await listRoadmaps();
    expect(valid.map((r) => r.id)).toEqual(['c', 'b', 'a']);
    expect(damaged.sort()).toEqual(['missing', 'null', 'object']);
  });
  it('splits exports by count and size into importable parts', () => {
    const many = Array.from({ length: LIMITS.roadmaps + 1 }, () => newRoadmap('x'));
    expect(exportParts(many).map((p) => parseImport(p).length)).toEqual([LIMITS.roadmaps, 1]);
    const heavy = [big(200), big(200), big(200)]; // about 4 MB each
    expect(exportParts(heavy).map((p) => parseImport(p).length)).toEqual([2, 1]);
  });
  it('refuses to export or newly save a roadmap too large to restore', async () => {
    expect(() => exportParts([newRoadmap('ok'), huge()])).toThrow(/10 MB/);
    await expect(saveRoadmap(huge())).rejects.toThrow(/10 MB/);
    const legacy = huge();
    await db.roadmaps.put(legacy);
    await editRoadmap(legacy.id, (r) => ({ ...r, nodes: r.nodes.slice(1) })); // still too big, but smaller
    expect((await db.roadmaps.get(legacy.id))!.nodes).toHaveLength(LIMITS.nodes - 1);
  });
  it('will not replace rows that changed after the preview', async () => {
    const r = sampleRoadmap();
    const before = await snapshotMatches([r]);
    await saveRoadmap({ ...r, title: 'added elsewhere' });
    await expect(importRoadmaps([r], 'replace', before)).rejects.toThrow(LibraryChangedError);
    const seen = await snapshotMatches([r]);
    await editRoadmap(r.id, (x) => ({ ...x, title: 'edited elsewhere' }));
    await expect(importRoadmaps([r], 'replace', seen)).rejects.toThrow(LibraryChangedError);
    expect((await db.roadmaps.get(r.id))!.title).toBe('edited elsewhere');
    await importRoadmaps([r], 'replace', await snapshotMatches([r]));
    expect((await db.roadmaps.get(r.id))!.title).toBe(r.title);
  });
});
