import { useRef, useState, type FormEvent } from 'react';
import Markdown from 'react-markdown';
import { findItem, moveItem, removeItem, setCols, setNote, updateItem } from '../domain/logic';
import { LIMITS, isHeader, newId, safeUrl, type Item, type Resource, type Roadmap, type RoadmapNode, type Status } from '../domain/model';
import { Dialog } from './common';
import { SubNodeOrder } from './SubNodeOrder';

type Props = {
  item: Item;
  edit: (fn: (r: Roadmap) => Roadmap) => Promise<boolean>;
  onClose: () => void;
  kind: 'parent' | 'sub';
  roadmapEditing: boolean; // status is locked while the roadmap structure is being edited
  startEditing: boolean;
  onAdd: (kind: 'node' | 'sub' | 'header') => Promise<boolean>;
  move: { up: boolean; down: boolean };
};

function ExternalLink({ href, children }: { href?: string; children?: React.ReactNode }) {
  const url = href && safeUrl(href);
  if (!url) return <span>{children}</span>;
  // The real destination is always visible, so a friendly label can't disguise it.
  return <><a href={url} target="_blank" rel="noopener noreferrer">{children}</a> <small className="host">({new URL(url).host})</small></>;
}

export function ItemPanel({ item, edit, onClose, kind, roadmapEditing, startEditing, onAdd, move }: Props) {
  const [editing, setEditing] = useState(startEditing);
  const [error, setError] = useState('');
  const saving = useRef(false);
  const selectedOnce = useRef(false); // select a new item's placeholder title on first focus only
  const unsaved = useRef(new Set<HTMLFormElement>());
  const touch = (e: FormEvent<HTMLFormElement>) => unsaved.current.add(e.currentTarget);
  const noteForm = useRef<HTMLFormElement>(null);
  // `titleOnly` ignores the note form: it stays open while title editing is toggled, so it isn't discarded by that.
  const discardOk = (titleOnly = false) =>
    ![...unsaved.current].some((f) => f.isConnected && !(titleOnly && f === noteForm.current)) || confirm('Discard unsaved changes?');
  // A pending save/add finishes first, so its completion can't act on a panel the user has since left.
  const close = () => { if (!saving.current && discardOk()) onClose(); };
  const toggleEditing = () => {
    if (saving.current || (editing && !discardOk(true))) return;
    unsaved.current = new Set([...unsaved.current].filter((f) => f === noteForm.current)); // keep only the note form's entry
    setError(''); setEditing(!editing);
  };
  const header = isHeader(item); // title only: no status, description, resources or sub-nodes
  const [busy, setBusy] = useState(false); // forms are read-only meanwhile, so no draft can be lost

  /** Locks the panel until the add settles; a failed add leaves everything as it was. */
  async function addNext(kind: 'node' | 'sub' | 'header') {
    if (saving.current || !discardOk()) return;
    saving.current = true;
    setBusy(true);
    await onAdd(kind);
    saving.current = false;
    setBusy(false);
  }
  type Patch = Parameters<typeof updateItem>[2];
  /** `change` receives the item as currently stored, not as rendered in this tab. */
  const patch = (change: Patch | ((current: Item) => Patch)) =>
    edit((r) => {
      const current = findItem(r, item.id);
      if (!current) throw new Error('This item no longer exists.');
      return updateItem(r, item.id, typeof change === 'function' ? change(current) : change);
    });

  /** Ignores repeat submissions while a save is still running. */
  async function submitOnce(change: Parameters<typeof patch>[0], onSaved: () => void) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    if (await patch(change)) { setError(''); onSaved(); }
    saving.current = false;
    setBusy(false);
  }

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get('title')).trim();
    if (!title) return setError('Title is required.');
    const form = e.currentTarget;
    void submitOnce(header ? { title } : { title, description: String(f.get('description')) }, () => {
      unsaved.current.delete(form);
      // Leaving edit mode would discard anything still typed into the resource form.
      if (![...unsaved.current].some((x) => x.isConnected && x !== noteForm.current)) setEditing(false);
    });
  }

  const noteOpened = useRef((item as RoadmapNode).note ?? ''); // the note this panel was opened with
  function saveNote(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving.current) return;
    const form = e.currentTarget;
    const text = String(new FormData(form).get('note')).trim();
    saving.current = true;
    setBusy(true);
    void edit((r) => {
      const now = r.nodes.find((n) => n.id === item.id)?.note ?? '';
      if (now !== noteOpened.current) throw new Error('This note was changed elsewhere (another tab?). Close this panel and open it again to see the new text.');
      return setNote(r, item.id, text);
    }).then((ok) => {
      if (ok) { noteOpened.current = text; unsaved.current.delete(form); setError(''); }
      saving.current = false;
      setBusy(false);
    });
  }

  function addResource(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const label = String(f.get('label')).trim();
    const raw = String(f.get('url')).trim();
    const url = raw ? safeUrl(raw) : undefined;
    if (!label) return setError('Give the resource a label.');
    if (url === null) return setError('Use a full http:// or https:// link without a username or password.');
    const res: Resource = { id: newId(), label, url, note: String(f.get('note')) || undefined };
    void submitOnce((current) => ({ resources: [...current.resources, res] }), () => { unsaved.current.delete(form); form.reset(); });
  }

  return (
    <Dialog side title={item.title} onClose={onClose} onDismiss={close}>
      <div className="toolbar">
        <button disabled={busy} onClick={toggleEditing}>{editing ? 'Stop editing' : 'Edit'}</button>
        {(editing || roadmapEditing) && <>
          <button disabled={busy || !move.up} onClick={() => edit((r) => moveItem(r, item.id, -1))}>Move up</button>
          <button disabled={busy || !move.down} onClick={() => edit((r) => moveItem(r, item.id, 1))}>Move down</button>
        </>}
        {editing && <>
          <button className="danger" disabled={busy} onClick={() => { if (confirm(`Delete "${item.title}"${item.children.length ? ' and its sub-nodes' : ''}?`)) { edit((r) => removeItem(r, item.id)); onClose(); } }}>Delete</button>
        </>}
      </div>
      {roadmapEditing && (
        <div className="toolbar">
          {kind === 'parent' && <button className="add" disabled={busy} onClick={() => void addNext('node')}>+ Add node</button>}
          {kind === 'parent' && <button className="add" disabled={busy} onClick={() => void addNext('header')}>+ Add header</button>}
          {!header && <button className="add" disabled={busy} onClick={() => void addNext('sub')}>+ Add sub-node</button>}
        </div>
      )}
      {roadmapEditing && kind === 'parent' && !header && (
        <>
          <fieldset className="subs">
            <legend>Sub-nodes</legend>
            <label>Columns{' '}
              <select disabled={busy} value={(item as RoadmapNode).cols ?? 1}
                onChange={(e) => { const cols = Number(e.target.value); void edit((r) => setCols(r, item.id, cols)); }}>
                {Array.from({ length: LIMITS.cols }, (_, i) => i + 1).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <small>Sub-nodes sit to the right of the node, filling each row from left to right, then down.</small>
          </fieldset>
          <form ref={noteForm} className="stack" onSubmit={saveNote} onInput={touch}>
            <label>Note (shown on the left of this node)
              <textarea readOnly={busy} name="note" rows={3} maxLength={LIMITS.note} defaultValue={(item as RoadmapNode).note ?? ''} />
            </label>
            <button disabled={busy}>Save note</button>
          </form>
          {(item as RoadmapNode).children.length > 1 && <SubNodeOrder node={item as RoadmapNode} edit={edit} disabled={busy} />}
        </>
      )}
      {!roadmapEditing && !header && (item as RoadmapNode).note && (
        <section>
          <h3>Note</h3>
          <p className="notetext">{(item as RoadmapNode).note}</p>
        </section>
      )}
      {!header && <fieldset className="status">
        <legend>Status</legend>
        {(['unstarted', 'done', 'skipped'] as Status[]).map((s) => (
          <button key={s} className={s} aria-pressed={item.status === s} disabled={roadmapEditing} onClick={() => patch({ status: s })}>{s}</button>
        ))}
        {roadmapEditing && <small>Status is locked while editing the roadmap.</small>}
      </fieldset>}

      {editing ? (
        <form className="stack" onSubmit={save} onInput={touch}>
          <input readOnly={busy} name="title" data-autofocus={startEditing || undefined} onFocus={(e) => { if (startEditing && !selectedOnce.current) { selectedOnce.current = true; e.currentTarget.select(); } }} aria-label="Title" defaultValue={item.title} maxLength={LIMITS.title} />
          {!header && <textarea readOnly={busy} name="description" aria-label="Description (Markdown)" rows={8} defaultValue={item.description} maxLength={LIMITS.text} />}
          <button className="primary" disabled={busy}>Save</button>
        </form>
      ) : header ? null : (
        <section>
          {/* No raw HTML (react-markdown default) and no images, which could be used for tracking. */}
          {item.description ? <Markdown skipHtml disallowedElements={['img']} components={{ a: ExternalLink }}>{item.description}</Markdown> : <p>No description yet.</p>}
        </section>
      )}

      {!header && <><h3>Resources</h3>
      <ul>
        {item.resources.map((r) => (
          <li key={r.id}>
            {r.url ? <ExternalLink href={r.url}>{r.label}</ExternalLink> : <strong>{r.label}</strong>}
            {r.note && <p>{r.note}</p>}
            {editing && <button onClick={() => patch((current) => ({ resources: current.resources.filter((x) => x.id !== r.id) }))}>Remove</button>}
          </li>
        ))}
      </ul>
      {!item.resources.length && <p>None yet.</p>}
      {editing && item.resources.length < LIMITS.resources && (
        <form className="stack" onSubmit={addResource} onInput={touch}>
          <input readOnly={busy} name="label" placeholder="Label" aria-label="Resource label" maxLength={LIMITS.title} />
          <input readOnly={busy} name="url" placeholder="https://… (optional)" aria-label="Resource link" maxLength={LIMITS.url} />
          <input readOnly={busy} name="note" placeholder="Note (optional)" aria-label="Resource note" maxLength={LIMITS.text} />
          <button disabled={busy}>Add resource</button>
        </form>
      )}</>}
      {error && <p role="alert" className="warn">{error}</p>}
    </Dialog>
  );
}
