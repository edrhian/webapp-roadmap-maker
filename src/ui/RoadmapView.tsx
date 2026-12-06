import { useRef, useState, type FormEvent } from 'react';
import { editRoadmap } from '../data/db';
import { findItem } from '../domain/logic';
import { LIMITS, newItem, type Item, type Roadmap } from '../domain/model';
import { Progress, download, report, slug } from './common';
import { ItemPanel } from './ItemPanel';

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

const MARK = { unstarted: '', done: '✓ ', skipped: '↷ ' };

export function RoadmapView({ roadmap }: { roadmap: Roadmap }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  /** Resolves to whether the change was saved; failures are reported here. */
  const edit = (fn: (r: Roadmap) => Roadmap) =>
    editRoadmap(roadmap.id, fn).then(() => true, (e) => { report(e); return false; });
  const item = selected ? findItem(roadmap, selected) : undefined;

  const box = (i: Item, kind: 'parent' | 'sub') => (
    <button className={`node ${kind} ${i.status}`} onClick={() => setSelected(i.id)}>
      <span aria-hidden>{MARK[i.status]}</span><span className="name">{i.title}</span>
      <span className="sr"> ({i.status})</span>
    </button>
  );

  return (
    <>
      <div className="toolbar">
        <a className="button" href="#/">← All roadmaps</a>
        <button onClick={() => setEditing(!editing)} aria-pressed={editing}>{editing ? 'Finish editing' : 'Edit roadmap'}</button>
        <button onClick={() => download([roadmap], `${slug(roadmap.title)}.roadmap.json`)}>Export</button>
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
          <li key={n.id}>
            <div className="trunk">{box(n, 'parent')}</div>
            <div className="branches">
              {n.children.length > 0 && <ul>{n.children.map((c) => <li key={c.id}>{box(c, 'sub')}</li>)}</ul>}
              {editing && n.children.length < LIMITS.children && (
                <AddForm label={`Sub-node under ${n.title}`} onAdd={(t) => edit((r) => ({
                  ...r, nodes: r.nodes.map((x) => (x.id === n.id ? { ...x, children: [...x.children, { ...newItem(t), children: [] }] } : x)),
                }))} />
              )}
            </div>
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
