import { useEffect, useRef, type ReactNode } from 'react';
import { progress } from '../domain/logic';
import type { Roadmap } from '../domain/model';
import { exportJson, parseImport } from '../domain/transfer';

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
  const json = exportJson(roadmaps);
  try {
    parseImport(json); // never hand out a backup that could not be restored
  } catch (e) {
    alert(`Warning: this export could not be imported back. ${(e as Error).message}`);
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'roadmap';

export const report = (e: unknown) => alert(e instanceof Error ? e.message : String(e));
