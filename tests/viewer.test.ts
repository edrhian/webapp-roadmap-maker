import { describe, expect, it } from 'vitest';
import { makeTemplate } from '../scripts/viewer-template.mjs';
import { newItem, newRoadmap, type Roadmap } from '../src/domain/model';
import { mergeFiles, parseBundle, unwrapHtml } from '../src/domain/transfer';
import { DATA_MARK, TITLE_MARK, embedJson, renderViewerHtml } from '../src/domain/viewerExport';
import { applyMarks, hasUniqueIds, parseMarks, setMark, stringifyMarks } from '../src/viewer/marks';

const TEMPLATE = `<html><head><title>${TITLE_MARK}</title></head><body><script type="application/json" id="roadmap-data">${DATA_MARK}</script></body></html>`;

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

  it('refuses a damaged template, and pages without roadmap data', () => {
    expect(() => renderViewerHtml('<html></html>', roadmap())).toThrow(/damaged/);
    expect(() => renderViewerHtml(`${DATA_MARK}${TITLE_MARK}`, roadmap())).toThrow(/damaged/); // wrong order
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
    expect(parseMarks(good, r).size).toBe(2);
    for (const bad of [null, '', 'nope', '[]', '"x"', 'null', '{"__proto__":"done"}', JSON.stringify({ [node.id]: 'unstarted', gone: 'done', [other.id]: 'DONE' })]) {
      expect(parseMarks(bad, r).size, String(bad)).toBe(0);
    }
  });
  it('sets and clears a mark without changing the original', () => {
    const a = new Map<string, 'done' | 'skipped'>();
    const b = setMark(a, node.id, 'done');
    expect(a.size).toBe(0);
    expect(b.get(node.id)).toBe('done');
    expect(setMark(b, node.id, 'unstarted').size).toBe(0);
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
    expect(html.split(TITLE_MARK)).toHaveLength(2);
    expect(html.split(DATA_MARK)).toHaveLength(2);
    expect(html.indexOf(TITLE_MARK)).toBeLessThan(html.indexOf(DATA_MARK));
  }, 60_000);
});
