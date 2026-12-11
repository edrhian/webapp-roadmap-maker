import Markdown from 'react-markdown';
import { isHeader, type Item, type RoadmapNode, type Status } from '../domain/model';
import { Dialog, ExternalLink } from '../ui/common';

const STATUSES: Status[] = ['unstarted', 'done', 'skipped'];

type Props = { item: Item; node: RoadmapNode | null; onClose: () => void; onOpen: (id: string) => void; onStatus?: (s: Status) => void };

/** Read-only side panel: status (the visitor's own, or fixed in a snapshot: no `onStatus`), description, resources, sub-nodes and note. */
export function ViewPanel({ item, node, onClose, onOpen, onStatus }: Props) {
  const header = isHeader(item);
  return (
    <Dialog title={item.title} onClose={onClose} side>
      {!header && onStatus && (
        <div className="status" role="group" aria-label="Status">
          <span>Status</span>
          {STATUSES.map((s) => (
            <button key={s} className={s} aria-pressed={item.status === s} onClick={() => onStatus(s)}>{s}</button>
          ))}
        </div>
      )}
      {!header && !onStatus && <p>Status: <strong>{item.status}</strong></p>}
      {!header && (
        <section>
          <h3>Description</h3>
          {/* No raw HTML (react-markdown default) and no images, which could be used for tracking. */}
          {item.description ? <Markdown skipHtml disallowedElements={['img']} components={{ a: ExternalLink }}>{item.description}</Markdown> : <p>No description.</p>}
        </section>
      )}
      {!header && item.resources.length > 0 && (
        <section>
          <h3>Resources</h3>
          <div className="rescards">
            {item.resources.map((r) => (
              <article key={r.id} className="rescard">
                <div className="body">
                  <strong>{r.url ? <ExternalLink href={r.url}>{r.label}</ExternalLink> : r.label}</strong>
                  {r.note && <p>{r.note}</p>}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
      {node && node.children.length > 0 && (
        <section>
          <h3>Sub-nodes</h3>
          <ul className="subnodes">
            {node.children.map((c) => (
              <li key={c.id}><button className={`node sub ${c.status}`} onClick={() => onOpen(c.id)}>{c.title}<span className="sr"> ({c.status})</span></button></li>
            ))}
          </ul>
        </section>
      )}
      {node?.note && (
        <section>
          <h3>Note</h3>
          <p className="notetext">{node.note}</p>
        </section>
      )}
    </Dialog>
  );
}
