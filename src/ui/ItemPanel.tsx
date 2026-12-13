import { useId, useRef, useState, type FormEvent } from 'react';
import Markdown from 'react-markdown';
import { findItem, moveItem, removeItem, setCols, setNote, updateItem } from '../domain/logic';
import { LIMITS, isHeader, type Item, type Roadmap, type RoadmapNode, type Status } from '../domain/model';
import { Dialog, ExternalLink, SaveStatus, type SaveState } from './common';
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
  saveState: SaveState; // the state of the latest save, shown in the panel header
};

const STATUSES: Status[] = ['unstarted', 'done', 'skipped'];

/** Top to bottom: title, edit options (edit mode), status (view mode), description, resources, sub-nodes, note. */
export function ItemPanel({ item, edit, onClose, onOpen, kind, roadmapEditing, startEditing, onAdd, move, saveState }: Props) {
  const editing = roadmapEditing;
  const header = isHeader(item); // title only: no status, description, resources, sub-nodes or note
  const node = kind === 'parent' && !header ? (item as RoadmapNode) : null;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false); // forms are read-only meanwhile, so no draft can be lost
  const saving = useRef(false);
  const unsaved = useRef(new Set<HTMLFormElement>());
  const selectedOnce = useRef(false); // select a new item's placeholder title on first focus only
  // The values the panel was opened with (or last saved): only what differs from them is written, and a note
  // changed in another tab is noticed.
  const opened = useRef({ title: item.title, description: item.description, note: node?.note ?? '' });
  const formId = useId();
  const main = useRef<HTMLFormElement>(null); // one form for title, description and note (their fields point to it)
  const [dirty, setDirty] = useState(false);
  const touchMain = () => { if (main.current) unsaved.current.add(main.current); setDirty(true); };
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

  const lf = (t: string) => t.replace(/\r\n?/g, '\n');
  /** Saves the title, description and note together; only the fields that changed are written. */
  function saveItem(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const was = opened.current;
    const next = {
      title: String(f.get('title')).trim(),
      description: lf(String(f.get('description') ?? was.description)),
      note: lf(String(f.get('note') ?? was.note)).trim(),
    };
    if (!next.title) return setError('Title is required.');
    const patchFields: Patch = {};
    // The fields are compared with the opened values as the form shows them (single-line title, LF line breaks),
    // so stored text the form reformats isn't mistaken for an edit.
    const titleChanged = next.title !== was.title.replace(/[\r\n]/g, '').trim();
    const descriptionChanged = next.description !== lf(was.description);
    const noteChanged = next.note !== lf(was.note).trim();
    if (titleChanged) patchFields.title = next.title;
    if (descriptionChanged) patchFields.description = next.description;
    if (!Object.keys(patchFields).length && !noteChanged) { forget(form); setDirty(false); return; }
    void once(() => edit((r) => {
      const current = findItem(r, item.id);
      if (!current) throw new Error('This item no longer exists.');
      if (noteChanged && ((current as RoadmapNode).note ?? '') !== was.note) {
        throw new Error('This note was changed elsewhere (another tab?). Close this panel and open it again to see the new text.');
      }
      const out = Object.keys(patchFields).length ? updateItem(r, item.id, patchFields) : r;
      return noteChanged ? setNote(out, item.id, next.note) : out;
    })).then((ok) => { if (ok) { opened.current = { title: titleChanged ? next.title : was.title, description: descriptionChanged ? next.description : was.description, note: noteChanged ? next.note : was.note }; forget(form); setDirty(false); } });
  }

  const heading = editing ? (
    <div className="titleform">
      <input form={formId} onInput={touchMain} readOnly={busy} name="title" aria-label="Title" data-autofocus={startEditing || undefined} defaultValue={item.title} maxLength={LIMITS.title}
        onFocus={(e) => { if (startEditing && !selectedOnce.current) { selectedOnce.current = true; e.currentTarget.select(); } }} />
      <button form={formId} className="primary" disabled={busy || !dirty}>Save</button>
    </div>
  ) : undefined;

  return (
    <Dialog side title={item.title} heading={heading} aside={<SaveStatus state={saveState} />} onClose={onClose} onDismiss={close}>
      {editing && <form id={formId} ref={main} onSubmit={saveItem} />}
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
        <div className="stack">
          <h3>Description</h3>
          <textarea form={formId} onInput={touchMain} readOnly={busy} name="description" aria-label="Description (Markdown)" rows={8} defaultValue={item.description} maxLength={LIMITS.text} />
        </div>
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
        <div className="stack">
          <h3>Note</h3>
          <textarea form={formId} onInput={touchMain} readOnly={busy} name="note" rows={3} aria-label="Note (shown on the left of this node)" maxLength={LIMITS.note} defaultValue={node.note ?? ''} />
        </div>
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
