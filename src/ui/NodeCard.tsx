import { isHeader, type Item, type Status } from '../domain/model';

const BADGE = { unstarted: null, done: '✓', skipped: '↷' };
const ACTIONS: { status: Status; icon: string; label: string }[] = [
  { status: 'done', icon: '✓', label: 'Done' },
  { status: 'skipped', icon: '✕', label: 'Skip' },
];

export type AddKind = 'node' | 'sub' | 'header';

type Props = {
  item: Item;
  kind: 'parent' | 'sub';
  editing: boolean;
  onOpen: () => void;
  onStatus: (s: Status) => void;
  onAdd: (kind: AddKind) => void;
  move: { up: boolean; down: boolean };
  onMove: (by: -1 | 1) => void;
  /** Present when this card can be dragged to a new place (free layout, while editing). */
  onGrab?: (e: React.PointerEvent) => void;
};

/** While the roadmap is being edited the hover bar offers adds, not status changes. */
export function NodeCard({ item, kind, editing, onOpen, onStatus, onAdd, move, onMove, onGrab }: Props) {
  const blur = (e: React.MouseEvent<HTMLButtonElement>) => { if (e.detail) e.currentTarget.blur(); };
  const header = isHeader(item); // a title on the path: no status, no sub-nodes
  return (
    <div className={onGrab ? 'slot grab' : 'slot'} onPointerDown={onGrab}>
      <button className={header ? 'node header' : `node ${kind} ${item.status}`} title={item.title} onClick={onOpen}>
        <span className="name">{item.title}</span>
        {header ? <span className="sr"> (header)</span> : <span className="sr"> ({item.status})</span>}
        {!header && BADGE[item.status] && <span className="badge" aria-hidden>{BADGE[item.status]}</span>}
      </button>
      {editing ? (
        <div className="quick" role="group" aria-label={`Add next to ${item.title}`}>
          <div>
            {kind === 'parent' && <button className="add" onClick={(e) => { onAdd('node'); blur(e); }}>+ Add node</button>}
            {kind === 'parent' && <button className="add" onClick={(e) => { onAdd('header'); blur(e); }}>+ Add header</button>}
            {!header && <button className="add" onClick={(e) => { onAdd('sub'); blur(e); }}>+ Add sub-node</button>}
            <button disabled={!move.up} aria-label={`Move ${item.title} up`} onClick={(e) => { onMove(-1); blur(e); }}><span aria-hidden>↑</span></button>
            <button disabled={!move.down} aria-label={`Move ${item.title} down`} onClick={(e) => { onMove(1); blur(e); }}><span aria-hidden>↓</span></button>
          </div>
        </div>
      ) : header ? null : (
        <div className="quick" role="group" aria-label={`Quick status for ${item.title}`}>
          <div>
            {ACTIONS.map((a) => (
              // Pressing the active action again returns the item to unstarted.
              <button key={a.status} className={a.status} aria-pressed={item.status === a.status}
                onClick={(e) => { onStatus(item.status === a.status ? 'unstarted' : a.status); blur(e); }}>
                <span aria-hidden>{a.icon}</span> {a.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
