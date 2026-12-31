import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { findItem } from '../domain/logic';
import { isHeader, type Roadmap, type RoadmapNode, type Status } from '../domain/model';
import { exportJson, parseBundle } from '../domain/transfer';
import { Linkified, Progress, Tags, saveFile, slug } from '../ui/common';
import { NodeCard } from '../ui/NodeCard';
import { ThemeToggle } from '../ui/ThemeToggle';
import { applyMarks, applyPending, fitMarks, forRoadmap, hasUniqueIds, marksKey, noPending, parseMarks, pendingMark, pendingReset, stringifyMarks, type Marks, type Pending } from './marks';
import { ViewPanel } from './ViewPanel';

/** The roadmap embedded in the page, checked like any imported file (but with its ids kept). */
function readEmbedded(): Roadmap {
  const text = document.getElementById('roadmap-data')?.textContent;
  if (!text) throw new Error('This page has no roadmap data.');
  const { roadmaps } = parseBundle(text, { keepIds: true });
  if (roadmaps.length !== 1 || !hasUniqueIds(roadmaps[0])) throw new Error('The roadmap data in this page is not valid.');
  return roadmaps[0];
}

const NO_MOVE = { up: false, down: false };
const noop = () => {};

/** The whole stored record (all copies of this roadmap on this site), or null when storage is blocked. */
function readStored(roadmap: Roadmap): Marks | null {
  try { return parseMarks(localStorage.getItem(marksKey(roadmap.id))); } catch { return null; }
}

export function ViewerApp({ source }: { source: string }) {
  const loaded = useMemo(() => { try { return { roadmap: readEmbedded() }; } catch (e) { return { error: (e as Error).message }; } }, []);
  if (!loaded.roadmap) return <main role="alert">{loaded.error}</main>;
  // The export fills these in on <html>: "snapshot" shows the author's progress, read-only, as of the date.
  const { mode, date } = document.documentElement.dataset;
  if (mode === 'snapshot') return <Snapshot base={loaded.roadmap} source={source} date={/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? date! : null} />;
  return <Viewer base={loaded.roadmap} source={source} />;
}

type PathProps = { roadmap: Roadmap; onOpen: (id: string) => void; onStatus?: (id: string, status: Status) => void };

/** The path of nodes with their notes and sub-nodes. Without `onStatus` the statuses can be seen but not changed. */
function Path({ roadmap, onOpen, onStatus }: PathProps) {
  const card = (i: RoadmapNode | RoadmapNode['children'][number], kind: 'parent' | 'sub') => (
    <NodeCard item={i} kind={kind} editing={false} onOpen={() => onOpen(i.id)} onStatus={(s) => onStatus?.(i.id, s)}
      onAdd={noop} move={NO_MOVE} onMove={noop} readOnly={!onStatus} />
  );
  return (
    <ol className="path">
      {roadmap.nodes.map((n) => (
        <li key={n.id} data-node-id={n.id}>
          {n.note && !isHeader(n) && (
            <div className="rnote">
              <button className="note" title={n.note} onClick={() => onOpen(n.id)}><span className="name">{n.note}</span></button>
            </div>
          )}
          <div className="rnode">{card(n, 'parent')}</div>
          {n.children.length > 0 && (
            <ul className="rsubs" style={{ '--cols': n.cols ?? 1 } as CSSProperties}>
              {n.children.map((c) => <li key={c.id}>{card(c, 'sub')}</li>)}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

/** A page exported with the author's progress: nothing to change, nothing stored. */
function Snapshot({ base, source, date }: { base: Roadmap; source: string; date: string | null }) {
  const [selected, setSelected] = useState<string | null>(null);
  const item = selected ? findItem(base, selected) : undefined;
  const node = item && base.nodes.find((n) => n.id === item.id);
  const name = slug(base.title);
  return (
    <main>
      <ThemeToggle persist={false} />
      <div className="toolbar">
        <button onClick={() => saveFile(exportJson([base]), `${name}.roadmap.json`)}>Download JSON</button>
        <button onClick={() => saveFile(source, `${name}.progress.html`, 'text/html')}>Download HTML</button>
      </div>
      <h1>{base.title}</h1>
      <p><Linkified text={base.description} /></p>
      <Tags tags={base.tags} />
      <Progress roadmap={base} />
      <p><small>{date ? `Progress as of ${date}. ` : ''}Read-only snapshot: it does not update by itself.</small></p>
      <Path roadmap={base} onOpen={setSelected} />
      {!base.nodes.length && <p>This roadmap is empty.</p>}
      {item && <ViewPanel key={item.id} item={item} node={node ?? null} onClose={() => setSelected(null)} onOpen={setSelected} />}
    </main>
  );
}

function Viewer({ base, source }: { base: Roadmap; source: string }) {
  const [stored] = useState(() => readStored(base));
  const [marks, setMarks] = useState<Marks>(() => forRoadmap(stored ?? new Map(), base)); // this page's items only
  const [saveFailed, setSaveFailed] = useState(stored === null);
  const [selected, setSelected] = useState<string | null>(null);
  const roadmap = useMemo(() => applyMarks(base, marks), [base, marks]);
  const key = marksKey(base.id);

  // Changes made here that could not be saved yet (the latest status per item, after an optional reset). They are put on
  // top of whatever is stored, until a save works, so a failed write does not lose them on the next change, storage
  // event or download.
  const unsaved = useRef<Pending>(noPending());
  const withUnsaved = (stored: Marks) => applyPending(stored, unsaved.current, base);

  // Another tab of the same page changed the progress.
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === key || e.key === null) setMarks(forRoadmap(withUnsaved(readStored(base) ?? new Map()), base));
    };
    addEventListener('storage', on);
    return () => removeEventListener('storage', on);
  }, [base, key]);

  // The change is applied to the record as it is stored RIGHT NOW, not to this page's copy of it: other tabs, and
  // marks of other revisions of the roadmap, are kept. If storage is blocked, the change lives in this page only.
  function change(edit: (pending: Pending) => Pending) {
    unsaved.current = edit(unsaved.current);
    const next = fitMarks(withUnsaved(readStored(base) ?? marks), base);
    setMarks(forRoadmap(next, base));
    try {
      if (next.size) localStorage.setItem(key, stringifyMarks(next)); else localStorage.removeItem(key);
      unsaved.current = noPending();
      setSaveFailed(false);
    } catch { setSaveFailed(true); } // keeps working for this visit only, and tries again with the next change
  }
  const setStatus = (id: string, status: Status) => change((pending) => pendingMark(pending, id, status));

  const item = selected ? findItem(roadmap, selected) : undefined;
  const node = item && roadmap.nodes.find((n) => n.id === item.id);
  return (
    <main>
      <ThemeToggle />
      <div className="toolbar">
        {/* The JSON includes this visitor's progress; the page itself is the original, shared one. */}
        {/* Not the editor's backup export: that needs crypto.randomUUID(), which plain-HTTP sites don't have. */}
        <button onClick={() => saveFile(exportJson([roadmap]), `${slug(roadmap.title)}.roadmap.json`)}>Download JSON</button>
        <button onClick={() => saveFile(source, `${slug(roadmap.title)}.roadmap.html`, 'text/html')}>Download HTML</button>
        {marks.size > 0 && <button className="end" onClick={() => { if (confirm('Reset your progress on this roadmap?')) change(() => pendingReset()); }}>Reset my progress</button>}
      </div>
      <h1>{roadmap.title}</h1>
      <p><Linkified text={roadmap.description} /></p>
      <Tags tags={roadmap.tags} />
      <Progress roadmap={roadmap} />
      <p><small>
        {saveFailed ? 'This browser is blocking storage, so your progress will not be kept after you leave this page.' : 'Read-only copy. Your progress is saved only in this browser.'}
      </small></p>

      <Path roadmap={roadmap} onOpen={setSelected} onStatus={setStatus} />
      {!roadmap.nodes.length && <p>This roadmap is empty.</p>}

      {item && <ViewPanel key={item.id} item={item} node={node ?? null} onClose={() => setSelected(null)} onOpen={setSelected} onStatus={(s) => setStatus(item.id, s)} />}
    </main>
  );
}
