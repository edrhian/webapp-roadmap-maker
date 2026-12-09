import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { isHeader, newHeader, newItem, newNote, newRoadmap, roadmapSchema, safeUrl, LIMITS, type Status } from '../src/domain/model';
import { CG, CH, CW, GAP, NH, NW, PW, PH, RG, SH, SW_MAX as SW, SW_MIN, arrange, canvasHeight, edges, positioned, resolve, slotOffset, subWidth } from '../src/domain/layout';
import { addNodeAfter, addNote, allTags, removeNote, updateNote, resetLayout, setLayout, setSubLayout, canMove, hasTags, moveItem, addSubNode, parseTags, progress } from '../src/domain/logic';
import { exportJson, exportParts, checkSelection, mergeFiles, missingParts, parseBundle, rawJson, parseImport, resetProgress, restorableBytes } from '../src/domain/transfer';
import { sampleRoadmap } from '../src/data/sample';
import { LibraryChangedError, UNCOMPARABLE, canStore, db, deleteDamaged, planImport, editRoadmap, importRoadmaps, listRoadmaps, saveRoadmap, snapshotMatches } from '../src/data/db';

const withStatuses = (...s: Status[]) => ({ ...newRoadmap('x'), nodes: s.map((status) => ({ ...newItem('n'), status })) });
const exportBytes = (list: ReturnType<typeof sampleRoadmap>[]) => new TextEncoder().encode(exportJson(list)).length;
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
    expect(exportParts(many).parts.map((p) => parseImport(p).length)).toEqual([LIMITS.roadmaps, 1]);
    const heavy = [big(200), big(200), big(200)]; // about 4 MB each
    expect(exportParts(heavy).parts.map((p) => parseImport(p).length)).toEqual([2, 1]);
  });
  it('leaves out of exports, and refuses to newly save, a roadmap too large to restore', async () => {
    const result = exportParts([newRoadmap('ok'), huge()]);
    expect(result.parts.map((p) => parseImport(p)[0].title)).toEqual(['ok']);
    expect(result.omitted.map((r) => r.title)).toEqual(['big']);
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

describe('second review regressions', () => {
  beforeEach(() => db.roadmaps.clear());
  /** A roadmap padded so that its worst-case file size is exactly `target` bytes. */
  function sized(target: number, id: string) {
    const r = { ...newRoadmap('edge'), id };
    r.nodes = Array.from({ length: LIMITS.nodes }, () => ({
      ...newItem('n'),
      children: Array.from({ length: 3 }, () => ({ ...newItem('c'), children: [] })),
    }));
    let left = target - restorableBytes(r);
    for (const item of r.nodes.flatMap((n) => [n, ...n.children])) {
      const add = Math.min(left, LIMITS.text);
      item.description = 'x'.repeat(add);
      left -= add;
    }
    expect(restorableBytes(r)).toBe(target);
    return r;
  }

  it('keeps both of a roadmap at the limit by dropping the suffix, even from a short id', async () => {
    const r = sized(LIMITS.fileBytes, 'a');
    await importRoadmaps([r], 'copy');
    await importRoadmaps([r], 'copy');
    const rows = (await listRoadmaps()).valid;
    expect(rows.map((x) => x.title)).toEqual(['edge', 'edge']);
    for (const row of rows) expect(exportBytes([row])).toBeLessThanOrEqual(LIMITS.fileBytes);
  });
  it('keeps the suffix when the copy fits', async () => {
    const r = sampleRoadmap();
    await importRoadmaps([r], 'copy');
    await importRoadmaps([r], 'copy');
    expect((await listRoadmaps()).valid.map((x) => x.title)).toContain(`${r.title} (copy)`);
  });
  it('does not export a short-id roadmap that a new id would push over the limit', () => {
    const r = sized(LIMITS.fileBytes, 'a');
    r.nodes.at(-1)!.children.at(-1)!.description += 'x';
    expect(exportBytes([r])).toBeLessThanOrEqual(LIMITS.fileBytes);
    expect(exportParts([r]).omitted).toHaveLength(1);
    expect(canStore(r)).toBe(false);
  });
  it('labels split backups and reports missing parts', () => {
    const { parts } = exportParts(Array.from({ length: 2 * LIMITS.roadmaps + 1 }, () => newRoadmap('x')));
    const backups = parts.map((p) => parseBundle(p).backup!);
    expect(missingParts(backups)).toEqual([]);
    expect(missingParts([backups[1]])).toEqual([{ total: 3, count: 2, listed: [1, 3] }]);
    expect(parseBundle(exportParts([newRoadmap('x')]).parts[0]).backup).toBeUndefined();
  });
});

describe('third review regressions', () => {
  beforeEach(() => db.roadmaps.clear());
  const file = (name: string, text: string) => ({ name, text });
  /** Many short ids everywhere, so restoring makes the file noticeably larger. */
  function shortIds() {
    const res = () => ({ id: 'r', label: 'l' });
    return {
      ...newRoadmap('short'), id: 's',
      nodes: [{ ...newItem('n'), id: 'n', resources: [res()], children: [{ ...newItem('c'), id: 'c', resources: [res()], children: [] }] }],
    };
  }

  it('sizes short nested ids as the UUIDs a restore gives them', () => {
    const r = shortIds();
    const restored = parseImport(exportJson([r]))[0];
    expect(restorableBytes(r)).toBe(restorableBytes({ ...restored, id: crypto.randomUUID() }));
    expect(restorableBytes(r)).toBeGreaterThan(exportBytes([restored]));
  });
  it('records omissions in the exported files', () => {
    const huge = { ...newRoadmap('huge'), nodes: Array.from({ length: 200 }, () => ({ ...newItem('n'), description: 'x'.repeat(LIMITS.text),
      children: Array.from({ length: 3 }, () => ({ ...newItem('c'), description: 'x'.repeat(LIMITS.text), children: [] })) })) };
    const { parts, omitted } = exportParts([newRoadmap('ok'), huge]);
    expect(mergeFiles([file('a', parts[0])]).omitted).toBe(1);
    expect(JSON.parse(rawJson(omitted)).roadmaps[0].title).toBe('huge');
    expect(() => parseImport(rawJson([newRoadmap('small')]))).toThrow(/format/);
  });
  it('reads a repeated file once and rejects conflicting copies of a part', () => {
    const { parts } = exportParts(Array.from({ length: LIMITS.roadmaps + 1 }, () => newRoadmap('x')));
    const merged = mergeFiles([file('a', parts[1]), file('b', parts[1])]);
    expect([merged.list.length, merged.duplicates]).toEqual([1, 1]);
    expect(() => mergeFiles([file('a', parts[1]), file('b', `${parts[1]}\n`)])).toThrow(/also part 2/);
  });
  it('plans repeated oversized versions in the order they are written', async () => {
    const legacy = { ...newRoadmap('legacy'), nodes: Array.from({ length: 200 }, () => ({ ...newItem('n'), description: 'x'.repeat(LIMITS.text),
      children: Array.from({ length: 3 }, () => ({ ...newItem('c'), description: 'x'.repeat(LIMITS.text), children: [] })) })) };
    await db.roadmaps.put(legacy);
    const smaller = { ...legacy, nodes: legacy.nodes.slice(2) };
    const larger = { ...legacy, nodes: legacy.nodes.slice(1) };
    const list = [smaller, larger, newRoadmap('other')];
    const seen = await snapshotMatches(list);
    const fits = planImport(list, 'replace', seen);
    expect(fits).toEqual([true, false, true]);
    await importRoadmaps(list.filter((_, i) => fits[i]), 'replace', seen.filter((_, i) => fits[i]));
    expect((await listRoadmaps()).valid.map((r) => r.title)).toContain('other');
  });
  it('keeps only a size and hash per previewed row, and still notices changes', async () => {
    const r = { ...newRoadmap('snap'), description: 'secret-body '.repeat(50) };
    await db.roadmaps.put(r);
    const [seen] = await snapshotMatches([r]);
    expect(seen!.length).toBeLessThan(40);
    expect(seen).not.toContain('secret');
    // Same length and size, one character different: only the hash can tell.
    await db.roadmaps.put({ ...r, description: r.description.replace('s', 'z') });
    expect(await snapshotMatches([r])).not.toEqual([seen]);
  });
  it('does not expand a large declared part total', () => {
    expect(missingParts([{ id: 'a', part: 1, total: 99_999 }])).toEqual([{ total: 99_999, count: 99_998, listed: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }]);
  });
});

describe('fourth review regressions', () => {
  beforeEach(() => db.roadmaps.clear());
  const MB = 1024 * 1024;

  it('bounds a whole selection', () => {
    expect(() => checkSelection(Array(5).fill(10 * MB))).not.toThrow();
    expect(() => checkSelection([...Array(5).fill(10 * MB), 1])).toThrow(/too large/);
    expect(() => checkSelection(Array(101).fill(1))).toThrow(/too large/);
    const files = [0, 1, 2].map((i) => ({ name: `${i}`, text: exportJson(Array.from({ length: 400 }, () => newRoadmap('x'))) }));
    expect(() => mergeFiles(files)).toThrow(/1000/);
  });
  it('marks partial backups so older readers reject them', () => {
    const format = (json: string) => JSON.parse(json).format;
    expect(format(exportParts([newRoadmap('x')]).parts[0])).toBe('local-roadmaps');
    const { parts } = exportParts(Array.from({ length: LIMITS.roadmaps + 1 }, () => newRoadmap('x')));
    expect(parts.map(format)).toEqual(['local-roadmaps-partial', 'local-roadmaps-partial']);
    expect(format(exportJson([newRoadmap('x')], undefined, 1))).toBe('local-roadmaps-partial');
    expect(parts.map((p) => parseImport(p).length)).toEqual([LIMITS.roadmaps, 1]);
    const previous = { ...JSON.parse(parts[0]), format: 'local-roadmaps' };
    expect(parseBundle(JSON.stringify(previous)).backup?.part).toBe(1);
  });
  it('removes a damaged row by its exact key, never a healthy look-alike', async () => {
    await saveRoadmap({ ...newRoadmap('healthy'), id: '7' });
    await db.roadmaps.put({ id: 7 } as never);
    const { damaged } = await listRoadmaps();
    expect(damaged).toEqual([7]);
    await deleteDamaged([...damaged, '7']);
    expect(await db.roadmaps.toCollection().primaryKeys()).toEqual(['7']);
  });
  it('previews and keeps both when a stored match cannot be serialized', async () => {
    const r = sampleRoadmap();
    await db.roadmaps.put({ ...r, extra: 1n } as never);
    const list = [r, newRoadmap('other')];
    const seen = await snapshotMatches(list);
    expect(seen).toEqual([UNCOMPARABLE, null]);
    expect(planImport(list, 'replace', seen)).toEqual([false, true]);
    expect(planImport(list, 'copy', seen)).toEqual([true, true]);
    await expect(importRoadmaps([r], 'replace', [UNCOMPARABLE])).rejects.toThrow(LibraryChangedError);
    await importRoadmaps(list, 'copy', seen);
    expect(await db.roadmaps.count()).toBe(3);
  });
});

describe('adding nodes', () => {
  const road = () => {
    const r = newRoadmap('r');
    r.nodes = ['a', 'b'].map((t) => ({ ...newItem(t), children: ['x', 'y'].map((c) => ({ ...newItem(`${t}${c}`), children: [] })) }));
    return r;
  };
  const titles = (r: ReturnType<typeof road>) => r.nodes.map((n) => `${n.title}[${n.children.map((c) => c.title)}]`);

  it('inserts a node after the target, appends for an empty id and rejects a stale one', () => {
    const r = road();
    expect(addNodeAfter(r, r.nodes[0].id, newItem('n')).nodes.map((n) => n.title)).toEqual(['a', 'n', 'b']);
    expect(addNodeAfter(r, '', newItem('n')).nodes.map((n) => n.title)).toEqual(['a', 'b', 'n']);
    expect(addNodeAfter({ ...r, nodes: [] }, '', newItem('n')).nodes).toHaveLength(1);
    expect(() => addNodeAfter(r, 'deleted-elsewhere', newItem('n'))).toThrow(/no longer/);
  });
  it('appends a sub-node to a node and inserts a sibling after a sub-node', () => {
    const r = road();
    const sub = { ...newItem('s'), children: [] };
    expect(titles(addSubNode(r, r.nodes[0].id, sub))).toEqual(['a[ax,ay,s]', 'b[bx,by]']);
    expect(titles(addSubNode(r, r.nodes[1].children[0].id, sub))).toEqual(['a[ax,ay]', 'b[bx,s,by]']);
    expect(() => addSubNode(r, 'missing', sub)).toThrow(/no longer/);
  });
  it('enforces the limits', () => {
    const r = road();
    r.nodes = Array.from({ length: LIMITS.nodes }, () => newItem('n'));
    expect(() => addNodeAfter(r, '', newItem('x'))).toThrow(/at most/);
    const q = road();
    q.nodes[0].children = Array.from({ length: LIMITS.children }, () => ({ ...newItem('c'), children: [] }));
    expect(() => addSubNode(q, q.nodes[0].id, { ...newItem('s'), children: [] })).toThrow(/at most/);
  });
});

describe('raw v1 rows', () => {
  const v1 = () => { const { tags: _t, ...old } = newRoadmap('old'); return { ...old, schemaVersion: 1 } as never; };
  it('can be sized, compared and replaced like any other row', async () => {
    await db.roadmaps.clear();
    const row = v1();
    await db.roadmaps.put(row);
    expect(restorableBytes(row)).toBeGreaterThan(0);
    const [seen] = await snapshotMatches([row]);
    expect(seen).not.toBe(UNCOMPARABLE);
    expect(seen).toBeTypeOf('string');
    await db.roadmaps.clear();
  });
});

describe('moving items', () => {
  const sub = (t: string) => ({ ...newItem(t), children: [] });
  const road = () => ({ ...newRoadmap('r'), nodes: [
    { ...newItem('a'), children: [sub('a1'), sub('a2')] },
    { ...newItem('b'), children: [sub('b1')] },
    { ...newItem('c'), children: [] },
  ] });
  const id = (r: ReturnType<typeof road>, t: string) => [...r.nodes, ...r.nodes.flatMap((n) => n.children)].find((x) => x.title === t)!.id;

  it('moves a node together with its sub-nodes', () => {
    const r = road();
    const moved = moveItem(r, id(r, 'a'), 1);
    expect(moved.nodes.map((n) => n.title)).toEqual(['b', 'a', 'c']);
    expect(moved.nodes[1].children.map((c) => c.title)).toEqual(['a1', 'a2']);
  });
  it('moves a sub-node only among its own siblings', () => {
    const r = road();
    const moved = moveItem(r, id(r, 'a2'), -1);
    expect(moved.nodes[0].children.map((c) => c.title)).toEqual(['a2', 'a1']);
    expect(moveItem(r, id(r, 'a1'), -1)).toEqual(r); // already first: unchanged, never jumps to another parent
  });
  it('reports which directions are possible', () => {
    const r = road();
    expect(canMove(r, id(r, 'a'))).toEqual({ up: false, down: true });
    expect(canMove(r, id(r, 'b'))).toEqual({ up: true, down: true });
    expect(canMove(r, id(r, 'c'))).toEqual({ up: true, down: false });
    expect(canMove(r, id(r, 'b1'))).toEqual({ up: false, down: false });
    expect(canMove(r, id(r, 'a2'))).toEqual({ up: true, down: false });
    expect(canMove(r, 'gone')).toEqual({ up: false, down: false });
  });
});

describe('tags and schema v2', () => {
  it('migrates a v1 roadmap (no tags) to v2 with an empty tag list', () => {
    const { schemaVersion: _v, tags: _t, ...v2 } = newRoadmap('old');
    const parsed = roadmapSchema.parse({ ...v2, schemaVersion: 1 });
    expect(parsed.schemaVersion).toBe(3);
    expect(parsed.tags).toEqual([]);
    // An old backup file: same bundle, but roadmaps without tags at version 1.
    const file = JSON.parse(exportJson([newRoadmap('old file')]));
    file.roadmaps = file.roadmaps.map(({ tags: _x, ...rest }: Record<string, unknown>) => ({ ...rest, schemaVersion: 1 }));
    const [imported] = parseImport(JSON.stringify(file));
    expect([imported.title, imported.schemaVersion, imported.tags]).toEqual(['old file', 3, []]);
  });
  it('ignores a stray tags key in a v1 payload, as the old reader did', () => {
    const { tags: _t, ...rest } = newRoadmap('odd');
    const parsed = roadmapSchema.parse({ ...rest, schemaVersion: 1, tags: { not: 'a list' } });
    expect(parsed.tags).toEqual([]);
    expect(roadmapSchema.safeParse({ ...rest, schemaVersion: 2, tags: { not: 'a list' } }).success).toBe(false);
  });
  it('rejects unknown versions, too many, too long, duplicate and control-character tags', () => {
    const base = newRoadmap('t');
    expect(roadmapSchema.safeParse({ ...base, schemaVersion: 4 }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...base, tags: Array.from({ length: LIMITS.tags + 1 }, (_, i) => `t${i}`) }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...base, tags: ['x'.repeat(LIMITS.tag + 1)] }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...base, tags: ['Web', 'web'] }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...base, tags: ['a\u0007b'] }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...base, tags: ['a,b'] }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...base, tags: ['a   b\n c'] }).data?.tags).toEqual(['a b c']);
    expect(roadmapSchema.safeParse({ ...base, tags: ['  web  '] }).data?.tags).toEqual(['web']);
  });
  it('reads a row stored before tags existed', async () => {
    await db.roadmaps.clear();
    const { tags: _t, ...old } = newRoadmap('stored v1');
    await db.roadmaps.put({ ...old, schemaVersion: 1 } as never);
    const { valid, damaged } = await listRoadmaps();
    expect([valid.length, damaged.length, valid[0].schemaVersion, valid[0].tags]).toEqual([1, 0, 3, []]);
    await db.roadmaps.clear();
  });
  it('keeps every stored tag exactly through the editor (join, then parse)', () => {
    const stored = roadmapSchema.parse({ ...newRoadmap('rt'), tags: ['  two   words ', 'Ünï', 'a b', 'İstanbul', 'x'.repeat(LIMITS.tag)] }).tags;
    expect(parseTags(stored.join(', '))).toEqual(stored);
  });
  it('cleans typed tags and enforces the limits', () => {
    expect(parseTags(' Web ,  front   end,web,, ')).toEqual(['Web', 'front end']);
    expect(() => parseTags('x'.repeat(LIMITS.tag + 1))).toThrow(/at most/);
    expect(() => parseTags(Array.from({ length: LIMITS.tags + 1 }, (_, i) => `t${i}`).join(','))).toThrow(/at most/);
  });
  it('lists tags once each and filters with AND, ignoring case', () => {
    const a = { ...newRoadmap('a'), tags: ['Web', 'js'] };
    const b = { ...newRoadmap('b'), tags: ['web'] };
    expect(allTags([a, b])).toEqual(['js', 'Web']);
    expect(hasTags(a, ['WEB', 'JS'])).toBe(true);
    expect(hasTags(b, ['web', 'js'])).toBe(false);
    expect(hasTags(b, [])).toBe(true);
  });
  it('leaves an empty tag list out of files, so untagged roadmaps keep their old size', () => {
    const r = newRoadmap('plain');
    expect(exportJson([r])).not.toContain('"tags"');
    expect(rawJson([r])).not.toContain('"tags"');
    expect(parseImport(exportJson([r]))[0].tags).toEqual([]);
    expect(exportJson([{ ...r, tags: ['x'] }])).toContain('"tags"');
  });
  it('exports v3 and round-trips tags', () => {
    const r = { ...newRoadmap('rt'), tags: ['one', 'two'] };
    expect(parseImport(exportJson([r]))[0].tags).toEqual(['one', 'two']);
    expect(JSON.parse(exportJson([r])).roadmaps[0].schemaVersion).toBe(3);
  });
});

describe('free layout', () => {
  const sub = (t: string) => ({ ...newItem(t), children: [] });
  const road = (counts = [2, 1]) => ({ ...newRoadmap('r'), nodes: counts.map((n, i) => ({ ...newItem(`n${i}`), children: Array.from({ length: n }, (_, j) => sub(`n${i}.${j}`)) })) });
  const placed = (r: ReturnType<typeof road>, at: Record<string, [number, number]>) =>
    setLayout(r, { pos: Object.fromEntries(Object.entries(at).map(([k, [x, y]]) => [k, { x, y }])), off: {} });
  const all = (r: ReturnType<typeof road>, xy: [number, number][]) => placed(r, Object.fromEntries(r.nodes.map((n, i) => [n.id, xy[i]])));

  it('uses the free layout only when every node has a position', () => {
    const r = road();
    expect(positioned(r.nodes)).toBe(false);
    expect(positioned(placed(r, { [r.nodes[0].id]: [1, 2] }).nodes)).toBe(false);
    expect(resolve(placed(r, { [r.nodes[0].id]: [1, 2] }).nodes)).toBeNull();
    expect(positioned(all(r, [[2, 2], [40, 2]]).nodes)).toBe(true);
  });

  it('arranges sub-nodes in a preset: side, columns, centring', () => {
    const block2 = 2 * SH + RG; // two rows
    expect(slotOffset('right', 1, 2, 0)).toEqual({ x: PW + GAP, y: (PH - block2) / 2 });
    expect(slotOffset('right', 1, 2, 1).y - slotOffset('right', 1, 2, 0).y).toBe(SH + RG);
    expect(slotOffset('right', 1, 1, 0).y).toBe((PH - SH) / 2); // a single sub-node is centred on the parent
    expect(slotOffset('left', 1, 1, 0).x).toBe(-GAP - SW);
    const blockW = 2 * SW + CG;
    expect(slotOffset('bottom', 2, 4, 3)).toEqual({ x: (PW - blockW) / 2 + SW + CG, y: PH + GAP + SH + RG });
    expect(slotOffset('top', 1, 3, 1).y).toBe(-GAP - SH - (SH + RG));
    // 5 sub-nodes in 3 columns: the second row is partly filled and starts at the first column
    expect(slotOffset('right', 3, 5, 3).x).toBe(slotOffset('right', 3, 5, 0).x);
    // the gap between neighbouring sub-nodes is one grid cell
    expect(slotOffset('right', 2, 4, 1).x - slotOffset('right', 2, 4, 0).x - SW).toBe(1);
    expect(slotOffset('right', 1, 2, 1).y - slotOffset('right', 1, 2, 0).y - SH).toBe(1);
    for (const side of ['right', 'left', 'top', 'bottom'] as const)
      for (const n of [1, 2, 3, 5]) for (let i = 0; i < n; i++) {
        const o = slotOffset(side, 2, n, i);
        expect(Number.isInteger(o.x * 2) && Number.isInteger(o.y * 2)).toBe(true); // whole or half cells
      }
  });

  it('keeps groups inside the canvas sideways and below the top, and lets it grow downwards', () => {
    const r = all(road(), [[0, 0], [0, 0]]);
    const far = setLayout(r, { pos: { [r.nodes[0].id]: { x: 1000, y: 1000 } }, off: {} });
    const res = resolve(far.nodes)!;
    const b = res.parents[far.nodes[0].id], s = res.subs[far.nodes[0].children[0].id];
    expect(Math.max(b.x + b.w, s.x + s.w)).toBeLessThanOrEqual(CW); // never wider than the canvas
    expect(b.y).toBeGreaterThan(CH); // not pulled back up: the canvas grows instead
    expect(canvasHeight(res)).toBeGreaterThan(b.y * 10);
    expect(PH).toBeGreaterThan(SH); // parent cards stay taller than sub-nodes
    expect(canvasHeight(resolve(r.nodes)!)).toBe(CH * 10); // never below the minimum
    // a group whose sub-nodes sit on its left side is pushed in from the left edge
    const one = all(road([1]), [[0, 10]]);
    const l = setSubLayout(one, one.nodes[0].id, { side: 'left', cols: 1 });
    const sw = subWidth(l.nodes[0]);
    expect(resolve(l.nodes)!.parents[l.nodes[0].id].x).toBe(sw + 4);
  });

  it('a dragged sub-node keeps its own offset; the preset moves the rest', () => {
    const r = all(road([2]), [[10, 10]]);
    const [a, b] = r.nodes[0].children;
    const dragged = setLayout(r, { pos: {}, off: { [a.id]: { x: -6, y: 8 } } });
    const res = resolve(dragged.nodes)!;
    expect([res.off[a.id].x, res.off[a.id].y]).toEqual([-6, 8]);
    expect(res.off[b.id]).toEqual(slotOffset('right', 1, 2, 1));
    // moving the parent moves everything: offsets are relative
    const moved = setLayout(dragged, { pos: { [r.nodes[0].id]: { x: 20, y: 20 } }, off: {} });
    const m = resolve(moved.nodes)!;
    expect([m.subs[a.id].x - m.parents[r.nodes[0].id].x, m.subs[a.id].y - m.parents[r.nodes[0].id].y]).toEqual([-6, 8]);
    // choosing a preset re-arranges all of them
    const preset = setSubLayout(dragged, r.nodes[0].id, { side: 'bottom', cols: 2 });
    expect(preset.nodes[0].children.every((c) => c.dx === undefined && c.dy === undefined)).toBe(true);
    expect([preset.nodes[0].side, preset.nodes[0].cols]).toEqual(['bottom', 2]);
    expect(() => setSubLayout(dragged, 'gone', { side: 'left', cols: 1 })).toThrow(/no longer/);
  });

  it('arranges groups compactly, alternating direction, adding rows downwards', () => {
    const r = road([2, 2, 2, 2]);
    const pos = arrange(r.nodes)!;
    expect(Object.keys(pos)).toHaveLength(4);
    const res = resolve(all(r, r.nodes.map((n) => [pos[n.id].x, pos[n.id].y] as [number, number])).nodes)!;
    expect(res).not.toBeNull();
    expect(pos[r.nodes[1].id].x).toBeGreaterThan(pos[r.nodes[0].id].x); // first row runs left to right
    const many = road(Array.from({ length: 40 }, () => 3));
    const big = arrange(many.nodes)!;
    expect(Math.max(...Object.values(big).map((p) => p.y))).toBeGreaterThan(CH); // too many for one screen: it grows
    expect(canvasHeight(resolve(all(many, many.nodes.map((n) => [big[n.id].x, big[n.id].y] as [number, number])).nodes)!)).toBeGreaterThan(CH * 10);
  });

  it('sizes sub-nodes to their titles, shared by one parent, within limits', () => {
    const named = (titles: string[]) => ({ ...newItem('p'), children: titles.map((t) => ({ ...newItem(t), children: [] })) });
    expect(subWidth(named(['a']))).toBe(SW_MIN);
    expect(subWidth(named(['HTML']))).toBe(SW_MIN);
    expect(subWidth(named(['x'.repeat(200)]))).toBe(SW);
    expect(subWidth(named(['How does the internet work?']))).toBeLessThan(SW); // a normal question title is not cut
    expect(subWidth(named(['How does the internet work?'])) * 10).toBeGreaterThan(27 * 8.5);
    const w = subWidth(named(['a', 'A medium length title']));
    expect(w).toBeGreaterThan(SW_MIN);
    expect(w).toBeLessThanOrEqual(SW);
    expect(w % 2).toBe(0);
    expect(subWidth(named(['a', 'A medium length title']))).toBe(w); // same for every sub-node of the parent
    expect(subWidth(named([]))).toBe(SW);
  });

  it('chooses connector sides from the relative positions', () => {
    const r = all(road([0, 0, 0]), [[10, 5], [10, 30], [50, 30]]);
    const res = resolve(r.nodes)!;
    const [stacked, side] = edges(r.nodes, res).filter((e) => e.kind === 'chain');
    // n0 -> n1: n1 is below, so the line leaves n0's bottom edge and enters n1's top edge
    expect(stacked.d.startsWith(`M${(10 + PW / 2) * 10} ${(5 + PH) * 10}L`)).toBe(true);
    expect(stacked.d.endsWith(`L${(10 + PW / 2) * 10} ${30 * 10}`)).toBe(true);
    // n1 -> n2: n2 is to the right at the same height: straight, right edge to left edge
    expect(side.d).toBe(`M${(10 + PW) * 10} ${(30 + PH / 2) * 10}L${50 * 10} ${(30 + PH / 2) * 10}`);
    const up = all(road([0, 0]), [[10, 40], [10, 5]]);
    const [rev] = edges(up.nodes, resolve(up.nodes)!);
    expect(rev.d.startsWith(`M${(10 + PW / 2) * 10} ${40 * 10}L`)).toBe(true); // leaves the top edge when the next node is above
  });

  it('draws a line to each sub-node that can reach its parent without crossing a sibling', () => {
    const r = all(road([5, 0]), [[10, 20], [60, 20]]);
    const one = edges(r.nodes, resolve(r.nodes)!).filter((e) => e.kind === 'sub');
    expect(one).toHaveLength(5); // one column: nothing is in the way
    const two = setSubLayout(r, r.nodes[0].id, { side: 'right', cols: 2 });
    const lines = edges(two.nodes, resolve(two.nodes)!).filter((e) => e.kind === 'sub');
    // 5 sub-nodes in 2 columns: the three in the first column connect, the two behind them do not
    expect(lines.map((e) => e.key).sort()).toEqual(two.nodes[0].children.filter((_, i) => i % 2 === 0).map((c) => `s${c.id}`).sort());
    // a sub-node dragged clear of the others connects again
    const away = setLayout(two, { pos: {}, off: { [two.nodes[0].children[1].id]: { x: 24, y: -14 } } });
    const again = edges(away.nodes, resolve(away.nodes)!).filter((e) => e.kind === 'sub');
    expect(again.map((e) => e.key)).toContain(`s${two.nodes[0].children[1].id}`);
  });

  it('spreads chain lines that share a side', () => {
    const w = all(road([0, 0, 0]), [[10, 20], [50, 25], [10, 30]]);
    const lines = edges(w.nodes, resolve(w.nodes)!).filter((e) => e.kind === 'chain');
    const ends = lines.map((e) => e.d.split('L').at(-1));
    expect(new Set(ends).size).toBe(2);
  });

  it('fits columns to the canvas, ignores prototype keys, rounds placement, and refuses oversized arrangements', () => {
    const r = all(road([6]), [[10, 10]]);
    const wide = setSubLayout(r, r.nodes[0].id, { side: 'right', cols: 4 });
    const res = resolve(wide.nodes)!;
    for (const c of wide.nodes[0].children) expect(res.subs[c.id].x + res.subs[c.id].w).toBeLessThanOrEqual(CW);
    // the wider canvas doesn't change how many columns a preset uses: saved groups keep their shape.
    // Long titles make every sub-node 30 cells wide: 1 column fits in 84 cells, 2 would fit in CW (94).
    const longer = { ...wide, nodes: wide.nodes.map((n) => ({ ...n, children: n.children.map((c) => ({ ...c, title: 'x'.repeat(200) })) })) };
    expect(subWidth(longer.nodes[0])).toBe(30);
    const lr = resolve(longer.nodes)!;
    expect(new Set(longer.nodes[0].children.map((c) => lr.subs[c.id].x)).size).toBe(1);
    const key = ['constructor', '__proto__', 'hasOwnProperty'];
    const hostile = setLayout(r, { pos: Object.fromEntries(key.map((k) => [k, { x: 1, y: 1 }])), off: {} });
    expect(hostile.nodes[0].x).toBe(10);
    expect(resolve(hostile.nodes, { pos: Object.fromEntries(key.map((k) => [k, { x: 1, y: 1 }])), off: {} })!.parents[r.nodes[0].id].x).toBe(10);
    const q = all(road([1, 1]), [[4, 4], [40, 4]]);
    const placed = addNodeAfter(q, q.nodes[0].id, newItem('n'));
    expect(Number.isInteger(placed.nodes[1].y)).toBe(true);
    const wideGroup = all(road([2]), [[10, 10]]);
    wideGroup.nodes[0].children[0].dx = -100; wideGroup.nodes[0].children[0].dy = 10;
    wideGroup.nodes[0].children[1].dx = 100; wideGroup.nodes[0].children[1].dy = 10;
    expect(resolve(wideGroup.nodes)).toBeNull(); // wider than the canvas: ordered view instead
    expect(arrange(wideGroup.nodes)).toBeNull();
    const dup = all(road([1, 1]), [[10, 10], [40, 10]]);
    dup.nodes[1].children[0].id = dup.nodes[0].children[0].id;
    expect(resolve(dup.nodes)).toBeNull(); // a reused id: ordered view
    const mid = all(road([2]), [[10, 10]]);
    mid.nodes[0].side = 'bottom'; mid.nodes[0].cols = 2;
    const edge = setLayout(mid, { pos: { [mid.nodes[0].id]: { x: 400, y: 10 } }, off: {} });
    const rr = resolve(edge.nodes)!;
    for (const c of edge.nodes[0].children) expect(rr.subs[c.id].x + rr.subs[c.id].w).toBeLessThanOrEqual(CW);
    expect(arrange(road(Array.from({ length: 3000 }, () => 0)).nodes)).toBeNull();
  });

  it('places a node added in a free layout below the one it follows', () => {
    const r = all(road([2, 1]), [[4, 4], [40, 4]]);
    const grown = addNodeAfter(r, r.nodes[0].id, newItem('n'));
    expect(grown.nodes[1].x).toBe(4);
    expect(grown.nodes[1].y).toBeGreaterThan(4 + PH);
    expect(positioned(grown.nodes)).toBe(true);
    const auto = road();
    expect(addNodeAfter(auto, auto.nodes[0].id, newItem('n')).nodes[1].x).toBeUndefined();
  });

  it('resets everything, and validates layout fields in files', () => {
    const base = all(road([2]), [[10, 10]]);
    const arr = setSubLayout(base, base.nodes[0].id, { side: 'left', cols: 2 });
    const dragged = setLayout(arr, { pos: {}, off: { [arr.nodes[0].children[0].id]: { x: 3, y: 4 } } });
    const back = parseImport(exportJson([dragged]))[0];
    expect(back.nodes[0]).toMatchObject({ x: 10, y: 10, side: 'left', cols: 2 });
    expect(back.nodes[0].children[0]).toMatchObject({ dx: 3, dy: 4 });
    expect(JSON.stringify(resetLayout(dragged))).not.toMatch(/"(x|y|dx|dy|side|cols)"/);
    const edit = (fn: (b: any) => void) => { const bad = JSON.parse(exportJson([dragged])); fn(bad.roadmaps[0].nodes[0]); return JSON.stringify(bad); };
    for (const [key, value] of [['x', LIMITS.cells + 1], ['x', 1.5], ['x', -1], ['side', 'diagonal'], ['cols', 5], ['cols', 0]] as const)
      expect(() => parseImport(edit((n) => { n[key] = value; }))).toThrow();
    expect(() => parseImport(edit((n) => { n.children[0].dx = LIMITS.offset + 1; }))).toThrow();
  });
});

describe('headers and notes', () => {
  const base = () => {
    const r = newRoadmap('r');
    r.nodes = [newItem('a'), newItem('b')];
    return r;
  };

  it('headers sit on the path, carry no status and are left out of progress', () => {
    const r = base();
    const h = newHeader('Part 2');
    const withH = addNodeAfter(r, r.nodes[0].id, h);
    expect(withH.nodes.map((n) => n.title)).toEqual(['a', 'Part 2', 'b']);
    expect(isHeader(withH.nodes[1])).toBe(true);
    expect(progress(withH).total).toBe(2);
    expect(progress({ ...withH, nodes: withH.nodes.map((n) => (isHeader(n) ? n : { ...n, status: 'done' as const })) }).percent).toBe(100);
    expect(canMove(withH, h.id)).toEqual({ up: true, down: true });
    expect(moveItem(withH, h.id, -1).nodes.map((n) => n.title)).toEqual(['Part 2', 'a', 'b']);
    expect(() => addSubNode(withH, h.id, { ...newItem('s'), children: [] })).toThrow(/header/);
  });

  it('sanitises headers read from files: no status, description, resources or sub-nodes', () => {
    const r = base();
    const dirty = { ...r, nodes: [{ ...newHeader('H'), description: 'x', status: 'done', resources: [{ id: 'r1', label: 'l' }], side: 'left', cols: 3, children: [{ ...newItem('c'), children: [] }] }] };
    const [h] = roadmapSchema.parse(dirty).nodes;
    expect([h.kind, h.description, h.status, h.resources, h.children, h.side, h.cols]).toEqual(['header', '', 'unstarted', [], [], undefined, undefined]);
  });

  it('adds, edits and removes notes within the limit', () => {
    const r = base();
    const n = newNote('first');
    const one = addNote(r, n);
    expect(one.notes).toHaveLength(1);
    expect(updateNote(one, n.id, 'changed').notes[0].text).toBe('changed');
    expect(() => updateNote(one, 'gone', 'x')).toThrow(/no longer/);
    expect(removeNote(one, n.id).notes).toEqual([]);
    const full = { ...r, notes: Array.from({ length: LIMITS.notes }, () => newNote('n')) };
    expect(() => addNote(full, newNote('n'))).toThrow(/at most/);
    expect(roadmapSchema.safeParse({ ...r, notes: [{ id: 'a', text: '   ' }] }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...r, notes: [{ id: 'a', text: 'x'.repeat(LIMITS.note + 1) }] }).success).toBe(false);
  });

  it('reads v2 files as v3 and ignores a notes key in them', () => {
    const r = base();
    const v2 = roadmapSchema.parse({ ...r, schemaVersion: 2, notes: [{ id: 'z', text: 'ignored' }] });
    expect([v2.schemaVersion, v2.notes]).toEqual([3, []]);
    expect(roadmapSchema.parse({ ...r, notes: [{ id: 'z', text: 'kept' }] }).notes).toHaveLength(1);
    expect(JSON.parse(exportJson([r])).roadmaps[0].notes).toBeUndefined(); // empty notes aren't exported
  });

  it('places notes: saved spots are clamped, unsaved ones wait below the cards, and they grow the canvas', () => {
    let r = { ...base(), notes: [newNote('one'), newNote('two'), newNote('three')] };
    r = setLayout(r, { pos: { [r.nodes[0].id]: { x: 10, y: 10 }, [r.nodes[1].id]: { x: 50, y: 10 }, [r.notes[0].id]: { x: 500, y: 20 } }, off: {} });
    const res = resolve(r.nodes, null, r.notes)!;
    expect(res.notes[r.notes[0].id]).toEqual({ x: CW - NW, y: 20, w: NW, h: NH }); // clamped sideways
    const [two, three] = [res.notes[r.notes[1].id], res.notes[r.notes[2].id]];
    expect(two.y).toBeGreaterThan(10 + PH);
    expect(three.x).toBeGreaterThan(two.x);
    expect(canvasHeight(res)).toBeGreaterThanOrEqual((two.y + NH) * 10);
    // dragging one saves the spots of all of them, so the others stay put
    const spots = Object.fromEntries(r.notes.map((n) => [n.id, res.pos[n.id]]));
    const saved = setLayout(r, { pos: { ...spots, [r.notes[2].id]: { x: 3, y: 70 } }, off: {} });
    expect(saved.notes.every((n) => n.x !== undefined && n.y !== undefined)).toBe(true);
    expect(resolve(saved.nodes, null, saved.notes)!.notes[r.notes[1].id]).toMatchObject({ x: two.x, y: two.y });
    // a note can't reuse a node's id, and Reset layout forgets note positions
    expect(resolve(saved.nodes, null, [{ ...saved.notes[0], id: saved.nodes[0].id }])).toBeNull();
    expect(resetLayout(saved).notes.every((n) => n.x === undefined && n.y === undefined)).toBe(true);
  });

  it('a waiting note starts below every card and every saved note', () => {
    let r = { ...base(), notes: [newNote('one'), newNote('two')] };
    r = setLayout(r, { pos: { [r.nodes[0].id]: { x: 10, y: 10 }, [r.nodes[1].id]: { x: 50, y: 10 }, [r.notes[0].id]: { x: 2, y: 90 }, [r.notes[1].id]: { x: 30, y: 120 } }, off: {} });
    const withNew = addNote(r, newNote('three'));
    const res = resolve(withNew.nodes, null, withNew.notes)!;
    const lowestSaved = Math.max(...r.notes.map((n) => res.notes[n.id].y + NH));
    expect(res.notes[withNew.notes[2].id].y).toBeGreaterThanOrEqual(lowestSaved);
  });

  it('unsaved notes skip slots that saved notes occupy', () => {
    let r = { ...base(), notes: [newNote('saved'), newNote('fresh')] };
    r = setLayout(r, { pos: { [r.nodes[0].id]: { x: 10, y: 10 }, [r.nodes[1].id]: { x: 50, y: 10 } }, off: {} });
    const free = resolve(r.nodes, null, [r.notes[1]])!.notes[r.notes[1].id]; // where it would wait alone
    const blocked = setLayout(r, { pos: { [r.notes[0].id]: { x: free.x, y: free.y } }, off: {} });
    const res = resolve(blocked.nodes, null, blocked.notes)!;
    expect(res.notes[r.notes[0].id]).toMatchObject({ x: free.x, y: free.y }); // saved spot unchanged
    const [a, b] = [res.notes[r.notes[0].id], res.notes[r.notes[1].id]];
    expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
  });

  it('ignores a node kind in v1 and v2 files and gives imported notes fresh ids', () => {
    const r = base();
    const old = { ...r, schemaVersion: 2, nodes: [{ ...newItem('legacy'), status: 'done', description: 'keep', kind: 'header' }] };
    const [n] = roadmapSchema.parse(old).nodes;
    expect([n.kind, n.status, n.description]).toEqual([undefined, 'done', 'keep']);
    expect(roadmapSchema.parse({ ...old, schemaVersion: 1, nodes: [{ ...old.nodes[0], kind: 42 }] }).nodes[0].status).toBe('done');
    const dup = { ...r, notes: [{ id: 'same', text: 'a' }, { id: 'same', text: 'b' }] };
    const imported = parseImport(exportJson([dup]))[0];
    expect(new Set(imported.notes.map((x) => x.id)).size).toBe(2);
    expect(imported.notes.map((x) => x.text)).toEqual(['a', 'b']);
  });

  it('uses any free column of the lowest row, and refuses a note the canvas has no room for', () => {
    const r = base();
    const low = setLayout(r, { pos: Object.fromEntries(r.nodes.map((n, i) => [n.id, { x: 2, y: LIMITS.cells - PH - i }])), off: {} });
    const one = addNote(low, newNote('one'));
    expect(resolve(one.nodes, null, one.notes)).not.toBeNull();
    let full = low;
    expect(() => { for (let i = 0; i < 20; i++) full = addNote(full, newNote('n' + i)); }).toThrow(/no room/);
    expect(resolve(full.nodes, null, full.notes)).not.toBeNull(); // the roadmap stayed showable
  });

  it('refuses to stack unsaved notes when no free slot is left, and survives odd legacy arrays', () => {
    const r = base();
    const placed = setLayout(r, { pos: Object.fromEntries(r.nodes.map((n, i) => [n.id, { x: 5 + i * 30, y: LIMITS.cells - PH }])), off: {} });
    const many = Array.from({ length: 40 }, (_, i) => newNote('n' + i));
    expect(resolve(placed.nodes, null, many)).toBeNull();
    const odd: any = [{ ...newItem('a') }];
    odd.map = 5; // an own, non-callable `map`, as structured cloning can leave on a stored array
    odd.constructor = 5; // and an own `constructor`
    expect(roadmapSchema.safeParse({ ...r, schemaVersion: 2, nodes: odd }).success).toBe(true);
    const long = { ...r, notes: [{ id: 'x', text: 'y' }] };
    expect(restorableBytes(long)).toBe(restorableBytes({ ...long, notes: [{ id: crypto.randomUUID(), text: 'y' }] })); // short note ids are costed as UUIDs
  });

  it('headers take part in the free layout like nodes', () => {
    const r = addNodeAfter(base(), '', newHeader('H'));
    const placed = setLayout(r, { pos: Object.fromEntries(r.nodes.map((n, i) => [n.id, { x: 5 + i * 30, y: 10 }])), off: {} });
    const res = resolve(placed.nodes)!;
    expect(res.parents[placed.nodes[2].id]).toMatchObject({ w: PW, h: PH });
    expect(edges(placed.nodes, res).filter((e) => e.kind === 'chain')).toHaveLength(2);
  });
});
