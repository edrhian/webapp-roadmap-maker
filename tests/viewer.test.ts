import { describe, expect, it } from 'vitest';
import { makeTemplate } from '../scripts/viewer-template.mjs';
import { LIMITS, newItem, newRoadmap, type Roadmap } from '../src/domain/model';
import { mergeFiles, parseBundle, unwrapHtml } from '../src/domain/transfer';
import { DATA_MARK, DATE_MARK, MODE_MARK, TITLE_MARK, embedJson, renderViewerHtml } from '../src/domain/viewerExport';
import type { Marks } from '../src/viewer/marks';
import { applyMarks, applyPending, fitMarks, forRoadmap, hasUniqueIds, noPending, parseMarks, pendingMark, pendingReset, stringifyMarks } from '../src/viewer/marks';

const TEMPLATE = `<html data-mode="${MODE_MARK}" data-date="${DATE_MARK}"><head><title>${TITLE_MARK}</title></head><body><script type="application/json" id="roadmap-data">${DATA_MARK}</script></body></html>`;

function roadmap(): Roadmap {
  const n = { ...newItem('Node'), status: 'done' as const, children: [{ ...newItem('Sub'), status: 'skipped' as const, children: [] }] };
  return { ...newRoadmap('Plan', 'About'), tags: ['a'], nodes: [n, { ...newItem('Other'), children: [] }] };
}

describe('web page export', () => {
  it('puts the roadmap in the page, resets progress, and can be imported back', () => {
    const html = renderViewerHtml(TEMPLATE, roadmap());
    const back = parseBundle(unwrapHtml(html)).roadmaps[0];
    expect(back.title).toBe('Plan');
    expect(back.tags).toEqual(['a']);
    expect(back.nodes.map((n) => n.status)).toEqual(['unstarted', 'unstarted']);
    expect(back.nodes[0].children[0].status).toBe('unstarted');
    expect(mergeFiles([{ name: 'p.html', text: html }]).list).toHaveLength(1);
  });

  it('a progress page keeps the author\'s progress and says so in the page', () => {
    const html = renderViewerHtml(TEMPLATE, roadmap(), 'snapshot', '2026-12-11');
    expect(html).toContain('<html data-mode="snapshot" data-date="2026-12-11">');
    const back = parseBundle(unwrapHtml(html)).roadmaps[0];
    expect(back.nodes[0].status).toBe('done');
    expect(back.nodes[0].children[0].status).toBe('skipped');
    const shared = renderViewerHtml(TEMPLATE, roadmap(), 'share', '2026-12-11');
    expect(shared).toContain('data-mode="share"');
    expect(parseBundle(unwrapHtml(shared)).roadmaps[0].nodes[0].status).toBe('unstarted');
  });

  it('refuses an export date that is not a plain date', () => {
    for (const bad of ['', 'today', '2026-12-11"><script>', '2026-1-1']) expect(() => renderViewerHtml(TEMPLATE, roadmap(), 'snapshot', bad), bad).toThrow(/date/);
  });

  it('cannot be broken out of by the roadmap text', () => {
    const evil = '</script><img src=x onerror=alert(1)><!-- \u2028 \u2029 {{DATA}} {{TITLE}} $& $1 $`';
    const r = { ...roadmap(), title: evil, description: evil, nodes: [{ ...newItem(evil), description: evil, children: [] }] };
    const html = renderViewerHtml(TEMPLATE, r);
    // Only the template's own tags exist: one closing script tag, no raw angle bracket from the data.
    expect(html.match(/<\/script/g)).toHaveLength(1);
    expect(html.match(/<img/g)).toBeNull();
    expect(/<script type="application\/json"[^>]*>([\s\S]*)<\/script>/.exec(html)![1]).not.toMatch(new RegExp(String.fromCharCode(91, 8232, 8233, 93))); // in the data block
    expect(html).toContain('&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;'); // the title, escaped
    const back = parseBundle(unwrapHtml(html)).roadmaps[0];
    expect(back.description).toBe(evil);
    expect(back.nodes[0].title).toBe(evil);
    expect(back.title).toBe(evil);
  });

  it('keeps ids as written for the viewer, but renews them when imported into the app', () => {
    const r = roadmap();
    const html = renderViewerHtml(TEMPLATE, r);
    const text = unwrapHtml(html);
    expect(parseBundle(text, { keepIds: true }).roadmaps[0].nodes[0].id).toBe(r.nodes[0].id);
    expect(parseBundle(text).roadmaps[0].nodes[0].id).not.toBe(r.nodes[0].id);
  });

  it('refuses a page over the 10 MB import limit, counting the template and the escaped data', () => {
    const r = { ...roadmap(), description: '<'.repeat(LIMITS.text) };
    const big = TEMPLATE + 'x'.repeat(LIMITS.fileBytes);
    expect(() => renderViewerHtml(big, r)).toThrow(/too large/);
    expect(() => renderViewerHtml(TEMPLATE, r)).not.toThrow();
  });

  it('refuses a damaged template, and pages without roadmap data', () => {
    expect(() => renderViewerHtml('<html></html>', roadmap())).toThrow(/damaged/);
    expect(() => renderViewerHtml(`${DATA_MARK}${TITLE_MARK}${DATE_MARK}${MODE_MARK}`, roadmap())).toThrow(/damaged/); // wrong order
    expect(() => unwrapHtml('<!doctype html><p>hi</p>')).toThrow(/no roadmap data/);
    expect(unwrapHtml('{"a":1}')).toBe('{"a":1}');
  });

  it('escapes what could close the data block', () => {
    expect(embedJson('{"a":"</script><!--"}')).not.toMatch(/[<]/);
    expect(JSON.parse(embedJson('{"a":"</script>\u2028"}')).a).toBe('</script>\u2028');
  });
});

describe('visitor progress', () => {
  const r = roadmap();
  const [node, other] = r.nodes;
  const sub = node.children[0];

  it('starts everything unstarted and applies marks', () => {
    const view = applyMarks(r, new Map([[other.id, 'done' as const]]));
    expect(view.nodes.map((n) => n.status)).toEqual(['unstarted', 'done']);
    expect(view.nodes[0].children[0].status).toBe('unstarted');
  });
  it('reads stored progress defensively', () => {
    const good = stringifyMarks(new Map([[node.id, 'done' as const], [sub.id, 'skipped' as const]]));
    expect(parseMarks(good).size).toBe(2);
    for (const bad of [null, '', 'nope', '[]', '"x"', 'null', JSON.stringify({ [node.id]: 'unstarted', [other.id]: 'DONE' })]) {
      expect(parseMarks(bad).size, String(bad)).toBe(0);
    }
  });
  it('never writes more than the reader accepts, and keeps this page\'s own marks first', () => {
    const many: Marks = new Map(Array.from({ length: 20_500 }, (_, i) => [`other-${i}`, 'done'] as const));
    many.set(node.id, 'done');
    const fit = fitMarks(many, r);
    expect(fit.size).toBe(20_000);
    expect(fit.get(node.id)).toBe('done');
    expect(parseMarks(stringifyMarks(fit)).size).toBe(20_000); // all of it is read back
    const small: Marks = new Map([[node.id, 'done']]);
    expect(fitMarks(small, r)).toBe(small);
  });
  it('treats odd keys as plain data', () => {
    const marks = parseMarks('{"__proto__":"done"}'); // a Map key, never a property of any object
    expect(marks.size).toBe(1);
    expect(JSON.parse(stringifyMarks(marks))).toEqual(JSON.parse('{"__proto__":"done"}'));
    expect(({} as Record<string, unknown>).done).toBeUndefined();
  });
  it('keeps marks of items this page does not have, and clears only its own', () => {
    const stored = parseMarks(JSON.stringify({ [node.id]: 'done', 'from-another-revision': 'skipped' }));
    expect(stored.size).toBe(2); // not filtered when read: a write must not delete them
    expect([...forRoadmap(stored, r).keys()]).toEqual([node.id]); // but this page only shows its own
    expect([...applyPending(stored, pendingReset(), r).keys()]).toEqual(['from-another-revision']);
  });
  it('applies a change to the record as it is now, so another tab\'s marks survive', () => {
    const now = parseMarks(JSON.stringify({ [other.id]: 'done' })); // saved by another tab since this page loaded
    const next = applyPending(now, pendingMark(noPending(), node.id, 'skipped'), r);
    expect([...next.keys()].sort()).toEqual([node.id, other.id].sort());
  });
  it('keeps only the latest pending status per item, and applies a reset before later marks', () => {
    const stored = parseMarks(JSON.stringify({ [node.id]: 'done', [sub.id]: 'skipped', foreign: 'done' }));
    const cleared = pendingMark(pendingMark(noPending(), node.id, 'skipped'), node.id, 'unstarted');
    expect(cleared.marks.size).toBe(1);
    expect([...applyPending(stored, cleared, r).keys()].sort()).toEqual(['foreign', sub.id].sort());
    const afterReset = pendingMark(pendingReset(), other.id, 'done'); // reset, then a mark
    expect(Object.fromEntries(applyPending(stored, afterReset, r))).toEqual({ foreign: 'done', [other.id]: 'done' });
    expect(stored.get(node.id)).toBe('done'); // the stored map itself is not changed
  });
  it('needs unique item ids', () => {
    expect(hasUniqueIds(r)).toBe(true);
    expect(hasUniqueIds({ ...r, nodes: [node, { ...other, id: node.id }] })).toBe(false);
  });
});

describe('viewer page template', () => {
  it('is one self-contained page whose policy allows exactly its own script and style', async () => {
    const html = await makeTemplate();
    const sha = async (s: string) => {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
      return `'sha256-${btoa(String.fromCharCode(...digest))}'`;
    };
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)![1];
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
    const style = /<style>([\s\S]*?)<\/style>/.exec(html)![1];
    expect(csp).toContain(`script-src ${await sha(script)}`);
    expect(csp).toContain(`style-src ${await sha(style)}`);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("connect-src 'none'");
    expect(html).not.toMatch(/<(?:script|link|img|iframe)[^>]+(?:src|href)=/i); // nothing is loaded from elsewhere
    const marks = [MODE_MARK, DATE_MARK, TITLE_MARK, DATA_MARK];
    for (const m of marks) expect(html.split(m), m).toHaveLength(2); // each exactly once
    expect(marks.map((m) => html.indexOf(m))).toEqual([...marks.map((m) => html.indexOf(m))].sort((a, b) => a - b)); // in order
  }, 60_000);
});
