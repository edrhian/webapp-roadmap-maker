import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// IndexedDB belongs to an origin (scheme + host + port). Keep these fixed, and
// uncommon, so other local projects don't end up sharing this app's database.
const server = { host: '127.0.0.1', port: 47821, strictPort: true };

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'none'", // the app never talks to the network
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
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
    headers: {
      'Content-Security-Policy': `${CSP}; frame-ancestors 'none'`,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
}));
