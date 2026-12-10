import { useEffect, useRef, useState } from 'react';

/**
 * Drag-to-reorder for a list of ids: a 6-dot handle per row, moved with the pointer or the ↑ ↓ keys.
 * `save(id, to, seen)` stores the move; `seen` is the order the user was looking at. While a move is pending the
 * list shows the new order; it goes back to the stored order when `resetKey` changes or a save fails.
 */
export function useReorder(ids: string[], save: (id: string, to: number, seen: string[]) => Promise<boolean>, disabled: boolean, resetKey: unknown) {
  const [draft, setDraft] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  const active = useRef<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => setDraft(null), [resetKey]); // the saved order has arrived (or the data changed elsewhere)
  useEffect(() => () => stop.current?.(), []);

  const commit = (id: string, to: number, seen: string[]) =>
    void save(id, to, seen).then((ok) => { if (!ok) setDraft(null); });
  const withAt = (id: string, to: number) => { const rest = ids.filter((x) => x !== id); rest.splice(to, 0, id); return rest; };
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

  // Window listeners, not pointer capture: reordering the rows moves the handle in the DOM, which would drop a capture.
  function down(id: string, e: React.PointerEvent<HTMLButtonElement>) {
    if (disabled || draft || active.current || e.button !== 0) return;
    const pointer = e.pointerId;
    active.current = id;
    setDragging(id);
    const end = () => {
      active.current = null; stop.current = null; setDragging(null);
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel);
    };
    const move = (ev: PointerEvent) => { if (ev.pointerId === pointer) setDraft(withAt(id, targetIndex(id, ev.clientY))); };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      end();
      const to = targetIndex(id, ev.clientY);
      if (to === ids.indexOf(id)) setDraft(null); else { setDraft(withAt(id, to)); commit(id, to, ids); }
    };
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === pointer) { end(); setDraft(null); } };
    stop.current = () => { end(); setDraft(null); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
  }
  function key(id: string, e: React.KeyboardEvent) {
    const i = ids.indexOf(id);
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1;
    if (disabled || draft || to < 0 || to >= ids.length) return;
    e.preventDefault();
    setDraft(withAt(id, to));
    commit(id, to, ids);
  }

  return {
    shown: draft ?? ids,
    dragging,
    rowRef: (id: string) => (el: HTMLElement | null) => { if (el) rows.current.set(id, el); else rows.current.delete(id); },
    grip: (id: string, what: string) => ({
      type: 'button' as const, className: 'grip', disabled,
      'aria-label': `Reorder ${what}: drag, or press the up or down arrow key`,
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => down(id, e),
      onKeyDown: (e: React.KeyboardEvent) => key(id, e),
    }),
  };
}
