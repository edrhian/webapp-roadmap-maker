import { useState, type FormEvent } from 'react';
import { reorderById } from '../domain/logic';
import { LIMITS, newId, safeUrl, type Item, type Resource } from '../domain/model';
import { ExternalLink } from './common';
import { useReorder } from './useReorder';

type Patch = { resources: Resource[] };
type Props = {
  item: Item;
  editing: boolean;
  busy: boolean;
  /** Saves a change to the resources, computed from the item as currently stored; resolves to whether it was saved. */
  change: (fn: (current: Item) => Patch) => Promise<boolean>;
  /** Runs `fn` as the panel's single pending save (ignored while another is running). */
  once: (fn: () => Promise<boolean>) => Promise<boolean>;
  track: (e: FormEvent<HTMLFormElement>) => void; // marks a form as having unsaved input
  forget: (form: HTMLFormElement) => void;
  fail: (message: string) => void;
};

/** Reads and checks a resource form; null (after reporting) when it isn't valid. */
function readForm(form: HTMLFormElement, fail: (m: string) => void) {
  const f = new FormData(form);
  const label = String(f.get('label')).trim();
  const raw = String(f.get('url')).trim();
  const url = raw ? safeUrl(raw) : undefined;
  if (!label) { fail('Give the resource a label.'); return null; }
  if (url === null) { fail('Use a full http:// or https:// link without a username or password.'); return null; }
  return { label, url, note: String(f.get('note')) || undefined };
}

function ResourceForm({ initial, submit, cancel, busy, track }: {
  initial?: Resource; submit: (e: FormEvent<HTMLFormElement>) => void; cancel?: () => void; busy: boolean; track: Props['track'];
}) {
  return (
    <form className="stack" onSubmit={submit} onInput={track}>
      <input readOnly={busy} name="label" placeholder="Label" aria-label="Resource label" maxLength={LIMITS.title} defaultValue={initial?.label} />
      <input readOnly={busy} name="url" placeholder="https://… (optional)" aria-label="Resource link" maxLength={LIMITS.url} defaultValue={initial?.url} />
      <input readOnly={busy} name="note" placeholder="Note (optional)" aria-label="Resource note" maxLength={LIMITS.text} defaultValue={initial?.note} />
      <div className="toolbar">
        <button className={initial ? 'primary' : undefined} disabled={busy}>{initial ? 'Save resource' : 'Add resource'}</button>
        {cancel && <button type="button" disabled={busy} onClick={cancel}>Cancel</button>}
      </div>
    </form>
  );
}

/** Resources as cards. In edit mode: edit a card in place, remove it, or drag its 6-dot handle to reorder. */
export function ResourceCards({ item, editing, busy, change, once, track, forget, fail }: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const ids = item.resources.map((r) => r.id);
  const { shown, dragging, rowRef, grip } = useReorder(ids, (id, to, seen) => change((cur) => ({ resources: reorderById(cur.resources, id, to, seen) })), busy || !!editingId, item.resources);
  const byId = new Map(item.resources.map((r) => [r.id, r]));

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = readForm(form, fail);
    if (!v) return;
    void once(() => change((cur) => ({ resources: [...cur.resources, { id: newId(), ...v }] }))).then((ok) => { if (ok) { forget(form); form.reset(); } });
  }
  function save(id: string, e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = readForm(form, fail);
    if (!v) return;
    void once(() => change((cur) => {
      if (!cur.resources.some((x) => x.id === id)) throw new Error('This resource no longer exists.');
      return { resources: cur.resources.map((x) => (x.id === id ? { ...x, ...v } : x)) };
    })).then((ok) => { if (ok) { forget(form); setEditingId(null); } });
  }

  return (
    <>
      <h3>Resources</h3>
      {!item.resources.length && <p>None yet.</p>}
      <div className="rescards">
        {shown.map((id) => {
          const r = byId.get(id);
          if (!r) return null;
          return (
            <article key={id} ref={rowRef(id)} className={dragging === id ? 'rescard dragging' : 'rescard'}>
              {editing && !editingId && <button {...grip(id, r.label)} />}
              {editingId === id ? (
                <ResourceForm initial={r} submit={(e) => save(id, e)} busy={busy} track={track}
                  cancel={() => { setEditingId(null); fail(''); }} />
              ) : (
                <div className="body">
                  <strong>{r.url ? <ExternalLink href={r.url}>{r.label}</ExternalLink> : r.label}</strong>
                  {r.note && <p>{r.note}</p>}
                </div>
              )}
              {editing && editingId !== id && (
                <div className="actions">
                  <button disabled={busy || !!editingId} onClick={() => setEditingId(id)}>Edit</button>
                  <button disabled={busy || !!editingId} onClick={() => void change((cur) => ({ resources: cur.resources.filter((x) => x.id !== id) }))}>Remove</button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {editing && item.resources.length < LIMITS.resources && !editingId && <ResourceForm submit={add} busy={busy} track={track} />}
    </>
  );

}
