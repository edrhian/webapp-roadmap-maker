import { useEffect, useRef, useState } from 'react';
import { deleteRoadmap, editRoadmap } from '../data/db';
import { addNodeAfter, addNote, addSubNode, canMove, findItem, moveItem, parseTags, resetLayout, setLayout, updateItem } from '../domain/logic';
import { CW, GRID, NH, NW, SH, arrange, own, clampGroup, offsetsOf, positioned, resolve, subWidth, type Layout } from '../domain/layout';
import { LIMITS, newHeader, newItem, newNote, type Item, type Note, type Roadmap, type Status } from '../domain/model';
import { Progress, download, report, slug } from './common';
import { ItemPanel } from './ItemPanel';
import { NotePanel } from './NotePanel';
import { Tags } from './common';
import { FreeCanvas } from './FreeCanvas';
import { NodeCard, type AddKind } from './NodeCard';

/** The free layout needs the full canvas width (page column 848px + margins); smaller screens get the automatic layout. */
function useWide() {
  const query = '(min-width: 1000px)';
  const [wide, setWide] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

class StaleDrag extends Error {}

export function RoadmapView({ roadmap }: { roadmap: Roadmap }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [justAdded, setJustAdded] = useState<string | null>(null); // opens its panel ready for naming
  /** Resolves to whether the change was saved; failures are reported here. */
  const edit = (fn: (r: Roadmap) => Roadmap) =>
    editRoadmap(roadmap.id, fn).then(() => true, (e) => { report(e); return false; });
  const item = selected ? findItem(roadmap, selected) : undefined;
  // Closing or reopening the form drops abandoned tag input, so it can't be saved later by accident.
  useEffect(() => { tagsSaved.current = tagEdits.current; }, [editing]);

  const adding = useRef(false);
  // Tag edits are versioned: every keystroke raises `tagEdits`; a save records the version it saw in
  // `tagsSaved`. The tags are written only while tagEdits > tagsSaved, so edits typed during a save stay pending.
  const tagEdits = useRef(0);
  const tagsSaved = useRef(0);
  /** Adds next to `targetId`, then opens the new item in the side panel to be named. One add at a time. */
  async function add(kind: AddKind, targetId: string): Promise<boolean> {
    if (adding.current) return false;
    adding.current = true;
    try {
      const fresh = kind === 'header' ? newHeader('New header') : newItem(kind === 'node' ? 'New node' : 'New sub-node');
      const saved = await edit((r) => (kind === 'sub' ? addSubNode(r, targetId, { ...fresh, children: [] }) : addNodeAfter(r, targetId, fresh)));
      if (saved) { setJustAdded(fresh.id); setSelected(fresh.id); }
      return saved;
    } finally {
      adding.current = false;
    }
  }

  /** Adds an empty note and opens it for typing. */
  async function addNewNote() {
    if (adding.current) return;
    adding.current = true;
    try {
      const fresh = newNote('New note');
      if (await edit((r) => addNote(r, fresh))) { setJustAdded(fresh.id); setSelected(fresh.id); }
    } finally {
      adding.current = false;
    }
  }

  // ---- Layout: automatic by default; once a card is dragged, every node gets a grid position ----
  const wide = useWide();
  const [draft, setDraft] = useState<Layout | null>(null); // while dragging, until the save shows up
  const layout = wide ? resolve(roadmap.nodes, draft, roadmap.notes) : null;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const suppressClick = useRef(false);
  useEffect(() => setDraft(null), [roadmap]);
  // The drag in progress, if any: leaving edit mode or the view cancels it, so it can't save afterwards.
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), [editing, wide]); // also when the screen gets too narrow for the free layout

  function grab(id: string, kind: 'parent' | 'sub' | 'note', e: React.PointerEvent) {
    if (e.button !== 0 || (e.target as Element).closest('.quick')) return;
    if (stopDrag.current || draft) { // no drag now, but a swipe over a card still must not open its panel
      const x0 = e.pageX, y0 = e.pageY;
      const mv = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId && Math.hypot(ev.pageX - x0, ev.pageY - y0) >= 5) suppressClick.current = true; };
      const done = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return; // another pointer's release doesn't end this observer
        removeEventListener('pointermove', mv); removeEventListener('pointerup', done); removeEventListener('pointercancel', done);
        setTimeout(() => { if (!stopDrag.current) suppressClick.current = false; }, 0); // not while another drag still owns it
      };
      addEventListener('pointermove', mv); addEventListener('pointerup', done); addEventListener('pointercancel', done);
      return;
    }
    const sx = e.pageX, sy = e.pageY; // page coordinates, so scrolling during a drag doesn't shift the card
    let active = false, dead = false, last: Layout | null = null, good: Layout | null = null;
    let from: { x: number; y: number } | null = null;
    const startedAt = roadmap.updatedAt; // a change from elsewhere (another tab, Reset layout) voids this drag
    const pointer = e.pointerId; // only the pointer that started the drag moves or ends it
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      const dx = Math.round((ev.pageX - sx) / GRID), dy = Math.round((ev.pageY - sy) / GRID);
      if (dead) return;
      if (!active) {
        if (Math.hypot(ev.pageX - sx, ev.pageY - sy) < 5) return; // a click, not a drag
        active = true;
        suppressClick.current = true;
        const cur = layoutRef.current;
        if (cur) from = (kind === 'sub' ? own(cur.off, id) : own(cur.pos, id)) ?? null;
        else {
          // First drag: arrange all groups compactly inside the canvas, then move this one.
          firstPos = arrange(roadmap.nodes);
          if (!firstPos) { dead = true; report(new Error('This roadmap is too big to arrange freely. Use fewer nodes or the automatic layout.')); return; }
          from = own(firstPos, id) ?? null;
        }
      }
      if (!from) return;
      if (kind === 'parent') {
        const n = roadmap.nodes.find((x) => x.id === id)!;
        const p = clampGroup({ x: from.x + dx, y: from.y + dy }, offsetsOf(n), subWidth(n));
        last = { pos: { ...(firstPos ?? {}), [id]: p }, off: {} };
      } else if (kind === 'note') {
        const p = { x: Math.min(CW - NW, Math.max(0, from.x + dx)), y: Math.min(LIMITS.cells - NH, Math.max(0, from.y + dy)) };
        // Every note's current spot is saved with it, so notes still waiting for a place don't shift afterwards.
        const spots = Object.fromEntries(roadmap.notes.flatMap((n) => { const s = own(layoutRef.current?.pos, n.id); return s ? [[n.id, s]] : []; }));
        last = { pos: { ...spots, [id]: p }, off: {} };
      } else {
        const owner = roadmap.nodes.find((x) => x.children.some((c) => c.id === id))!;
        const at = own(layoutRef.current?.pos, owner.id);
        if (!at) return;
        const o = { // inside the canvas sideways and below the top (it grows downwards), and within the saved offset range
          x: Math.min(CW - subWidth(owner) - at.x, LIMITS.offset, Math.max(-at.x, -LIMITS.offset, from.x + dx)),
          y: Math.min(LIMITS.cells - SH - at.y, LIMITS.offset, Math.max(-at.y, -LIMITS.offset, from.y + dy)),
        };
        // The parent's effective position is saved with it, so the preview and the saved result agree.
        last = { pos: { [owner.id]: at }, off: { [id]: o } };
      }
      // A position the canvas could not show (no resolved layout) is never previewed or saved: the last good one stays.
      if (!resolve(roadmap.nodes, last, roadmap.notes)) { last = good; return; }
      good = last;
      setDraft(last);
    };
    let firstPos: Layout['pos'] | null = null;
    const end = (save: boolean) => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
      if (stopDrag.current === cancel) stopDrag.current = null;
      setTimeout(() => { suppressClick.current = false; }, 0); // swallow the click that follows a drag
      if (!active || !last) return;
      const final = last;
      if (!save) { setDraft(null); return; }
      // Checked inside the transaction: if the stored roadmap changed since the drag began, nothing is written.
      editRoadmap(roadmap.id, (r) => {
        if (r.updatedAt !== startedAt) throw new StaleDrag();
        return setLayout(r, final);
      }).then(() => true, (err) => { if (!(err instanceof StaleDrag)) report(err); return false; })
        .then((ok) => { if (!ok) setDraft(null); });
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId === pointer) end(true); };
    const cancel = (ev?: PointerEvent) => { if (!ev || ev.pointerId === pointer) end(false); };
    stopDrag.current = cancel;
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
  }

  const card = (i: Item, kind: 'parent' | 'sub') => (
    <NodeCard item={i} kind={kind} editing={editing} onGrab={editing && wide && (layout || (kind === 'parent' && !positioned(roadmap.nodes))) ? (e) => grab(i.id, kind, e) : undefined}
      onOpen={() => { if (!adding.current && !suppressClick.current) setSelected(i.id); }} onAdd={(k) => void add(k, i.id)}
      move={canMove(roadmap, i.id)} onMove={(by) => void edit((r) => moveItem(r, i.id, by))}
      onStatus={(status: Status) => void edit((r) => updateItem(r, i.id, { status }))} />
  );

  const noteCard = (n: Note) => (
    <div className={editing && wide && layout ? 'slot grab' : 'slot'} onPointerDown={editing && wide && layout ? (e) => grab(n.id, 'note', e) : undefined}>
      <button className="note" title={n.text} onClick={() => { if (!adding.current && !suppressClick.current) setSelected(n.id); }}>
        <span className="name">{n.text}</span>
      </button>
    </div>
  );
  const note = selected ? roadmap.notes.find((n) => n.id === selected) : undefined;

  function remove() {
    if (!confirm(`Delete "${roadmap.title}" and its progress?`)) return;
    location.hash = '#/';
    deleteRoadmap(roadmap.id).catch(report);
  }

  return (
    <>
      <div className="toolbar">
        <a className="button" href="#/">← All roadmaps</a>
        <button onClick={() => setEditing(!editing)} aria-pressed={editing}>{editing ? 'Finish editing' : 'Edit roadmap'}</button>
        {editing && <button disabled={roadmap.notes.length >= LIMITS.notes} onClick={() => void addNewNote()}>+ Add note</button>}
        {editing && positioned(roadmap.nodes) && <button onClick={() => { void edit(resetLayout); }}>Reset layout</button>}
        <button onClick={() => download([roadmap], `${slug(roadmap.title)}.roadmap.json`)}>Export</button>
        <button className="danger end" onClick={remove}>Delete roadmap</button>
      </div>
      {editing ? (
        <form className="card stack" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          // Tags are only written when the field was edited, so a title-only save can't undo tags changed in another tab.
          const seen = tagEdits.current;
          const rawTags = seen > tagsSaved.current ? String(f.get('tags')) : null;
          void edit((r) => ({ ...r, title: String(f.get('title')), description: String(f.get('description')), ...(rawTags !== null ? { tags: parseTags(rawTags) } : {}) })).then((ok) => { if (ok) tagsSaved.current = Math.max(tagsSaved.current, seen); });
        }}>
          <input name="title" aria-label="Roadmap title" defaultValue={roadmap.title} required maxLength={LIMITS.title} />
          <textarea name="description" aria-label="Roadmap description" defaultValue={roadmap.description} maxLength={LIMITS.text} />
          <input name="tags" aria-label="Tags (comma-separated)" placeholder="Tags, comma-separated (up to 10)" onChange={() => { tagEdits.current += 1; }} defaultValue={roadmap.tags.join(', ')} />
          <button>Save title, description and tags</button>
        </form>
      ) : (<><h1>{roadmap.title}</h1><p>{roadmap.description}</p><Tags tags={roadmap.tags} /></>)}
      <Progress roadmap={roadmap} />

      {editing && wide && roadmap.nodes.length > 0 && (
        <>
        {!layout && positioned(roadmap.nodes) && <p className="hint" role="status">The saved layout can't be shown on the canvas right now (for example, there is no room left for all the notes). Dragging is off so it isn't rearranged by accident; use “Reset layout” to start over.</p>}
        <p className="hint">Drag nodes, sub-nodes and notes to place them on the grid; sub-nodes move with their parent. Headers sit on the path like nodes; notes stay off it. Choose a node to set its sub-node side and columns. “Reset layout” returns to the automatic layout. ↑ ↓ change the order.</p>
        </>
      )}
      {layout ? <FreeCanvas nodes={roadmap.nodes} notes={roadmap.notes} layout={layout} editing={editing} card={card} noteCard={noteCard} /> : (
      <ol className="path">
        {roadmap.nodes.map((n) => (
          <li key={n.id} data-node-id={n.id} className={n.children.length ? 'has-children' : ''}>
            <div className="trunk">
              <span className="link" aria-hidden />
              {card(n, 'parent')}
              <span className="link out" aria-hidden />
            </div>
            <div className="branches">
              {n.children.length > 0 && <ul>{n.children.map((c) => <li key={c.id}>{card(c, 'sub')}</li>)}</ul>}
            </div>
          </li>
        ))}
      </ol>
      )}
      {!layout && roadmap.notes.length > 0 && (
        <section className="notes">
          <h2>Notes</h2>
          <ul>{roadmap.notes.map((n) => <li key={n.id}>{noteCard(n)}</li>)}</ul>
        </section>
      )}
      {editing && !roadmap.nodes.length && (
        <p><button className="primary" onClick={() => void add('node', '')}>+ Add node</button></p>
      )}
      {!roadmap.nodes.length && !editing && <p>This roadmap is empty. Choose “Edit roadmap”, then “+ Add node”.</p>}

      {note && <NotePanel key={note.id} note={note} edit={edit} onClose={() => setSelected(null)} roadmapEditing={editing} fresh={justAdded === note.id} />}
      {item && (
        <ItemPanel key={item.id} item={item} edit={edit} onClose={() => setSelected(null)}
          roadmapEditing={editing} startEditing={justAdded === item.id}
          kind={roadmap.nodes.some((n) => n.id === item.id) ? 'parent' : 'sub'}
          onAdd={(k) => add(k, item.id)} move={canMove(roadmap, item.id)} freeLayout={layout !== null} />
      )}
    </>
  );
}
