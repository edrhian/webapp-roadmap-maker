# Security notes: browser storage

## Threats and safeguards

| Risk | Safeguard in the app |
|---|---|
| A malicious import runs script, which could read or erase every roadmap | Strict schema validation, unknown keys dropped, no raw HTML in Markdown, production Content-Security-Policy |
| Dangerous links (`javascript:`, `data:`, `file:`, embedded credentials) | Only http/https, checked on input, import, storage read and render |
| Deceptive link labels (phishing) | Destination host shown next to each link; `noopener noreferrer` |
| Tracking or data leaks to the network | Images disabled in notes, no third-party assets, `connect-src 'none'` |
| Oversized files freezing the app or filling storage | 10 MB file limit and caps on counts and text length |
| Other devices on your network reaching the app | Server binds to 127.0.0.1 only |
| Another local project sharing the database | Fixed, uncommon port (47821) with `strictPort` |
| Tampered or corrupt stored data | Re-validated on every read; bad entries hidden and removable |
| Two tabs overwriting each other | Edits run as IndexedDB transactions |
| Browser eviction or "clear site data" | Optional persistent storage request, "Export all" backup |
| Clickjacking | `frame-ancestors 'none'` and `X-Frame-Options` headers |

Besides the roadmap database, the app stores one setting in localStorage: the theme
(`theme` = `light` or `dark`; absent means follow the system). It holds no roadmap data.

## What is NOT protected

- **No encryption at rest.** Anyone with access to your OS account or browser profile can read the data.
  Use full-disk encryption and a locked user account. Don't store secrets in notes.
  App-level encryption would need a passphrase at each start, and losing it would lose the data.
- **Browser extensions** with access to the page can read and change it.
- **Same origin means same data.** If this app is stopped and something else is served on
  http://127.0.0.1:47821, that code can read the database.
- **Persistent storage is not a backup.** It does not survive manual clearing or a lost profile.
- **Exported files are plain text.**

## Habits

- Use `npm start`, or `npm run build` then `npm run serve` (the same headers, DNS-rebinding Host check), for daily use. `npm run dev` has no Content-Security-Policy and is for development only.
- Run `npm audit` after updating dependencies, and commit `package-lock.json`.
- Always open the same address: `localhost` and `127.0.0.1` have separate databases.
