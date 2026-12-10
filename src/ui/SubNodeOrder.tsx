import { reorderSubNodes } from '../domain/logic';
import type { Roadmap, RoadmapNode } from '../domain/model';
import { useReorder } from './useReorder';

/** The node's sub-nodes in their current order; drag the 6-dot handle (or use ↑ ↓ on it) to reorder them. */
export function SubNodeOrder({ node, edit, disabled }: {
  node: RoadmapNode;
  edit: (fn: (r: Roadmap) => Roadmap) => Promise<boolean>;
  disabled: boolean;
}) {
  const ids = node.children.map((c) => c.id);
  const { shown, dragging, rowRef, grip } = useReorder(ids, (id, to, seen) => edit((r) => reorderSubNodes(r, node.id, id, to, seen)), disabled, node);
  const byId = new Map(node.children.map((c) => [c.id, c]));
  return (
    <ol className="order">
      {shown.map((id) => {
        const c = byId.get(id);
        return c && (
          <li key={id} ref={rowRef(id)} className={dragging === id ? 'dragging' : undefined}>
            <button {...grip(id, c.title)} />
            <span className="name">{c.title}</span>
          </li>
        );
      })}
    </ol>
  );
}
