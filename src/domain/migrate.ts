// Older files and stored rows (schema 1-3) are normalised here, before validation, into the v4 shape:
// - v1 had no tags and v1/v2 had no notes or headers, so those keys are unknown fields there and are ignored;
// - the free-form canvas of v3 is gone (its x/y/side/dx/dy keys are dropped by the schema), and a v3 roadmap's
//   floating notes now live on nodes, one per node: each goes to the nearest node by its saved position.
// Anything odd makes the whole row unusable (null), so it shows up as damaged instead of being half-read.

const NOTE_MAX = 500;
// The v3 limits (model.ts can't be imported here: it imports this file; a test keeps these in step with LIMITS).
// A v3 roadmap beyond them was never valid, so it is not processed: the schema (or this null) rejects it cheaply.
export const V3_MAX_NODES = 200;
export const V3_MAX_NOTES = 50;
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
// Array.from reads elements by index and ignores own `map`/`constructor` properties that structured cloning can
// leave on a stored array; it must not throw (that would fail the whole library read instead of one row).
const list = (x: unknown): unknown[] => (Array.isArray(x) ? Array.from(x) : []);

export function migrate(v: unknown): unknown {
  try {
    return run(v);
  } catch {
    return null;
  }
}

function run(v: unknown): unknown {
  if (!isObj(v)) return v;
  const ver = v.schemaVersion;
  if (ver !== 1 && ver !== 2 && ver !== 3) return v; // v4 (or garbage the validator will reject)
  const nodes = (Array.isArray(v.nodes) ? Array.from(v.nodes, (n: unknown) => (isObj(n) ? { ...n } : n)) : v.nodes);
  const { notes: oldNotes, ...rest } = v;
  const out: Record<string, unknown> = { ...rest, nodes };
  if (ver === 1) delete out.tags;
  if (!Array.isArray(nodes)) return out;
  if (nodes.length > V3_MAX_NODES) return out; // the schema rejects it; no per-note work for an oversized list
  // A `note` on a node is a v4 field: in a v1-v3 node it is an unknown legacy key and is ignored, as before.
  for (const n of nodes) if (isObj(n)) delete n.note;
  if (ver !== 3) {
    // Headers exist from v3 on: an older file's node `kind` is ignored, as before.
    for (const n of nodes) if (isObj(n)) delete n.kind;
    return out;
  }
  if (Array.isArray(oldNotes) && oldNotes.length > V3_MAX_NOTES) return null; // v3 allowed at most 50: reject, as it did
  // v3: attach the floating notes. Only roadmaps that actually have notes take any of this work.
  const texts = list(oldNotes).flatMap((n) => {
    if (!isObj(n) || typeof n.text !== 'string') return [];
    const text = n.text.trim().slice(0, NOTE_MAX);
    return text ? [{ text, x: num(n.x), y: num(n.y) }] : [];
  });
  if (!texts.length) return out;
  const targets = nodes.filter((n): n is Record<string, unknown> => isObj(n) && n.kind !== 'header');
  if (!targets.length) return out; // a roadmap with only headers has nowhere to put notes
  const has = (n: Record<string, unknown>) => typeof n.note === 'string' && n.note !== '';
  const dist = (n: Record<string, unknown>, x: number, y: number) => {
    const nx = num(n.x), ny = num(n.y);
    return nx === null || ny === null ? Infinity : Math.hypot(nx - x, ny - y);
  };
  for (const t of texts) {
    let to: Record<string, unknown> | undefined;
    if (t.x !== null && t.y !== null) {
      const free = targets.filter((n) => !has(n));
      const pool = free.length ? free : targets;
      to = pool.reduce((best, n) => (dist(n, t.x!, t.y!) < dist(best, t.x!, t.y!) ? n : best), pool[0]);
    } else {
      to = targets.find((n) => !has(n)) ?? targets[0]; // never placed: first node without a note
    }
    to.note = has(to) ? `${to.note as string}\n\n${t.text}`.slice(0, NOTE_MAX) : t.text;
  }
  return out;
}
