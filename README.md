# Local Roadmaps

Requires Node.js `^22.12.0 || ^24.0.0 || >=26.0.0`.

    npm ci
    npm start        # builds, then serves http://127.0.0.1:47821
    npm test

- **Progress** = done / (total − skipped), rounded down. Each node and sub-node counts once.
- **New roadmap:** use "Create new roadmap" on the dashboard.
- **Theme:** the button at the top right cycles System, Light and Dark (the choice is saved in this browser).
- **Reordering:** while editing the roadmap, hover a node or sub-node for ↑ ↓, or use Move up / Move down in its panel. A node moves with its sub-nodes; sub-nodes move only among their own siblings.
- **Quick status:** hover a node and pick Done or Skip; pick it again to reset.
- **Editing:** while "Edit roadmap" is on, hover a node for "+ Add node" / "+ Add sub-node" (also in its side panel); status is locked. The new item opens in the panel to be named. Open an item and choose "Edit" at the top
  of the panel to change, move or delete it, or to manage its resources.
- **Backups:** "Export all" on the dashboard. A large library is split into several files (your
  browser may ask to allow multiple downloads). To restore, select all of them in "Import JSON",
  which warns about missing parts (limit per selection: 100 files, 50 MB, 1000 roadmaps; import
  bigger sets in batches). Split and incomplete backups
  need this version or later to import. A single roadmap can be at most 10 MB when exported; larger
  ones are listed and, if you agree, left out of an "incomplete" backup. You can also save a raw
  copy of them to keep the data, but the app cannot import that file.

Read SECURITY.md before putting anything important in the app.
