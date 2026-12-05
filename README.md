# Local Roadmaps

Requires Node.js `^22.12.0 || ^24.0.0 || >=26.0.0`.

    npm ci
    npm start        # builds, then serves http://127.0.0.1:47821
    npm test

- **Progress** = done / (total − skipped), rounded down. Each node and sub-node counts once.
- **Editing:** "Edit roadmap" adds nodes and sub-nodes. Open an item and choose "Edit" to change,
  move or delete it, or to manage its resources.
- **Backups:** "Export all" on the dashboard. A large library is split into several files (your
  browser may ask to allow multiple downloads). Import each file to restore.
  A single roadmap can be at most 10 MB when exported.

Read SECURITY.md before putting anything important in the app.
