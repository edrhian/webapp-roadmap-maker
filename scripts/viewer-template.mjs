// Builds the self-contained viewer page (src/viewer) once, as a string: all of its script and style inline,
// locked down by a Content-Security-Policy that allows only that exact script and style (by hash).
// The app imports it as `virtual:viewer-template` and fills in the title and the roadmap when exporting.
import { createHash } from 'node:crypto';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const ID = 'virtual:viewer-template';
const sha256 = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const MARKS = ['{{MODE}}', '{{DATE}}', '{{TITLE}}', '{{DATA}}']; // in this order in the page

export async function makeTemplate(root = process.cwd()) {
  const result = await build({
    root, configFile: false, logLevel: 'silent', plugins: [react()],
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false, minify: true, cssCodeSplit: false, target: 'es2022',
      lib: { entry: 'src/viewer/main.tsx', formats: ['iife'], name: 'RoadmapViewer', fileName: () => 'viewer.js', cssFileName: 'viewer' },
    },
  });
  const files = [result].flat().flatMap((r) => r.output);
  const jsFiles = files.filter((f) => f.type === 'chunk');
  const cssFiles = files.filter((f) => f.type === 'asset' && f.fileName.endsWith('.css'));
  if (jsFiles.length !== 1 || cssFiles.length !== 1 || files.length !== 2) throw new Error('The viewer must build to one script and one style sheet.');
  // The only way out of an inline <script> / <style> is its closing tag; <!-- can also confuse the parser.
  const js = jsFiles[0].code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  const css = String(cssFiles[0].source);
  if (/<\/style/i.test(css)) throw new Error('The style sheet contains a closing style tag.');

  const csp = ["default-src 'none'", `script-src ${sha256(js)}`, `style-src ${sha256(css)}`, "img-src data:",
    "connect-src 'none'", "base-uri 'none'", "form-action 'none'"].join('; ');
  // Written the way a browser serializes a page (no blank text between html, head and body), so that
  // "Download HTML" in the viewer hands out exactly the file that was exported.
  const html = `<!doctype html>
<html lang="en" data-mode="{{MODE}}" data-date="{{DATE}}"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>{{TITLE}}</title>
<style>${css}</style>
</head><body>
<div id="root"></div>
<noscript>This page needs JavaScript to show the roadmap.</noscript>
<script type="application/json" id="roadmap-data">{{DATA}}</script>
<script>${js}</script></body></html>`;
  for (const m of MARKS) if (html.split(m).length !== 2) throw new Error(`The viewer page must contain ${m} exactly once.`);
  if (MARKS.some((m, i) => i > 0 && html.indexOf(m) < html.indexOf(MARKS[i - 1]))) throw new Error('The viewer page markers are out of order.');
  return html;
}

export function viewerTemplate() {
  let cached;
  return {
    name: 'viewer-template',
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    async load(id) {
      if (id !== `\0${ID}`) return null;
      cached ??= makeTemplate();
      return `export default ${JSON.stringify(await cached)};`;
    },
  };
}
