import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { findItem } from '../domain/logic';
import { isHeader, type Roadmap, type RoadmapNode, type Status } from '../domain/model';
import { exportJson, parseBundle } from '../domain/transfer';
import { Progress, Tags, saveFile, download, slug } from '../ui/common';
import { NodeCard } from '../ui/NodeCard';
import { ThemeToggle } from '../ui/ThemeToggle';
import { applyMarks, hasUniqueIds, marksKey, parseMarks, setMark, stringifyMarks, type Marks } from './marks';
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

function readStored(roadmap: Roadmap): Marks | null {
  try { return parseMarks(localStorage.getItem(marksKey(roadmap.id)), roadmap); } catch { return null; } // null: storage blocked
}

export function ViewerApp({ source }: { source: string }) {
  const loaded = useMemo(() => { try { return { roadmap: readEmbedded() }; } catch (e) { return { error: (e as Error).message }; } }, []);
  if (!loaded.roadmap) return <main role="alert">{loaded.error}</main>;
  return <Viewer base={loaded.roadmap} source={source} />;
}

function Viewer({ base, source }: { base: Roadmap; source: string }) {
  const [stored] = useState(() => readStored(base));
  const [marks, setMarks] = useState<Marks>(stored ?? new Map());
  const [saveFailed, setSaveFailed] = useState(stored === null);
  const [selected, setSelected] = useState<string | null>(null);
  const roadmap = useMemo(() => applyMarks(base, marks), [base, marks]);
  const key = marksKey(base.id);

  // Another tab of the same page changed the progress.
  useEffect(() => {
    const on = (e: StorageEvent) => { if (e.key === key || e.key === null) setMarks(readStored(base) ?? new Map()); };
    addEventListener('storage', on);
    return () => removeEventListener('storage', on);
  }, [base, key]);

  function change(next: Marks) {
    setMarks(next);
    try {
      if (next.size) localStorage.setItem(key, stringifyMarks(next)); else localStorage.removeItem(key);
      setSaveFailed(false);
    } catch { setSaveFailed(true); } // keeps working for this visit only
  }
  const setStatus = (id: string, status: Status) => change(setMark(marks, id, status));

  const item = selected ? findItem(roadmap, selected) : undefined;
  const node = item && roadmap.nodes.find((n) => n.id === item.id);
  const card = (i: RoadmapNode | RoadmapNode['children'][number], kind: 'parent' | 'sub') => (
    <NodeCard item={i} kind={kind} editing={false} onOpen={() => setSelected(i.id)} onStatus={(s) => setStatus(i.id, s)}
      onAdd={noop} move={NO_MOVE} onMove={noop} />
  );

  return (
    <main>
      <ThemeToggle />
      <div className="toolbar">
        {/* The JSON includes this visitor's progress; the page itself is the original, shared one. */}
        <button onClick={() => download([roadmap], `${slug(roadmap.title)}.roadmap.json`)}>Download JSON</button>
        <button onClick={() => saveFile(source, `${slug(roadmap.title)}.roadmap.html`, 'text/html')}>Download HTML</button>
        {marks.size > 0 && <button className="end" onClick={() => { if (confirm('Reset your progress on this roadmap?')) change(new Map()); }}>Reset my progress</button>}
      </div>
      <h1>{roadmap.title}</h1>
      <p>{roadmap.description}</p>
      <Tags tags={roadmap.tags} />
      <Progress roadmap={roadmap} />
      <p><small>
        {saveFailed ? 'This browser is blocking storage, so your progress will not be kept after you leave this page.' : 'Read-only copy. Your progress is saved only in this browser.'}
      </small></p>

      <ol className="path">
        {roadmap.nodes.map((n) => (
          <li key={n.id} data-node-id={n.id}>
            {n.note && !isHeader(n) && (
              <div className="rnote">
                <button className="note" title={n.note} onClick={() => setSelected(n.id)}><span className="name">{n.note}</span></button>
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
      {!roadmap.nodes.length && <p>This roadmap is empty.</p>}

      {item && <ViewPanel key={item.id} item={item} node={node ?? null} onClose={() => setSelected(null)} onOpen={setSelected} onStatus={(s) => setStatus(item.id, s)} />}
    </main>
  );
}
