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
  return { label, url, note: String(f.get('note')).replace(/\r\n?/g, '\n') || undefined };
}

function ResourceForm({ initial, submit, cancel, busy, track, gone }: {
  gone?: boolean; initial?: Resource; submit: (e: FormEvent<HTMLFormElement>) => void; cancel?: () => void; busy: boolean; track: Props['track'];
}) {
  return (
    <form className="stack" onSubmit={submit} onInput={track}>
      <input readOnly={busy} name="label" placeholder="Label" aria-label="Resource label" maxLength={LIMITS.title} defaultValue={initial?.label} />
      <input readOnly={busy} name="url" placeholder="https://… (optional)" aria-label="Resource link" maxLength={LIMITS.url} defaultValue={initial?.url} />
      <textarea readOnly={busy} name="note" rows={2} placeholder="Note (optional)" aria-label="Resource note" maxLength={LIMITS.text} defaultValue={initial?.note} />
      {gone && <p role="alert">This resource was removed elsewhere (another tab?). Your text is kept here; it can't be saved. Copy it if you need it, then Cancel.</p>}
      <div className="toolbar">
        <button className={initial ? 'primary' : undefined} disabled={busy || gone}>{initial ? 'Save resource' : 'Add resource'}</button>
        {cancel && <button type="button" disabled={busy} onClick={cancel}>Cancel</button>}
      </div>
    </form>
  );
}

/** Resources as cards. In edit mode: edit a card in place, remove it, or drag its 6-dot handle to reorder. */
export function ResourceCards({ item, editing, busy, change, once, track, forget, fail }: Props) {
  // The resource being edited, with the values the form was opened with (a save is refused if they changed since).
  const [opened, setOpened] = useState<Resource | null>(null);
  const byId = new Map(item.resources.map((r) => [r.id, r]));
  const editingId = opened ? opened.id : null;
  // Removed elsewhere while its form is open: keep the form (and what was typed) until Cancel, but it can't be saved.
  const gone = !!opened && !byId.has(opened.id);
  const ids = item.resources.map((r) => r.id);
  const { shown, dragging, rowRef, grip } = useReorder(ids, (id, to, seen) => change((cur) => ({ resources: reorderById(cur.resources, id, to, seen) })), busy || !!editingId, item.resources);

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
      const now = cur.resources.find((x) => x.id === id);
      if (!now) throw new Error('This resource no longer exists.');
      if (opened && (now.label !== opened.label || now.url !== opened.url || now.note !== opened.note)) {
        throw new Error('This resource was changed elsewhere (another tab?). Cancel, then open it again to see the new values.');
      }
      return { resources: cur.resources.map((x) => (x.id === id ? { ...x, ...v } : x)) };
    })).then((ok) => { if (ok) { forget(form); setOpened(null); } });
  }

  if (!editing && !item.resources.length) return null; // nothing to show in view mode
  return (
    <>
      <h3>Resources</h3>
      {!item.resources.length && <p>None yet.</p>}
      <div className="rescards">
        {(gone && opened && !shown.includes(opened.id) ? [...shown, opened.id] : shown).map((id) => {
          const r = byId.get(id) ?? (gone && opened?.id === id ? opened : undefined);
          if (!r) return null;
          return (
            <article key={id} ref={rowRef(id)} className={dragging === id ? 'rescard dragging' : 'rescard'}>
              {editing && !editingId && <button {...grip(id, r.label)} />}
              {editingId === id ? (
                <ResourceForm initial={r} gone={gone} submit={(e) => save(id, e)} busy={busy} track={track}
                  cancel={() => { setOpened(null); fail(''); }} />
              ) : (
                <div className="body">
                  <strong>{r.url ? <ExternalLink href={r.url}>{r.label}</ExternalLink> : r.label}</strong>
                  {r.note && <p>{r.note}</p>}
                </div>
              )}
              {editing && editingId !== id && (
                <div className="actions">
                  <button disabled={busy || !!editingId} onClick={() => setOpened(r)}>Edit</button>
                  <button disabled={busy || !!editingId} onClick={() => void change((cur) => {
                    const now = cur.resources.find((x) => x.id === id);
                    if (now && (now.label !== r.label || now.url !== r.url || now.note !== r.note)) {
                      throw new Error('This resource was changed elsewhere (another tab?). Check the new values, then remove it again if you still want to.');
                    }
                    return { resources: cur.resources.filter((x) => x.id !== id) };
                  })}>Remove</button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {/* Always mounted (hidden while a card is being edited), so a half-typed new resource is kept. */}
      {editing && item.resources.length < LIMITS.resources && (
        <div hidden={!!editingId && !gone}><ResourceForm submit={add} busy={busy} track={track} /></div>
      )}
    </>
  );

}
