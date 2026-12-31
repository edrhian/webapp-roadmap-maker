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

## Exported web pages (`.roadmap.html`)

- One self-contained file: the viewer's script and style are inline and the page's Content-Security-Policy allows only that exact script and style (by hash), no network (`connect-src 'none'`), no images except `data:`, no forms, no `<base>`.
- The roadmap travels in a `<script type="application/json">` block, which is never executed. `<` and the line separators are escaped, so no text of the roadmap can end the block or start a comment. Title text is HTML-escaped. Tests cover a hostile title, description and node.
- The embedded roadmap is validated with the same schema as an import when the page opens. Links are http(s) only and always show their host next to the label; Markdown cannot add HTML or images.
- A visitor's progress is stored in their browser's `localStorage` under `local-roadmaps-progress:<roadmap id>`: item id to `done` or `skipped`. It is validated on read (unknown ids and other values are ignored). Pages on one web site share one `localStorage`, so the roadmap id keeps their progress apart. If storage is blocked, the page works and says that progress won't be kept.
- Your own progress is never put in the shared page (Export… → "Web page to share"). The progress page (Export… → "Progress page", `.progress.html`) deliberately contains it, as of the export date: export it only for a roadmap whose statuses you are happy to publish. It has no controls that change anything and writes nothing to the visitor's browser (it only reads the theme preference; the theme button there lasts for the visit).
- Importing such a page into the app regenerates all item ids, like any import.
