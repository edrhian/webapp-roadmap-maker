import { Fragment, useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { progress } from '../domain/logic';
import { safeUrl, type Roadmap } from '../domain/model';
import { exportParts, rawJson } from '../domain/transfer';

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

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';
const SAVE_TEXT: Record<SaveState, string> = { idle: '', saving: 'Saving…', saved: 'Saved ✓', error: 'Not saved' };

/** What happened to the latest change. Always in the page (empty when idle), so screen readers announce updates. */
export function SaveStatus({ state }: { state: SaveState }) {
  return <span role="status" className={`savestate ${state}`}>{SAVE_TEXT[state]}</span>;
}

/** Native modal dialog: focus trapping and Escape come from the browser. */
type DialogProps = { title: string; heading?: ReactNode; aside?: ReactNode; onClose: () => void; onDismiss?: () => void; children: ReactNode; side?: boolean };

/** `side` dialogs also close on a click outside. `onDismiss` lets the owner confirm before closing. */
export function Dialog({ title, heading, aside, onClose, onDismiss = onClose, children, side }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current!.open) ref.current!.showModal();
    ref.current!.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, []);
  const pressedOutside = useRef(false);
  // Backdrop clicks target the dialog element itself, so compare against its box.
  const outside = (e: MouseEvent) => {
    const box = ref.current!.getBoundingClientRect();
    return e.target === ref.current && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom);
  };
  return (
    <dialog ref={ref} className={side ? 'side' : ''} aria-label={title} onClose={onClose}
      onCancel={(e) => { e.preventDefault(); onDismiss(); }}
      // Both press and release must be outside, so a text selection dragged out doesn't close it.
      onPointerDown={(e) => { pressedOutside.current = outside(e); }}
      onClick={(e) => { if (side && pressedOutside.current && outside(e)) onDismiss(); }}>
      <header>{heading ?? <h2>{title}</h2>}{aside}<button onClick={onDismiss}>Close</button></header>
      {children}
    </dialog>
  );
}

export function saveFile(text: string, name: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function download(roadmaps: Roadmap[], name: string) {
  let result: ReturnType<typeof exportParts>;
  try {
    result = exportParts(roadmaps); // never hand out a backup that could not be restored
  } catch (e) {
    alert(`Export cancelled: the file could not be imported back. ${(e as Error).message}`);
    return;
  }
  const { parts, omitted } = result;
  const suffixed = (suffix: string) => name.replace(/\.json$/, `${suffix}.json`);
  if (omitted.length) {
    const titles = omitted.map((r) => `• ${r.title}`).join('\n');
    const them = omitted.length === 1 ? 'it' : 'them';
    if (confirm(`Too large to restore from a backup (10 MB limit):\n${titles}\n\nSave a raw copy of ${them}? It keeps the data, but this app CANNOT import it.`)) {
      saveFile(rawJson(omitted), suffixed('-raw-not-importable'));
    }
    if (!parts.length || !confirm(`Download an INCOMPLETE backup of the other roadmaps, without ${them}?`)) return;
    name = suffixed('-incomplete');
  }
  parts.forEach((json, i) => saveFile(json, parts.length === 1 ? name : suffixed(`-part${i + 1}of${parts.length}`)));
  if (parts.length > 1) alert(`The backup was split into ${parts.length} files. Allow multiple downloads if asked and check that all arrived. To restore, select them all in "Import JSON".`);
}

export const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'roadmap';

export const report = (e: unknown) => alert(e instanceof Error ? e.message : String(e));

/** Plain-text chips; React escapes the content. */
export function Tags({ tags }: { tags: string[] }) {
  return tags.length ? <ul className="tags" aria-label="Tags">{tags.map((t) => <li key={t}>{t}</li>)}</ul> : null;
}

export function ExternalLink({ href, children }: { href?: string; children?: ReactNode }) {
  const url = href && safeUrl(href);
  if (!url) return <span>{children}</span>;
  // The real destination is always visible, so a friendly label can't disguise it.
  return <><a href={url} target="_blank" rel="noopener noreferrer">{children}</a> <small className="host">({new URL(url).host})</small></>;
}

/** Plain text in which http(s) addresses are links (shown with their host, like all links here). */
export function Linkified({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s<>"]+)/g).map((part, i) => {
    if (i % 2 === 0) return part;
    const trail = /[.,;:!?)\]]+$/.exec(part)?.[0] ?? ''; // punctuation after the address isn't part of it
    const url = part.slice(0, part.length - trail.length);
    return <Fragment key={i}><ExternalLink href={url}>{url}</ExternalLink>{trail}</Fragment>;
  })}</>;
}
