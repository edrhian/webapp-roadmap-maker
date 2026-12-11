import { LIMITS, type Roadmap } from './model';
import { byteLength, exportJson, parseBundle, resetProgress } from './transfer';

// The viewer page (built from src/viewer) has these two markers; the roadmap is put in at export time.
export const TITLE_MARK = '{{TITLE}}';
export const DATA_MARK = '{{DATA}}';

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** JSON for a `<script type="application/json">` block: nothing in it can close the block or open a comment. */
export const embedJson = (json: string) =>
  json.replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);

/**
 * The shared page for one roadmap: the viewer `template` with the title and the roadmap filled in.
 * Progress is reset (visitors keep their own), and the data must be importable back into the app.
 */
export function renderViewerHtml(template: string, roadmap: Roadmap): string {
  const json = exportJson([resetProgress(roadmap)]);
  const parsed = parseBundle(json); // throws when the app could not read this file back
  if (parsed.roadmaps.length !== 1) throw new Error('Export needs exactly one roadmap.');
  // Placeholders are cut out by position, one pass, so text in the title or data is never mistaken for one.
  const t = template.indexOf(TITLE_MARK);
  const d = template.indexOf(DATA_MARK, t + TITLE_MARK.length);
  if (t < 0 || d < 0) throw new Error('The page template is damaged.');
  const html = template.slice(0, t) + escapeHtml(roadmap.title) + template.slice(t + TITLE_MARK.length, d)
    + embedJson(json) + template.slice(d + DATA_MARK.length);
  // The whole page (script, style and escaped data) must stay within the import limit, so the app's Import and the
  // page's own viewer can both open what is handed out.
  if (byteLength(html) > LIMITS.fileBytes) throw new Error('This roadmap is too large to export as a web page (10 MB limit).');
  return html;
}
