import type { Item, Status } from '../domain/model';

const BADGE = { unstarted: null, done: '✓', skipped: '↷' };
const ACTIONS: { status: Status; icon: string; label: string }[] = [
  { status: 'done', icon: '✓', label: 'Done' },
  { status: 'skipped', icon: '✕', label: 'Skip' },
];

type Props = { item: Item; kind: 'parent' | 'sub'; onOpen: () => void; onStatus: (s: Status) => void };

export function NodeCard({ item, kind, onOpen, onStatus }: Props) {
  return (
    <div className="slot">
      <button className={`node ${kind} ${item.status}`} onClick={onOpen}>
        <span className="name">{item.title}</span>
        <span className="sr"> ({item.status})</span>
        {BADGE[item.status] && <span className="badge" aria-hidden>{BADGE[item.status]}</span>}
      </button>
      <div className="quick" role="group" aria-label={`Quick status for ${item.title}`}>
        <div>
          {ACTIONS.map((a) => (
            // Pressing the active action again returns the item to unstarted.
            <button key={a.status} className={a.status} aria-pressed={item.status === a.status}
              onClick={(e) => { onStatus(item.status === a.status ? 'unstarted' : a.status); if (e.detail) e.currentTarget.blur(); }}>
              <span aria-hidden>{a.icon}</span> {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
