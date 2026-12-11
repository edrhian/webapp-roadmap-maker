import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

import { viewerTemplate } from './scripts/viewer-template.mjs';
import { CSP, HEADERS, HOST, PORT } from './scripts/config.mjs';

const server = { host: HOST, port: PORT, strictPort: true };

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    viewerTemplate(),
    // Added to the built page only: the dev server needs inline scripts.
    command === 'build' && {
      name: 'csp-meta',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' as const },
      ],
    },
  ],
  server,
  preview: {
    ...server,
    headers: HEADERS,
  },
}));
