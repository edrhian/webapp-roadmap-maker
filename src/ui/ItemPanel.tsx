import { useRef, useState, type FormEvent } from 'react';
import Markdown from 'react-markdown';
import { findItem, moveItem, removeItem, setCols, setNote, updateItem } from '../domain/logic';
import { LIMITS, isHeader, type Item, type Roadmap, type RoadmapNode, type Status } from '../domain/model';
import { Dialog, ExternalLink } from './common';
import { ResourceCards } from './ResourceCards';
import { SubNodeOrder } from './SubNodeOrder';

type Props = {
  item: Item;
  edit: (fn: (r: Roadmap) => Roadmap) => Promise<boolean>;
  onClose: () => void;
  onOpen: (id: string) => void; // opens another item (a sub-node of this one) in the panel
  kind: 'parent' | 'sub';
  roadmapEditing: boolean; // edit mode: everything in the panel is editable, and the status row is hidden
  startEditing: boolean; // a just-added item: its placeholder title is ready to be typed over
  onAdd: (kind: 'node' | 'sub' | 'header') => Promise<boolean>;
  move: { up: boolean; down: boolean };
};

const STATUSES: Status[] = ['unstarted', 'done', 'skipped'];

/** Top to bottom: title, edit options (edit mode), status (view mode), description, resources, sub-nodes, note. */
export function ItemPanel({ item, edit, onClose, onOpen, kind, roadmapEditing, startEditing, onAdd, move }: Props) {
  const editing = roadmapEditing;
  const header = isHeader(item); // title only: no status, description, resources, sub-nodes or note
  const node = kind === 'parent' && !header ? (item as RoadmapNode) : null;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false); // forms are read-only meanwhile, so no draft can be lost
  const saving = useRef(false);
  const selectedOnce = useRef(false); // select a new item's placeholder title on first focus only
  const noteOpened = useRef(node?.note ?? ''); // the note this panel was opened with
  const unsaved = useRef(new Set<HTMLFormElement>());
  const touch = (e: FormEvent<HTMLFormElement>) => unsaved.current.add(e.currentTarget);
  const forget = (form: HTMLFormElement) => unsaved.current.delete(form);
  const discardOk = () => ![...unsaved.current].some((f) => f.isConnected) || confirm('Discard unsaved changes?');
  // A pending save/add finishes first, so its completion can't act on a panel the user has since left.
  const close = () => { if (!saving.current && discardOk()) onClose(); };
  const openChild = (id: string) => { if (!saving.current && discardOk()) onOpen(id); };

  /** Runs one save at a time; the panel is locked until it settles. */
  async function once(fn: () => Promise<boolean>) {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    const ok = await fn();
    if (ok) setError('');
    saving.current = false;
    setBusy(false);
    return ok;
  }
  /** Locks the panel until the add settles; a failed add leaves everything as it was. */
  async function addNext(k: 'node' | 'sub' | 'header') {
    if (saving.current || !discardOk()) return;
    await once(() => onAdd(k));
  }
  type Patch = Parameters<typeof updateItem>[2];
  /** `change` receives the item as currently stored, not as rendered in this tab. */
  const patch = (change: Patch | ((current: Item) => Patch)) =>
    edit((r) => {
      const current = findItem(r, item.id);
      if (!current) throw new Error('This item no longer exists.');
      return updateItem(r, item.id, typeof change === 'function' ? change(current) : change);
    });

  function saveTitle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const title = String(new FormData(form).get('title')).trim();
    if (!title) return setError('Title is required.');
    void once(() => patch({ title })).then((ok) => { if (ok) forget(form); });
  }
  function saveDescription(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const description = String(new FormData(form).get('description'));
    void once(() => patch({ description })).then((ok) => { if (ok) forget(form); });
  }
  function saveNote(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const text = String(new FormData(form).get('note')).trim();
    void once(() => edit((r) => {
      const now = r.nodes.find((n) => n.id === item.id)?.note ?? '';
      if (now !== noteOpened.current) throw new Error('This note was changed elsewhere (another tab?). Close this panel and open it again to see the new text.');
      return setNote(r, item.id, text);
    })).then((ok) => { if (ok) { noteOpened.current = text; forget(form); } });
  }

  const heading = editing ? (
    <form className="titleform" onSubmit={saveTitle} onInput={touch}>
      <input readOnly={busy} name="title" aria-label="Title" data-autofocus={startEditing || undefined} defaultValue={item.title} maxLength={LIMITS.title}
        onFocus={(e) => { if (startEditing && !selectedOnce.current) { selectedOnce.current = true; e.currentTarget.select(); } }} />
      <button disabled={busy}>Save</button>
    </form>
  ) : undefined;

  return (
    <Dialog side title={item.title} heading={heading} onClose={onClose} onDismiss={close}>
      {editing && (
        <section className="editopts" aria-label="Edit options">
          <div className="toolbar">
            <button disabled={busy || !move.up} onClick={() => edit((r) => moveItem(r, item.id, -1))}>Move up</button>
            <button disabled={busy || !move.down} onClick={() => edit((r) => moveItem(r, item.id, 1))}>Move down</button>
            <button className="danger" disabled={busy} onClick={() => { if (confirm(`Delete "${item.title}"${item.children.length ? ' and its sub-nodes' : ''}?`)) { edit((r) => removeItem(r, item.id)); onClose(); } }}>Delete</button>
          </div>
          <div className="toolbar">
            {kind === 'parent' && <button className="add" disabled={busy} onClick={() => void addNext('node')}>+ Add node</button>}
            {kind === 'parent' && <button className="add" disabled={busy} onClick={() => void addNext('header')}>+ Add header</button>}
            {!header && <button className="add" disabled={busy} onClick={() => void addNext('sub')}>+ Add sub-node</button>}
          </div>
          {node && (
            <label>Sub-node columns{' '}
              <select disabled={busy} value={node.cols ?? 1}
                onChange={(e) => { const cols = Number(e.target.value); void edit((r) => setCols(r, item.id, cols)); }}>
                {Array.from({ length: LIMITS.cols }, (_, i) => i + 1).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          )}
        </section>
      )}

      {!header && !editing && (
        <div className="status" role="group" aria-label="Status">
          <span>Status</span>
          {STATUSES.map((s) => (
            <button key={s} className={s} aria-pressed={item.status === s} onClick={() => patch({ status: s })}>{s}</button>
          ))}
        </div>
      )}

      {!header && (editing ? (
        <form className="stack" onSubmit={saveDescription} onInput={touch}>
          <h3>Description</h3>
          <textarea readOnly={busy} name="description" aria-label="Description (Markdown)" rows={8} defaultValue={item.description} maxLength={LIMITS.text} />
          <button disabled={busy}>Save description</button>
        </form>
      ) : (
        <section>
          <h3>Description</h3>
          {/* No raw HTML (react-markdown default) and no images, which could be used for tracking. */}
          {item.description ? <Markdown skipHtml disallowedElements={['img']} components={{ a: ExternalLink }}>{item.description}</Markdown> : <p>No description yet.</p>}
        </section>
      ))}

      {!header && (
        <ResourceCards item={item} editing={editing} busy={busy} change={(fn) => patch(fn)} once={once} track={touch} forget={forget} fail={setError} />
      )}

      {node && node.children.length > 0 && (
        <section>
          <h3>Sub-nodes</h3>
          {editing ? <SubNodeOrder node={node} edit={edit} disabled={busy} /> : (
            <ul className="subnodes">
              {node.children.map((c) => (
                <li key={c.id}><button className={`node sub ${c.status}`} onClick={() => openChild(c.id)}>{c.title}<span className="sr"> ({c.status})</span></button></li>
              ))}
            </ul>
          )}
        </section>
      )}

      {node && (editing ? (
        <form className="stack" onSubmit={saveNote} onInput={touch}>
          <h3>Note</h3>
          <textarea readOnly={busy} name="note" rows={3} aria-label="Note (shown on the left of this node)" maxLength={LIMITS.note} defaultValue={node.note ?? ''} />
          <button disabled={busy}>Save note</button>
        </form>
      ) : node.note && (
        <section>
          <h3>Note</h3>
          <p className="notetext">{node.note}</p>
        </section>
      ))}
      {error && <p role="alert" className="warn">{error}</p>}
    </Dialog>
  );
}
