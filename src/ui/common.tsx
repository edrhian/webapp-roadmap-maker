import { useEffect, useRef, type ReactNode } from 'react';
import { progress } from '../domain/logic';
import type { Roadmap } from '../domain/model';
import { exportParts } from '../domain/transfer';

export function Progress({ roadmap }: { roadmap: Roadmap }) {
  const p = progress(roadmap);
  const label = p.total === 0 ? 'No nodes yet' : p.percent === null ? 'All skipped' : `${p.percent}%`;
  return (
    <div className="progress">
      <progress max={100} value={p.percent ?? 0} aria-label="Completion" />
      <strong>{label}</strong>
      <small>{p.done} done · {p.skipped} skipped · {p.left} left</small>
    </div>
  );
}

/** Native modal dialog: focus trapping and Escape come from the browser. */
export function Dialog({ title, onClose, children, side }: { title: string; onClose: () => void; children: ReactNode; side?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} className={side ? 'side' : ''} aria-label={title} onClose={onClose}>
      <header><h2>{title}</h2><button onClick={onClose}>Close</button></header>
      {children}
    </dialog>
  );
}

export function download(roadmaps: Roadmap[], name: string) {
  let result: ReturnType<typeof exportParts>;
  try {
    result = exportParts(roadmaps); // never hand out a file that could not be restored
  } catch (e) {
    alert(`Export cancelled: the file could not be imported back. ${(e as Error).message}`);
    return;
  }
  const { parts, omitted } = result;
  if (omitted.length) {
    const titles = omitted.map((r) => `• ${r.title}`).join('\n');
    const problem = `Too large to restore from a backup (10 MB limit):\n${titles}`;
    if (!parts.length) return alert(`Nothing was exported. ${problem}`);
    if (!confirm(`${problem}\n\nDownload an INCOMPLETE backup without ${omitted.length === 1 ? 'it' : 'them'}?`)) return;
    name = name.replace(/\.json$/, '-incomplete.json');
  }
  parts.forEach((json, i) => {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = parts.length === 1 ? name : name.replace(/\.json$/, `-part${i + 1}of${parts.length}.json`);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  if (parts.length > 1) alert(`The backup was split into ${parts.length} files. Allow multiple downloads if asked and check that all arrived. To restore, select them all in "Import JSON".`);
}

export const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'roadmap';

export const report = (e: unknown) => alert(e instanceof Error ? e.message : String(e));
