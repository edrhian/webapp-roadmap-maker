# Local Roadmaps

Requires Node.js `^22.12.0 || ^24.0.0 || >=26.0.0`.

    npm ci
    npm start        # builds, then serves http://127.0.0.1:47821
    npm test

## Everyday use (no `npm start` each time)

`npm start` builds and serves in one go and is meant for development. For daily use, build once and run the small
server in `scripts/serve.mjs` (no extra packages, listens on 127.0.0.1 only, same security headers as `vite preview`):

    npm run build    # after each update of the code
    npm run serve    # http://127.0.0.1:47821

New builds are picked up without restarting the server. The address matters: saved roadmaps belong to
`http://127.0.0.1:47821`, so don't change the host or the port (a different address opens an empty library).

**Windows, start it by itself when you sign in** (no administrator rights; a hidden launcher in your Startup folder):

    npm run build
    npm run autostart:install                      # add "-- -DesktopShortcut" for a desktop link to the app
    npm run autostart:uninstall                    # remove it and stop the server

There is one installation per Windows user. If you move the project folder or change the Node.js installation, run
the install again from the new place: it stops the earlier server (found through the port, not the folder) and
replaces the launcher, and only says "running" once the server started by the new launcher answers (it carries a one-time token). If anything fails, the previous launcher and server are put back. If something else holds port 47821 (for
example `npm start`), both scripts leave it alone and tell you; close it and run them again.
The launcher passes its own path to the server, which exits if that file is gone, so uninstalling also cancels a start that was still under way. Your roadmaps live in the
browser, so uninstalling never touches them.

- **Progress** = done / (total − skipped), rounded down. Each node and sub-node counts once.
- **New roadmap:** use "Create new roadmap" on the dashboard.
- **Theme:** the button at the top right cycles System, Light and Dark (the choice is saved in this browser).
- **Tags:** in edit mode ("Change to edit mode"), type comma-separated tags (up to 10, 30 characters each, case-insensitive duplicates removed). The dashboard shows them on each card, lets you filter by one or more (a roadmap must have all selected), and search also matches them.
- **Layout:** the roadmap is a vertical path: nodes run top to bottom in order. A node's sub-nodes sit on its right, filling each row left to right and then down (with 2 columns, `[1, 2, 3]` shows as `1 2` over `3`); a node's note, if any, sits on its left. On narrow screens the note and sub-nodes stack under the node. There is no free positioning.
- **Headers:** while editing, "+ Add header" (on a node's hover bar or in its panel) inserts a title-only item after that node. A header is part of the path (it has the spine, moves with ↑ ↓) but has no status, description, resources, note or sub-nodes, and is not counted in the progress.
- **Notes and sub-node columns:** open a node while editing. "Note" is one short text (up to 500 characters) shown on the node's left; leave it empty to remove it. "Columns" (1 to 4) is how many columns its sub-nodes use. "Sub-node order" lists the sub-nodes with a 6-dot handle: drag it, or focus it and press ↑ / ↓, to reorder them.
- **Reordering:** while editing the roadmap, hover a node or sub-node for ↑ ↓, or use Move up / Move down in its panel. A node moves with its sub-nodes; sub-nodes move only among their own siblings.
- **Quick status:** hover a node and pick Done or Skip; pick it again to reset.
- **Editing:** "Change to edit mode" (at the top of a roadmap) switches everything to editing; there are no separate edit buttons on nodes. In edit mode, hover a node for "+ Add node" / "+ Add header" / "+ Add sub-node" (also in its side panel); status can't be changed in edit mode. The new item opens in the panel with its title ready to be typed over. The side panel reads top to bottom: title (editable in edit mode, with its own Save), edit options (move, delete, add, sub-node columns; edit mode only), a compact status row (view mode only), description, resources, sub-nodes (a list you can open in view mode; a drag-to-reorder list in edit mode), and note. Resources are cards: in edit mode each can be edited in place, removed, or reordered by dragging its 6-dot handle (or with ↑ ↓ on the handle).
- **Backups:** "Export all" on the dashboard. A large library is split into several files (your
  browser may ask to allow multiple downloads). To restore, select all of them in "Import JSON",
  which warns about missing parts (limit per selection: 100 files, 50 MB, 1000 roadmaps; import
  bigger sets in batches). Split and incomplete backups
  need this version or later to import. A single roadmap can be at most 10 MB when exported; larger
  ones are listed and, if you agree, left out of an "incomplete" backup. You can also save a raw
  copy of them to keep the data, but the app cannot import that file.

Read SECURITY.md before putting anything important in the app.

## Data format

Roadmaps are saved as schema version 4. Version 1 to 3 backups and rows already stored in the browser are still read and become version 4 the next time they are saved. The old free layout (positions, sub-node sides and offsets) is dropped, and a version 3 roadmap's floating notes are attached to nodes, one per node: each goes to the node nearest its saved position, or to the first node without a note if it was never placed; extra notes are appended to the nearest node's note (truncated at 500 characters), and notes in a roadmap with no nodes to hold them are dropped. Files exported by this version cannot be imported by an older build of the app, and an older build that opens this browser's data would wrongly list version 4 roadmaps as damaged (it asks before deleting anything; decline). An older build that saves a roadmap also drops notes, headers and columns. Replace has a related catch in any build: replacing a stored roadmap with an older backup of the same roadmap overwrites whatever the backup lacks, such as notes and headers (the dialog only warns about replacement in general). Choose "Keep both (import as copy)" to preserve that content. Use the same build for all tabs.
