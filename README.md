# Local Roadmaps

Requires Node.js `^22.12.0 || ^24.0.0 || >=26.0.0`.

    npm ci
    npm start        # builds, then serves http://127.0.0.1:47821
    npm test

- **Progress** = done / (total − skipped), rounded down. Each node and sub-node counts once.
- **New roadmap:** use "Create new roadmap" on the dashboard.
- **Theme:** the button at the top right cycles System, Light and Dark (the choice is saved in this browser).
- **Tags:** in "Edit roadmap", type comma-separated tags (up to 10, 30 characters each, case-insensitive duplicates removed). The dashboard shows them on each card, lets you filter by one or more (a roadmap must have all selected), and search also matches them.
- **Headers and notes:** while editing, "+ Add header" (on a node's hover bar or in its panel) inserts a title-only item after that node. A header is part of the path (it has the connector lines, moves with ↑ ↓ and takes part in the free layout) but has no status, description, resources or sub-nodes, and is not counted in the progress. "+ Add note" in the toolbar adds free text (up to 500 characters, 50 per roadmap) outside the path: it has no connectors, appears in the free layout as a card you can drag anywhere, and in the stacked layout as a list under the path. Both are edited and deleted in the side panel. Notes without a saved position wait in rows below the other cards; dragging one saves the spots of all of them.
- **Free layout:** while editing (screens at least 1000px wide), drag nodes and sub-nodes on a canvas that is 940px wide, centred in the page, on a 10px grid. It never grows sideways: dragging is clamped so a node and its sub-nodes stay inside the left, right and top edges. Downwards it has no limit; the canvas grows to fit the lowest card (up to 20000px). Sub-nodes move with their parent, and one can be dragged away on its own. Choose a node to set its sub-nodes' side (right, left, top, bottom) and number of columns (1–4); this re-arranges all of its sub-nodes. Sub-nodes of one parent share a width that fits the longest title (min 80px, max 300px; longer titles are cut). Connectors attach to the sides that face each other; a sub-node whose line would pass through another sub-node of the same parent gets no line. The first drag arranges all nodes compactly; "Reset layout" returns to the automatic layout, which is also used on narrower screens. Cards in the free layout have a fixed height (parents 50px, sub-nodes 40px, 10px between sub-nodes), so titles beyond the maximum width are cut with an ellipsis (the full title is in the tooltip and the side panel). Positions are saved as optional `x`/`y`, `side`/`cols` on nodes and `dx`/`dy` on sub-nodes.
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

## Data format

Roadmaps are saved as schema version 3 (version 2 plus an optional `notes` list and `kind: "header"` on nodes;
version 2 added `tags`). Version 1 and 2 backups and rows already stored in the browser are still read, and become
version 3 the next time they are saved. Files exported by this version cannot be imported by an older build of the
app, and an older build that opens this browser's data would wrongly list version 3 roadmaps as damaged (it asks
before deleting anything; decline). An older build that saves a roadmap also drops its layout positions. Replace has a related catch in any build: replacing a stored version 3 roadmap with a version 1 or 2 backup of the same roadmap overwrites its notes and headers, because the backup has none (the dialog only warns about replacement in general). An older build's Replace can also overwrite a version 3 roadmap it cannot read. Choose "Keep both (import as copy)" to preserve that content. Use the
same build for all tabs.
