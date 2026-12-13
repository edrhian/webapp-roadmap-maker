import 'fake-indexeddb/auto';
import rawDoc from '../docs/llm-roadmap-prompt.md?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { isHeader, newHeader, newItem, newRoadmap, roadmapSchema, safeUrl, LIMITS, type Status } from '../src/domain/model';
import { addNodeAfter, allTags, reorderById, canMove, hasTags, moveItem, addSubNode, parseTags, progress, reorderSubNodes, setCols, setNote } from '../src/domain/logic';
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

describe('stored rows', () => {
  it('can be sized and compared', async () => {
    await db.roadmaps.clear();
    const row = newRoadmap('old');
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

describe('tags and schema version', () => {
  it('rejects unknown versions, too many, too long, duplicate and control-character tags', () => {
    const base = newRoadmap('t');
    for (const version of [1, 2, 3, 5]) expect(roadmapSchema.safeParse({ ...base, schemaVersion: version }).success, String(version)).toBe(false); // only the current version
    expect(roadmapSchema.safeParse({ ...base, tags: Array.from({ length: LIMITS.tags + 1 }, (_, i) => `t${i}`) }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...base, tags: ['x'.repeat(LIMITS.tag + 1)] }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...base, tags: ['Web', 'web'] }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...base, tags: ['a\u0007b'] }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...base, tags: ['a,b'] }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...base, tags: ['a   b\n c'] }).data?.tags).toEqual(['a b c']);
    expect(roadmapSchema.safeParse({ ...base, tags: ['  web  '] }).data?.tags).toEqual(['web']);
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
  it('exports v4 and round-trips tags', () => {
    const r = { ...newRoadmap('rt'), tags: ['one', 'two'] };
    expect(parseImport(exportJson([r]))[0].tags).toEqual(['one', 'two']);
    expect(JSON.parse(exportJson([r])).roadmaps[0].schemaVersion).toBe(4);
  });
});

describe('linear layout (schema v4)', () => {
  const base = () => {
    const r = newRoadmap('r');
    r.nodes = [newItem('a'), newItem('b'), newItem('c')];
    return r;
  };

  it('headers sit on the path, carry no status and are left out of progress', () => {
    const r = base();
    const h = newHeader('Part 2');
    const withH = addNodeAfter(r, r.nodes[0].id, h);
    expect(withH.nodes.map((n) => n.title)).toEqual(['a', 'Part 2', 'b', 'c']);
    expect(isHeader(withH.nodes[1])).toBe(true);
    expect(progress(withH).total).toBe(3);
    expect(moveItem(withH, h.id, -1).nodes.map((n) => n.title)).toEqual(['Part 2', 'a', 'b', 'c']);
    expect(() => addSubNode(withH, h.id, { ...newItem('s'), children: [] })).toThrow(/header/);
    expect(() => setNote(withH, h.id, 'x')).toThrow(/header/);
  });

  it('sanitises headers read from files: no status, description, resources, note, columns or sub-nodes', () => {
    const dirty = { ...base(), nodes: [{ ...newHeader('H'), description: 'x', status: 'done', note: 'n', cols: 3, resources: [{ id: 'r1', label: 'l' }], children: [{ ...newItem('c'), children: [] }] }] };
    const [h] = roadmapSchema.parse(dirty).nodes;
    expect([h.kind, h.description, h.status, h.resources, h.children, h.cols, h.note]).toEqual(['header', '', 'unstarted', [], [], undefined, undefined]);
  });

  it('sets, trims, clears and limits a node note', () => {
    const r = base();
    const id = r.nodes[1].id;
    expect(setNote(r, id, '  Practise daily  ').nodes[1].note).toBe('Practise daily');
    expect(setNote(setNote(r, id, 'x'), id, '   ').nodes[1].note).toBeUndefined();
    expect(() => setNote(r, id, 'x'.repeat(LIMITS.note + 1))).toThrow(/at most/);
    expect(() => setNote(r, 'gone', 'x')).toThrow(/no longer/);
    expect(roadmapSchema.safeParse({ ...r, nodes: [{ ...r.nodes[0], note: '   ' }] }).success).toBe(false);
  });

  it('sets the column count of a node within 1..4', () => {
    const r = base();
    expect(setCols(r, r.nodes[0].id, 3).nodes[0].cols).toBe(3);
    for (const bad of [0, 5, 1.5, NaN]) expect(() => setCols(r, r.nodes[0].id, bad)).toThrow(/Columns/);
  });

  it('reorders sub-nodes by id, clamps the target, and rejects a vanished one', () => {
    let r = base();
    for (const t of ['1', '2', '3']) r = addSubNode(r, r.nodes[0].id, { ...newItem(t), children: [] });
    const [a, b, c] = r.nodes[0].children.map((x) => x.id);
    const titles = (x: typeof r) => x.nodes[0].children.map((s) => s.title);
    expect(titles(reorderSubNodes(r, r.nodes[0].id, c, 0))).toEqual(['3', '1', '2']);
    expect(titles(reorderSubNodes(r, r.nodes[0].id, a, 2))).toEqual(['2', '3', '1']);
    expect(titles(reorderSubNodes(r, r.nodes[0].id, b, 99))).toEqual(['1', '3', '2']);
    expect(titles(reorderSubNodes(r, r.nodes[0].id, b, -5))).toEqual(['2', '1', '3']);
    expect(() => reorderSubNodes(r, r.nodes[0].id, 'gone', 0)).toThrow(/no longer/);
    // a move is refused when the order it was made against has changed since
    expect(titles(reorderSubNodes(r, r.nodes[0].id, c, 0, [a, b, c]))).toEqual(['3', '1', '2']);
    expect(() => reorderSubNodes(r, r.nodes[0].id, c, 0, [b, a, c])).toThrow(/changed elsewhere/);
    expect(() => reorderSubNodes(r, r.nodes[0].id, c, 0, [a, b])).toThrow(/changed elsewhere/);
    expect(() => reorderSubNodes(r, 'gone', a, 0)).toThrow(/no longer/);
  });

  it('rejects repeated resource ids on one item', () => {
    const r = base();
    const res = (id: string) => ({ id, label: 'l' });
    expect(roadmapSchema.safeParse({ ...r, nodes: [{ ...r.nodes[0], resources: [res('a'), res('a')] }] }).success).toBe(false);
    expect(roadmapSchema.safeParse({ ...r, nodes: [{ ...r.nodes[0], resources: [res('a'), res('b')] }] }).success).toBe(true);
    // the same applies to a file: it is refused with a clear message
    const file = JSON.parse(exportJson([r]));
    file.roadmaps[0].nodes[0].resources = [res('a'), res('a')];
    expect(() => parseImport(JSON.stringify(file))).toThrow(/Resource ids must be unique/);
  });

  it('reorders any id list (resources too) and refuses a stale view of it', () => {
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(reorderById(list, 'a', 2).map((x) => x.id)).toEqual(['b', 'c', 'a']);
    expect(reorderById(list, 'c', 0, ['a', 'b', 'c']).map((x) => x.id)).toEqual(['c', 'a', 'b']);
    expect(() => reorderById(list, 'c', 0, ['a', 'c', 'b'])).toThrow(/changed elsewhere/);
    expect(() => reorderById(list, 'zzz', 0)).toThrow(/no longer/);
    expect(list.map((x) => x.id)).toEqual(['a', 'b', 'c']); // the input is not mutated
  });

  it('refuses non-object rows', () => {
    for (const bad of [null, 5, 'x', []]) expect(roadmapSchema.safeParse(bad).success).toBe(false);
  });

  it('keeps note text and column counts through export and import', () => {
    const r = base();
    r.nodes[0] = { ...r.nodes[0], note: 'hello', cols: 3 };
    const [back] = parseImport(exportJson([r]));
    expect([back.nodes[0].note, back.nodes[0].cols]).toEqual(['hello', 3]);
  });
});

describe('LLM prompt document', () => {
  const doc = rawDoc.replace(/\r\n/g, '\n'); // a Windows checkout may use CRLF
  const example = /```json\n([\s\S]*?)\n```/.exec(doc)![1];
  it('has an example the app imports', () => {
    const { roadmaps } = parseBundle(example);
    expect(roadmaps[0].nodes.map((n) => n.title)).toEqual(['Phase 1: Design', 'Define the scope', 'Phase 2: Build', 'Set up the project']);
    expect(isHeader(roadmaps[0].nodes[0])).toBe(true);
    expect(roadmaps[0].nodes[1].children).toHaveLength(2);
  });
  it('shows the same format in the prompt', () => {
    const prompt = /````text\n([\s\S]*?)\n````/.exec(doc)![1];
    const shown = /Format:\n(\{[\s\S]*?\n\})\n\nRules:/.exec(prompt)![1];
    expect(parseBundle(shown).roadmaps[0].nodes).toHaveLength(2);
  });
});
