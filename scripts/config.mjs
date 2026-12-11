// Shared by vite.config.ts (dev/preview) and scripts/serve.mjs, so both send the same policy.

// IndexedDB belongs to an origin (scheme + host + port). Keep these fixed, and
// uncommon, so other local projects don't end up sharing this app's database.
export const HOST = '127.0.0.1';
export const PORT = 47821;

export const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'none'", // the app never talks to the network
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export const HEADERS = {
  'Content-Security-Policy': `${CSP}; frame-ancestors 'none'`,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
