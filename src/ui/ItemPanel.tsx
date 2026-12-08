import { useRef, useState, type FormEvent } from 'react';
import Markdown from 'react-markdown';
import { SIDES, type Side } from '../domain/layout';
import { findItem, moveItem, removeItem, setSubLayout, updateItem } from '../domain/logic';
import { LIMITS, isHeader, newId, safeUrl, type Item, type Resource, type Roadmap, type RoadmapNode, type Status } from '../domain/model';
import { Dialog } from './common';

type Props = {
  item: Item;
  edit: (fn: (r: Roadmap) => Roadmap) => Promise<boolean>;
  onClose: () => void;
  kind: 'parent' | 'sub';
  roadmapEditing: boolean; // status is locked while the roadmap structure is being edited
  startEditing: boolean;
  onAdd: (kind: 'node' | 'sub' | 'header') => Promise<boolean>;
  move: { up: boolean; down: boolean };
  freeLayout: boolean;
};

function ExternalLink({ href, children }: { href?: string; children?: React.ReactNode }) {
  const url = href && safeUrl(href);
  if (!url) return <span>{children}</span>;
  // The real destination is always visible, so a friendly label can't disguise it.
  return <><a href={url} target="_blank" rel="noopener noreferrer">{children}</a> <small className="host">({new URL(url).host})</small></>;
}

export function ItemPanel({ item, edit, onClose, kind, roadmapEditing, startEditing, onAdd, move, freeLayout }: Props) {
  const [editing, setEditing] = useState(startEditing);
  const [error, setError] = useState('');
  const saving = useRef(false);
  const selectedOnce = useRef(false); // select a new item's placeholder title on first focus only
  const unsaved = useRef(new Set<HTMLFormElement>());
  const touch = (e: FormEvent<HTMLFormElement>) => unsaved.current.add(e.currentTarget);
  const discardOk = () => ![...unsaved.current].some((f) => f.isConnected) || confirm('Discard unsaved changes?');
  // A pending save/add finishes first, so its completion can't act on a panel the user has since left.
  const close = () => { if (!saving.current && discardOk()) onClose(); };
  const toggleEditing = () => {
    if (saving.current || (editing && !discardOk())) return;
    unsaved.current.clear(); setError(''); setEditing(!editing);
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
      if (![...unsaved.current].some((x) => x.isConnected)) setEditing(false);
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
      {roadmapEditing && freeLayout && kind === 'parent' && !header && (item as RoadmapNode).children.length > 0 && (
        <fieldset className="subs">
          <legend>Sub-node layout</legend>
          <label>Side{' '}
            <select disabled={busy} value={(item as RoadmapNode).side ?? 'right'}
              onChange={(e) => { const side = e.target.value as Side; void edit((r) => setSubLayout(r, item.id, { side })); }}>
              {SIDES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
            </select>
          </label>
          <label>Columns{' '}
            <select disabled={busy} value={(item as RoadmapNode).cols ?? 1}
              onChange={(e) => { const cols = Number(e.target.value); void edit((r) => setSubLayout(r, item.id, { cols })); }}>
              {Array.from({ length: LIMITS.cols }, (_, i) => i + 1).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <button disabled={busy} onClick={() => void edit((r) => setSubLayout(r, item.id, {}))}>Re-arrange sub-nodes</button>
          <small>Changing the side or columns re-arranges all of this node's sub-nodes; drag one to move it on its own.</small>
        </fieldset>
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
