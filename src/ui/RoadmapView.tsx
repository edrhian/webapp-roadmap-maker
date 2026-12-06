import { useRef, useState, type FormEvent } from 'react';
import { deleteRoadmap, editRoadmap } from '../data/db';
import { findItem, updateItem } from '../domain/logic';
import { LIMITS, newItem, type Item, type Roadmap, type Status } from '../domain/model';
import { Progress, download, report, slug } from './common';
import { ItemPanel } from './ItemPanel';
import { NodeCard } from './NodeCard';

export function AddForm({ label, onAdd }: { label: string; onAdd: (title: string) => Promise<boolean> }) {
  const saving = useRef(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const title = String(new FormData(form).get('title')).trim();
    if (!title || saving.current) return;
    saving.current = true;
    const input = form.elements.namedItem('title') as HTMLInputElement;
    // Don't clear a newer draft typed while this one was being saved.
    if ((await onAdd(title)) && input.value.trim() === title) form.reset();
    saving.current = false;
  }
  return (
    <form className="row add" onSubmit={submit}>
      <input name="title" placeholder={label} aria-label={label} maxLength={LIMITS.title} />
      <button>Add</button>
    </form>
  );
}

export function RoadmapView({ roadmap }: { roadmap: Roadmap }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  /** Resolves to whether the change was saved; failures are reported here. */
  const edit = (fn: (r: Roadmap) => Roadmap) =>
    editRoadmap(roadmap.id, fn).then(() => true, (e) => { report(e); return false; });
  const item = selected ? findItem(roadmap, selected) : undefined;

  const card = (i: Item, kind: 'parent' | 'sub') => (
    <NodeCard item={i} kind={kind} onOpen={() => setSelected(i.id)}
      onStatus={(status: Status) => void edit((r) => updateItem(r, i.id, { status }))} />
  );

  function remove() {
    if (!confirm(`Delete "${roadmap.title}" and its progress?`)) return;
    location.hash = '#/';
    deleteRoadmap(roadmap.id).catch(report);
  }

  return (
    <>
      <div className="toolbar">
        <a className="button" href="#/">← All roadmaps</a>
        <button onClick={() => setEditing(!editing)} aria-pressed={editing}>{editing ? 'Finish editing' : 'Edit roadmap'}</button>
        <button onClick={() => download([roadmap], `${slug(roadmap.title)}.roadmap.json`)}>Export</button>
        <button className="danger end" onClick={remove}>Delete roadmap</button>
      </div>
      {editing ? (
        <form className="card stack" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void edit((r) => ({ ...r, title: String(f.get('title')), description: String(f.get('description')) }));
        }}>
          <input name="title" aria-label="Roadmap title" defaultValue={roadmap.title} required maxLength={LIMITS.title} />
          <textarea name="description" aria-label="Roadmap description" defaultValue={roadmap.description} maxLength={LIMITS.text} />
          <button>Save title and description</button>
        </form>
      ) : (<><h1>{roadmap.title}</h1><p>{roadmap.description}</p></>)}
      <Progress roadmap={roadmap} />

      <ol className="path">
        {roadmap.nodes.map((n) => (
          <li key={n.id} className={n.children.length ? 'has-children' : ''}>
            <div className="trunk">
              <span className="link" aria-hidden />
              {card(n, 'parent')}
              <span className="link out" aria-hidden />
            </div>
            <div className="branches">
              {n.children.length > 0 && <ul>{n.children.map((c) => <li key={c.id}>{card(c, 'sub')}</li>)}</ul>}
            </div>
            {editing && n.children.length < LIMITS.children && (
              <div className="add-sub">
                <AddForm label={`Sub-node under ${n.title}`} onAdd={(t) => edit((r) => ({
                  ...r, nodes: r.nodes.map((x) => (x.id === n.id ? { ...x, children: [...x.children, { ...newItem(t), children: [] }] } : x)),
                }))} />
              </div>
            )}
          </li>
        ))}
      </ol>
      {editing && roadmap.nodes.length < LIMITS.nodes && (
        <AddForm label="New node on the path" onAdd={(t) => edit((r) => ({ ...r, nodes: [...r.nodes, newItem(t)] }))} />
      )}
      {!roadmap.nodes.length && !editing && <p>This roadmap is empty. Choose “Edit roadmap” to add nodes.</p>}

      {item && <ItemPanel key={item.id} item={item} edit={edit} onClose={() => setSelected(null)} />}
    </>
  );
}
