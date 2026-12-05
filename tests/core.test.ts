import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { newItem, newRoadmap, safeUrl, LIMITS, type Status } from '../src/domain/model';
import { progress } from '../src/domain/logic';
import { exportJson, parseImport, resetProgress } from '../src/domain/transfer';
import { sampleRoadmap } from '../src/data/sample';
import { db, editRoadmap, importRoadmaps, listRoadmaps, saveRoadmap } from '../src/data/db';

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
