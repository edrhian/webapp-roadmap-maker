import { LIMITS, type Roadmap } from './model';
import { byteLength, exportJson, parseBundle, resetProgress } from './transfer';

// The viewer page (built from src/viewer) has these markers, in this order; they are filled in at export time.
export const MODE_MARK = '{{MODE}}';
export const DATE_MARK = '{{DATE}}';
export const TITLE_MARK = '{{TITLE}}';
export const DATA_MARK = '{{DATA}}';

/** share: visitors keep their own progress. snapshot: shows the author's progress as of the export date, read-only. */
export type PageMode = 'share' | 'snapshot';

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** JSON for a `<script type="application/json">` block: nothing in it can close the block or open a comment. */
export const embedJson = (json: string) =>
  json.replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);

/**
 * The page for one roadmap: the viewer `template` with the mode, date, title and roadmap filled in. In "share" mode the
 * author's progress is reset (visitors keep their own); in "snapshot" mode it is kept. The data must be importable back.
 */
export function renderViewerHtml(template: string, roadmap: Roadmap, mode: PageMode = 'share', date = new Date().toISOString().slice(0, 10)): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('The export date is not valid.');
  const json = exportJson([mode === 'snapshot' ? roadmap : resetProgress(roadmap)]);
  const parsed = parseBundle(json); // throws when the app could not read this file back
  if (parsed.roadmaps.length !== 1) throw new Error('Export needs exactly one roadmap.');
  // Markers are cut out by position, one pass in order, so text in the title or data is never mistaken for one.
  const values: [string, string][] = [[MODE_MARK, mode], [DATE_MARK, date], [TITLE_MARK, escapeHtml(roadmap.title)], [DATA_MARK, embedJson(json)]];
  let html = '';
  let from = 0;
  for (const [mark, value] of values) {
    const at = template.indexOf(mark, from);
    if (at < 0) throw new Error('The page template is damaged.');
    html += template.slice(from, at) + value;
    from = at + mark.length;
  }
  html += template.slice(from);
  // The whole page (script, style and escaped data) must stay within the import limit, so the app's Import and the
  // page's own viewer can both open what is handed out.
  if (byteLength(html) > LIMITS.fileBytes) throw new Error('This roadmap is too large to export as a web page (10 MB limit).');
  return html;
}
