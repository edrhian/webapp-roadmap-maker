import type { IndexableType } from 'dexie';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LibraryChangedError, UNCOMPARABLE, db, deleteDamaged, importRoadmaps, planImport, saveRoadmap, snapshotMatches, wipeAll } from '../data/db';
import { sampleRoadmap } from '../data/sample';
import { allTags, hasTags } from '../domain/logic';
import { LIMITS, newRoadmap, type Roadmap } from '../domain/model';
import { checkSelection, mergeFiles, missingParts, resetProgress } from '../domain/transfer';
import { Dialog, Progress, Tags, download, report, slug } from './common';
import { StorageInfo } from './StorageInfo';

type Selection = ReturnType<typeof mergeFiles>;

export function Dashboard({ valid, damaged }: { valid: Roadmap[]; damaged: IndexableType[] }) {
  const [pending, setPending] = useState<(Selection & { previewed: (string | null)[] }) | null>(null);
  // Bumped whenever a preview is started or dismissed, so late async results can be ignored.
  const generation = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'copy' | 'replace'>('copy');
  const [reset, setReset] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const needle = query.trim().toLocaleLowerCase();
  const [picked, setPicked] = useState<string[]>([]);
  const tagList = allTags(valid);
  // A tag that no roadmap uses any more can't stay selected (pruned below, so it can't come back by itself).
  const active = picked.filter((p) => tagList.some((t) => t.toLowerCase() === p.toLowerCase()));
  useEffect(() => { if (active.length !== picked.length) setPicked(active); }, [active.length, picked.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = valid.filter((r) => hasTags(r, active) && `${r.title}\n${r.description}\n${r.tags.join(' ')}`.toLocaleLowerCase().includes(needle));

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const title = String(f.get('title')).trim();
    if (!title) return;
    const r = newRoadmap(title, String(f.get('description')));
    try { await saveRoadmap(r); form.reset(); setCreating(false); location.hash = `#/r/${r.id}`; } catch (err) { report(err); }
  }

  async function pick(files: File[]) {
    if (!files.length) return;
    const current = ++generation.current;
    try {
      checkSelection(files.map((file) => file.size));
      const read: { name: string; text: string }[] = [];
      for (const file of files) {
        if (file.size > LIMITS.fileBytes) throw new Error(`${file.name}: File is larger than 10 MB.`);
        read.push({ name: file.name, text: await file.text() });
      }
      const selection = mergeFiles(read);
      if (current !== generation.current) return; // a newer selection owns the dialog and its choices
      setReset(false);
      await preview(selection, current);
    } catch (err) { report(err); }
  }

  /** Always falls back to Copy, so Replace has to be chosen for the state being shown. */
  async function preview(selection: Selection, current: number) {
    const previewed = await snapshotMatches(selection.list);
    if (current !== generation.current) return;
    setMode('copy');
    setPending({ ...selection, previewed });
  }

  function dismiss() {
    generation.current++;
    setPending(null);
  }

  // What would actually be written, and which of it is too large to store.
  const chosen = pending ? (reset ? pending.list.map(resetProgress) : pending.list) : [];
  const fits = pending ? planImport(chosen, mode, pending.previewed) : [];
  const importable = fits.filter(Boolean).length;
  const incomplete = missingParts(pending?.backups ?? []);

  async function confirmImport() {
    const selection = pending!;
    const { previewed } = selection;
    const current = generation.current;
    try {
      await importRoadmaps(chosen.filter((_, i) => fits[i]), mode, previewed.filter((_, i) => fits[i]));
      if (current === generation.current) dismiss();
    } catch (err) {
      report(err);
      if (err instanceof LibraryChangedError && current === generation.current) await preview(selection, current).catch(report);
    }
  }

  const conflicts = pending?.previewed.filter((row) => row !== null).length ?? 0;

  return (
    <>
      <h1>Local Roadmaps</h1>
      <div className="dashboard">
        <aside className="controls">
          <div className="actions">
            <button className="primary" onClick={() => setCreating(true)}>Create new roadmap</button>
            <button onClick={() => fileInput.current!.click()}>Import JSON</button>
            <input ref={fileInput} type="file" accept=".json,application/json,.html,text/html" multiple hidden onChange={(e) => { void pick([...(e.target.files ?? [])]); e.target.value = ''; }} />
            <button disabled={!valid.length} onClick={() => download(valid, `roadmaps-backup-${new Date().toISOString().slice(0, 10)}.json`)}>Export all</button>
            {!valid.length && <button onClick={() => saveRoadmap(sampleRoadmap()).catch(report)}>Add sample</button>}
          </div>
          <hr />
          <input type="search" placeholder="Search roadmaps" aria-label="Search roadmaps" value={query} onChange={(e) => setQuery(e.target.value)} />
          {tagList.length > 0 && (
            <div className="tagfilter" role="group" aria-label="Filter by tag">
              {tagList.map((t) => {
                const on = active.some((p) => p.toLowerCase() === t.toLowerCase());
                return <button key={t} aria-pressed={on} onClick={() => setPicked(on ? active.filter((p) => p.toLowerCase() !== t.toLowerCase()) : [...active, t])}>{t}</button>;
              })}
              {active.length > 0 && <button className="clear" onClick={() => setPicked([])}>Clear</button>}
            </div>
          )}
          <hr />
          <StorageInfo onWipe={() => confirm('Erase ALL roadmaps from this browser? This cannot be undone.') && wipeAll().catch(report)} />
        </aside>

        <section aria-label="Roadmaps">
          {damaged.length > 0 && (
            <div className="card warn" role="alert">
              {damaged.length} stored roadmap(s) failed validation and are hidden.{' '}
              <button className="danger" onClick={() => confirm('Permanently remove the damaged entries?') && deleteDamaged(damaged).catch(report)}>Remove them</button>
            </div>
          )}
          <ul className="grid">
            {shown.map((r) => (
              <li key={r.id} className="card roadmap-card">
                <h2><a href={`#/r/${encodeURIComponent(r.id)}`}>{r.title}</a></h2>
                <p className="description">{r.description}</p>
                <Tags tags={r.tags} />
                <Progress roadmap={r} />
              </li>
            ))}
          </ul>
          {!valid.length && <p>No roadmaps yet. Create one, import a file, or add the sample.</p>}
          {valid.length > 0 && !shown.length && <p role="status">No roadmaps match{query.trim() ? ` “${query.trim()}”` : ''}{active.length ? ` with ${active.length > 1 ? 'all of those tags' : 'that tag'}` : ''}.</p>}
        </section>

        {pending && (
          <Dialog title="Import roadmaps" onClose={dismiss}>
            <ul>{pending.list.map((r, i) => <li key={i}>{r.title}{!fits[i] && (
              <span className="warn">
                {mode === 'replace' && pending.previewed[i] === UNCOMPARABLE
                  ? ' (stored version cannot be compared, will be skipped; use Keep both)'
                  : ' (too large, will be skipped)'}
              </span>
            )}</li>)}</ul>
            {incomplete.slice(0, 5).map((set, i) => (
              <p key={i} className="warn" role="alert">
                Split backup: missing part {set.listed.join(', ')}{set.count > set.listed.length && ` and ${set.count - set.listed.length} more`} of {set.total} from this selection. Select all parts together, or import the others afterwards.
              </p>
            ))}
            {incomplete.length > 5 && <p className="warn">{incomplete.length - 5} more split backups are also missing parts.</p>}
            {pending.omitted > 0 && (
              <p className="warn" role="alert">Incomplete backup: at least {pending.omitted} roadmap(s) were left out when it was exported.</p>
            )}
            {pending.duplicates > 0 && <p>{pending.duplicates} file(s) selected more than once will be read only once.</p>}
            <p>Only import files you trust, and check a link's address before opening it.</p>
            {conflicts > 0 && (
              <fieldset>
                <legend>{conflicts} already in your library</legend>
                <label><input type="radio" checked={mode === 'copy'} onChange={() => setMode('copy')} /> Keep both (import as copy)</label>
                <label><input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} /> Replace mine, including progress</label>
              </fieldset>
            )}
            <label><input type="checkbox" checked={reset} onChange={(e) => setReset(e.target.checked)} /> Reset progress</label>
            <p><button className="primary" disabled={!importable} onClick={confirmImport}>
              {importable === pending.list.length ? 'Import' : `Import ${importable} of ${pending.list.length}`}
            </button></p>
          </Dialog>
        )}

        {creating && (
          <Dialog title="New roadmap" onClose={() => setCreating(false)}>
            <form className="stack" onSubmit={create}>
              <input name="title" data-autofocus placeholder="Title" aria-label="Title" required maxLength={LIMITS.title} />
              <textarea name="description" rows={4} placeholder="Description (optional)" aria-label="Description" maxLength={LIMITS.text} />
              <button className="primary">Create</button>
            </form>
          </Dialog>
        )}
      </div>
    </>
  );
}
