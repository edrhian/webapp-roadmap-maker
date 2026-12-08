import type { ReactNode } from 'react';
import { CW, GRID, canvasHeight, edges, type Box, type Resolved } from '../domain/layout';
import type { Item, Note, RoadmapNode } from '../domain/model';

const place = (b: Box) => ({ left: b.x * GRID, top: b.y * GRID, width: b.w * GRID, height: b.h * GRID });

/**
 * The free layout: a canvas of fixed width whose height grows with the content. Every card has a fixed size and a grid position, and every link is
 * an SVG line computed from those boxes (see domain/layout.ts); nothing here is measured from the DOM.
 */
export function FreeCanvas({ nodes, notes, layout, editing, card, noteCard }: {
  nodes: RoadmapNode[];
  notes: Note[];
  layout: Resolved;
  editing: boolean;
  card: (item: Item, kind: 'parent' | 'sub') => ReactNode;
  noteCard: (note: Note) => ReactNode;
}) {
  const height = canvasHeight(layout);
  return (
    <div className={`canvas-fixed${editing ? ' editing' : ''}`} style={{ width: CW * GRID, height }}>
      <svg className="links" width={CW * GRID} height={height} aria-hidden>
        {edges(nodes, layout).map((e) => <path key={e.key} className={e.kind} d={e.d} />)}
      </svg>
      {nodes.map((n) => (
        <div key={n.id} data-node-id={n.id} style={{ display: 'contents' }}>
          <div className="cell" style={place(layout.parents[n.id])}>{card(n, 'parent')}</div>
          {n.children.map((c) => <div key={c.id} className="cell" style={place(layout.subs[c.id])}>{card(c, 'sub')}</div>)}
        </div>
      ))}
      {notes.map((n) => <div key={n.id} className="cell" style={place(layout.notes[n.id])}>{noteCard(n)}</div>)}
    </div>
  );
}
