import { useRef, useState, type FormEvent } from 'react';
import { LibraryChangedError, db, deleteRoadmap, importRoadmaps, saveRoadmap, snapshotMatches, wipeAll } from '../data/db';
import { sampleRoadmap } from '../data/sample';
import { LIMITS, newRoadmap, type Roadmap } from '../domain/model';
import { parseImport, resetProgress } from '../domain/transfer';
import { Dialog, Progress, download, report, slug } from './common';
import { StorageInfo } from './StorageInfo';

export function Dashboard({ valid, damaged }: { valid: Roadmap[]; damaged: string[] }) {
  const [pending, setPending] = useState<{ list: Roadmap[]; previewed: (string | null)[] } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'copy' | 'replace'>('copy');
  const [reset, setReset] = useState(false);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const title = String(f.get('title')).trim();
    if (!title) return;
    const r = newRoadmap(title, String(f.get('description')));
    try { await saveRoadmap(r); form.reset(); location.hash = `#/r/${r.id}`; } catch (err) { report(err); }
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > LIMITS.fileBytes) throw new Error('File is larger than 10 MB.');
      const list = parseImport(await file.text());
      setReset(false);
      await preview(list);
    } catch (err) { report(err); }
  }

  /** Always falls back to Copy, so Replace has to be chosen for the state being shown. */
  async function preview(list: Roadmap[]) {
    const previewed = await snapshotMatches(list);
    setMode('copy');
    setPending({ list, previewed });
  }

  async function confirmImport() {
    const { list, previewed } = pending!;
    try {
      await importRoadmaps(reset ? list.map(resetProgress) : list, mode, previewed);
      setPending(null);
    } catch (err) {
      report(err);
      if (err instanceof LibraryChangedError) await preview(list).catch(report);
    }
  }

  const conflicts = pending?.previewed.filter((row) => row !== null).length ?? 0;

  return (
    <>
      <h1>Local Roadmaps</h1>
      <div className="toolbar">
        <button onClick={() => fileInput.current!.click()}>Import JSON</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        <button disabled={!valid.length} onClick={() => download(valid, `roadmaps-backup-${new Date().toISOString().slice(0, 10)}.json`)}>Export all</button>
        {!valid.length && <button onClick={() => saveRoadmap(sampleRoadmap()).catch(report)}>Add sample</button>}
      </div>

      <form className="card row" onSubmit={create}>
        <input name="title" placeholder="New roadmap title" aria-label="Title" required maxLength={LIMITS.title} />
        <input name="description" placeholder="Description (optional)" aria-label="Description" maxLength={LIMITS.text} />
        <button className="primary">Create</button>
      </form>

      <ul className="list">
        {valid.map((r) => (
          <li key={r.id} className="card">
            <h2><a href={`#/r/${encodeURIComponent(r.id)}`}>{r.title}</a></h2>
            <p>{r.description}</p>
            <Progress roadmap={r} />
            <button className="danger" onClick={() => confirm(`Delete "${r.title}" and its progress?`) && deleteRoadmap(r.id).catch(report)}>Delete</button>
          </li>
        ))}
      </ul>
      {!valid.length && <p>No roadmaps yet. Create one, import a file, or add the sample.</p>}

      {damaged.length > 0 && (
        <div className="card warn" role="alert">
          {damaged.length} stored roadmap(s) failed validation and are hidden.{' '}
          <button className="danger" onClick={() => confirm('Permanently remove the damaged entries?') && db.roadmaps.bulkDelete(damaged).catch(report)}>Remove them</button>
        </div>
      )}

      <StorageInfo onWipe={() => confirm('Erase ALL roadmaps from this browser? This cannot be undone.') && wipeAll().catch(report)} />

      {pending && (
        <Dialog title="Import roadmaps" onClose={() => setPending(null)}>
          <ul>{pending.list.map((r, i) => <li key={i}>{r.title}</li>)}</ul>
          <p>Only import files you trust, and check a link's address before opening it.</p>
          {conflicts > 0 && (
            <fieldset>
              <legend>{conflicts} already in your library</legend>
              <label><input type="radio" checked={mode === 'copy'} onChange={() => setMode('copy')} /> Keep both (import as copy)</label>
              <label><input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} /> Replace mine, including progress</label>
            </fieldset>
          )}
          <label><input type="checkbox" checked={reset} onChange={(e) => setReset(e.target.checked)} /> Reset progress</label>
          <p><button className="primary" onClick={confirmImport}>Import</button></p>
        </Dialog>
      )}
    </>
  );
}
