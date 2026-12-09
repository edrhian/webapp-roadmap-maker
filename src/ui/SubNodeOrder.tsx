import { useEffect, useRef, useState } from 'react';
import { reorderSubNodes } from '../domain/logic';
import type { Roadmap, RoadmapNode } from '../domain/model';

/** The node's sub-nodes in their current order; drag the 6-dot handle (or use ↑ ↓ on it) to reorder them. */
export function SubNodeOrder({ node, edit, disabled }: {
  node: RoadmapNode;
  edit: (fn: (r: Roadmap) => Roadmap) => Promise<boolean>;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState<string[] | null>(null); // the order shown while dragging or saving
  const rows = useRef(new Map<string, HTMLLIElement>());
  const drag = useRef<{ id: string; pointer: number } | null>(null);
  const ids = node.children.map((c) => c.id);
  const shown = draft ?? ids;
  useEffect(() => setDraft(null), [node]); // the saved order has arrived (or the node changed elsewhere)

  const save = (childId: string, to: number, seen: string[]) =>
    void edit((r) => reorderSubNodes(r, node.id, childId, to, seen)).then((ok) => { if (!ok) setDraft(null); });

  /** Where `id` would land if dropped at vertical position y: after every other row whose middle is above y. */
  function targetIndex(id: string, y: number) {
    let n = 0;
    for (const other of ids) {
      if (other === id) continue;
      const box = rows.current.get(other)?.getBoundingClientRect();
      if (box && box.top + box.height / 2 < y) n++;
    }
    return n;
  }
  const withAt = (id: string, to: number) => { const rest = ids.filter((x) => x !== id); rest.splice(to, 0, id); return rest; };

  // Window listeners, not pointer capture: reordering the rows moves the handle in the DOM, which would drop a capture.
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  function down(id: string, e: React.PointerEvent<HTMLButtonElement>) {
    if (disabled || draft || drag.current || e.button !== 0) return;
    const pointer = e.pointerId;
    drag.current = { id, pointer };
    const end = () => {
      drag.current = null;
      stop.current = null;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
    };
    const move = (ev: PointerEvent) => { if (ev.pointerId === pointer) setDraft(withAt(id, targetIndex(id, ev.clientY))); };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      end();
      const to = targetIndex(id, ev.clientY);
      if (to === ids.indexOf(id)) setDraft(null); else { setDraft(withAt(id, to)); save(id, to, ids); }
    };
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === pointer) { end(); setDraft(null); } };
    stop.current = () => { end(); setDraft(null); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
  }
  function key(id: string, e: React.KeyboardEvent) {
    const i = ids.indexOf(id);
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1;
    if (disabled || draft || to < 0 || to >= ids.length) return;
    e.preventDefault();
    setDraft(withAt(id, to));
    save(id, to, ids);
  }

  const byId = new Map(node.children.map((c) => [c.id, c]));
  return (
    <fieldset className="order">
      <legend>Sub-node order</legend>
      <ol>
        {shown.map((id) => {
          const c = byId.get(id);
          if (!c) return null;
          return (
            <li key={id} ref={(el) => { if (el) rows.current.set(id, el); else rows.current.delete(id); }} className={drag.current?.id === id ? 'dragging' : undefined}>
              <button type="button" className="grip" disabled={disabled}
                aria-label={`Reorder ${c.title}: drag, or press the up or down arrow key`}
                onPointerDown={(e) => down(id, e)}
                onKeyDown={(e) => key(id, e)} />
              <span className="name">{c.title}</span>
            </li>
          );
        })}
      </ol>
    </fieldset>
  );
}
