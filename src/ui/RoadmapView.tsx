import { useEffect, useRef, useState } from 'react';
import { deleteRoadmap, editRoadmap } from '../data/db';
import { addNodeAfter, addSubNode, canMove, findItem, moveItem, parseTags, updateItem } from '../domain/logic';
import { LIMITS, isHeader, newHeader, newItem, type Item, type Roadmap, type Status } from '../domain/model';
import { renderViewerHtml, type PageMode } from '../domain/viewerExport';
import { Dialog, Linkified, Progress, SaveStatus, Tags, download, report, saveFile, slug, type SaveState } from './common';
import { ItemPanel } from './ItemPanel';
import { NodeCard, type AddKind } from './NodeCard';

type ExportKind = 'json' | PageMode;
const EXPORTS: { kind: ExportKind; name: string; about: string }[] = [
  { kind: 'json', name: 'Backup file (.json)', about: 'Everything in this roadmap, including your progress, to import again in this app or keep as a backup.' },
  { kind: 'share', name: 'Web page to share (.html)', about: 'A read-only page that works without this app. Visitors mark their own progress; yours is not included.' },
  { kind: 'snapshot', name: 'Progress page (.html)', about: 'A read-only page showing your progress as it is now, for example to show how a project is going.' },
];

export function RoadmapView({ roadmap }: { roadmap: Roadmap }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [exporting, setExporting] = useState(false); // the export dialog
  const [exportKind, setExportKind] = useState<ExportKind>('json');
  const [justAdded, setJustAdded] = useState<string | null>(null); // opens its panel ready for naming
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const running = useRef(0); // saves in progress; the result is shown when the last one settles
  const failed = useRef(false);
  const hide = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(hide.current), []);
  /** Resolves to whether the change was saved; failures are reported here. */
  async function edit(fn: (r: Roadmap) => Roadmap) {
    clearTimeout(hide.current);
    if (running.current++ === 0) failed.current = false;
    setSaveState('saving');
    const ok = await editRoadmap(roadmap.id, fn).then(() => true, (e) => { report(e); return false; });
    if (!ok) failed.current = true;
    if (--running.current === 0) {
      setSaveState(failed.current ? 'error' : 'saved');
      hide.current = window.setTimeout(() => setSaveState('idle'), failed.current ? 8000 : 2500);
    }
    return ok;
  }
  const item = selected ? findItem(roadmap, selected) : undefined;
  // Closing or reopening the form drops abandoned tag input, so it can't be saved later by accident.
  useEffect(() => { tagsSaved.current = tagEdits.current; }, [editing]);

  const adding = useRef(false);
  // Tag edits are versioned: every keystroke raises `tagEdits`; a save records the version it saw in
  // `tagsSaved`. The tags are written only while tagEdits > tagsSaved, so edits typed during a save stay pending.
  const tagEdits = useRef(0);
  const tagsSaved = useRef(0);
  /** Adds next to `targetId`, then opens the new item in the side panel to be named. One add at a time. */
  async function add(kind: AddKind, targetId: string): Promise<boolean> {
    if (adding.current) return false;
    adding.current = true;
    try {
      const fresh = kind === 'header' ? newHeader('New header') : newItem(kind === 'node' ? 'New node' : 'New sub-node');
      const saved = await edit((r) => (kind === 'sub' ? addSubNode(r, targetId, { ...fresh, children: [] }) : addNodeAfter(r, targetId, fresh)));
      if (saved) { setJustAdded(fresh.id); setSelected(fresh.id); }
      return saved;
    } finally {
      adding.current = false;
    }
  }

  const card = (i: Item, kind: 'parent' | 'sub') => (
    <NodeCard item={i} kind={kind} editing={editing}
      onOpen={() => { if (!adding.current) setSelected(i.id); }} onAdd={(k) => void add(k, i.id)}
      move={canMove(roadmap, i.id)} onMove={(by) => void edit((r) => moveItem(r, i.id, by))}
      onStatus={(status: Status) => void edit((r) => updateItem(r, i.id, { status }))} />
  );

  /** A read-only page of this roadmap that works anywhere (a web site, a file), without this app. */
  async function exportPage(mode: PageMode) {
    try {
      const { default: template } = await import('virtual:viewer-template'); // loaded only when needed
      saveFile(renderViewerHtml(template, roadmap, mode), `${slug(roadmap.title)}.${mode === 'snapshot' ? 'progress' : 'roadmap'}.html`, 'text/html');
    } catch (e) { report(e); }
  }

  function remove() {
    if (!confirm(`Delete "${roadmap.title}" and its progress?`)) return;
    location.hash = '#/';
    deleteRoadmap(roadmap.id).catch(report);
  }

  return (
    <>
      <div className="toolbar">
        <a className="button" href="#/">← All roadmaps</a>
        <button onClick={() => setEditing(!editing)} aria-pressed={editing}>{editing ? 'Change to view mode' : 'Change to edit mode'}</button>
        <button onClick={() => setExporting(true)}>Export…</button>
        <SaveStatus state={saveState} />
        <button className="danger end" onClick={remove}>Delete roadmap</button>
      </div>
      {editing ? (
        <form className="card stack" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          // Tags are only written when the field was edited, so a title-only save can't undo tags changed in another tab.
          const seen = tagEdits.current;
          const rawTags = seen > tagsSaved.current ? String(f.get('tags')) : null;
          void edit((r) => ({ ...r, title: String(f.get('title')), description: String(f.get('description')), ...(rawTags !== null ? { tags: parseTags(rawTags) } : {}) })).then((ok) => { if (ok) tagsSaved.current = Math.max(tagsSaved.current, seen); });
        }}>
          <input name="title" aria-label="Roadmap title" defaultValue={roadmap.title} required maxLength={LIMITS.title} />
          <textarea name="description" aria-label="Roadmap description" defaultValue={roadmap.description} maxLength={LIMITS.text} />
          <input name="tags" aria-label="Tags (comma-separated)" placeholder="Tags, comma-separated (up to 10)" onChange={() => { tagEdits.current += 1; }} defaultValue={roadmap.tags.join(', ')} />
          <button className="save">Save title, description and tags</button>
        </form>
      ) : (<><h1>{roadmap.title}</h1><p><Linkified text={roadmap.description} /></p><Tags tags={roadmap.tags} /></>)}
      <Progress roadmap={roadmap} />

      <ol className="path">
        {roadmap.nodes.map((n) => (
          <li key={n.id} data-node-id={n.id}>
            {n.note && !isHeader(n) && (
              <div className="rnote">
                <button className="note" title={n.note} onClick={() => { if (!adding.current) setSelected(n.id); }}>
                  <span className="name">{n.note}</span>
                </button>
              </div>
            )}
            <div className="rnode">{card(n, 'parent')}</div>
            {n.children.length > 0 && (
              <ul className="rsubs" style={{ '--cols': n.cols ?? 1 } as React.CSSProperties}>
                {n.children.map((c) => <li key={c.id}>{card(c, 'sub')}</li>)}
              </ul>
            )}
          </li>
        ))}
      </ol>
      {editing && !roadmap.nodes.length && (
        <p><button className="primary" onClick={() => void add('node', '')}>+ Add node</button></p>
      )}
      {!roadmap.nodes.length && !editing && <p>This roadmap is empty. Choose “Change to edit mode”, then “+ Add node”.</p>}

      {exporting && (
        <Dialog title="Export roadmap" onClose={() => setExporting(false)}>
          <form onSubmit={(e) => {
            e.preventDefault();
            setExporting(false);
            if (exportKind === 'json') download([roadmap], `${slug(roadmap.title)}.roadmap.json`);
            else void exportPage(exportKind);
          }}>
            <fieldset className="exportopts">
              <legend className="sr">Export type</legend>
              {EXPORTS.map((o) => (
                <label key={o.kind}>
                  <input type="radio" name="export" checked={exportKind === o.kind} onChange={() => setExportKind(o.kind)} />
                  <strong>{o.name}</strong>
                  <small>{o.about}</small>
                </label>
              ))}
            </fieldset>
            <button className="save">Export</button>
          </form>
        </Dialog>
      )}

      {item && (
        <ItemPanel key={item.id} item={item} edit={edit} onClose={() => setSelected(null)} onOpen={setSelected}
          roadmapEditing={editing} startEditing={justAdded === item.id}
          kind={roadmap.nodes.some((n) => n.id === item.id) ? 'parent' : 'sub'}
          onAdd={(k) => add(k, item.id)} move={canMove(roadmap, item.id)} saveState={saveState} />
      )}
    </>
  );
}
