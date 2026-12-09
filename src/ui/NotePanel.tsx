import { useRef, useState, type FormEvent } from 'react';
import { removeNote, updateNote } from '../domain/logic';
import { LIMITS, type Note, type Roadmap } from '../domain/model';
import { Dialog } from './common';

/** A note's text. Editable only while the roadmap is being edited; otherwise it shows the full text. */
export function NotePanel({ note, edit, onClose, roadmapEditing, fresh }: {
  note: Note;
  edit: (fn: (r: Roadmap) => Roadmap) => Promise<boolean>;
  onClose: () => void;
  roadmapEditing: boolean;
  fresh: boolean; // just added: its placeholder text is selected for typing over
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = useRef(false);
  const opened = useRef(note.text); // the text this form was opened against
  const selectedOnce = useRef(false);
  const saving = useRef(false);
  /** Saving or deleting is only allowed against the text this panel was opened with. */
  const stillSame = (r: Roadmap) => {
    const now = r.notes.find((n) => n.id === note.id);
    if (now && now.text !== opened.current) throw new Error('This note was changed elsewhere (another tab?). Close it and open it again to see the new text.');
  };
  const close = () => { if (!saving.current && (!dirty.current || confirm('Discard unsaved changes?'))) onClose(); };

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving.current) return;
    const text = String(new FormData(e.currentTarget).get('text')).trim();
    if (!text) return setError('A note needs some text.');
    saving.current = true; setBusy(true);
    const ok = await edit((r) => { stillSame(r); return updateNote(r, note.id, text); });
    saving.current = false; setBusy(false);
    if (ok) { dirty.current = false; setError(''); onClose(); }
  }

  async function del() {
    if (saving.current || !confirm('Delete this note?')) return;
    saving.current = true; setBusy(true);
    const ok = await edit((r) => { stillSame(r); return removeNote(r, note.id); });
    saving.current = false; setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog side title="Note" onClose={onClose} onDismiss={close}>
      {roadmapEditing ? (
        <form className="stack" onSubmit={save} onInput={() => { dirty.current = true; }}>
          <textarea readOnly={busy} name="text" rows={6} aria-label="Note text" data-autofocus maxLength={LIMITS.note} defaultValue={note.text}
            onFocus={(e) => { if (fresh && !selectedOnce.current) { selectedOnce.current = true; e.currentTarget.select(); } }} />
          <div className="toolbar">
            <button className="primary" disabled={busy}>Save</button>
            <button type="button" className="danger" disabled={busy} onClick={() => void del()}>Delete</button>
          </div>
        </form>
      ) : <p className="notetext">{note.text}</p>}
      {error && <p role="alert" className="warn">{error}</p>}
    </Dialog>
  );
}
