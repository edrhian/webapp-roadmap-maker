import type { Item, Status } from '../domain/model';

const BADGE = { unstarted: null, done: '✓', skipped: '↷' };
const ACTIONS: { status: Status; icon: string; label: string }[] = [
  { status: 'done', icon: '✓', label: 'Done' },
  { status: 'skipped', icon: '✕', label: 'Skip' },
];

export type AddKind = 'node' | 'sub';

type Props = {
  item: Item;
  kind: 'parent' | 'sub';
  editing: boolean;
  onOpen: () => void;
  onStatus: (s: Status) => void;
  onAdd: (kind: AddKind) => void;
};

/** While the roadmap is being edited the hover bar offers adds, not status changes. */
export function NodeCard({ item, kind, editing, onOpen, onStatus, onAdd }: Props) {
  const blur = (e: React.MouseEvent<HTMLButtonElement>) => { if (e.detail) e.currentTarget.blur(); };
  return (
    <div className="slot">
      <button className={`node ${kind} ${item.status}`} onClick={onOpen}>
        <span className="name">{item.title}</span>
        <span className="sr"> ({item.status})</span>
        {BADGE[item.status] && <span className="badge" aria-hidden>{BADGE[item.status]}</span>}
      </button>
      {editing ? (
        <div className="quick" role="group" aria-label={`Add next to ${item.title}`}>
          <div>
            {kind === 'parent' && <button className="add" onClick={(e) => { onAdd('node'); blur(e); }}>+ Add node</button>}
            <button className="add" onClick={(e) => { onAdd('sub'); blur(e); }}>+ Add sub-node</button>
          </div>
        </div>
      ) : (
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
