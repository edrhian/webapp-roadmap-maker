import { LIMITS, type Note, type RoadmapNode } from './model';

/**
 * Free layout geometry. Everything here is in grid cells (GRID px each) and uses fixed card sizes, so
 * positions, clamping, connectors and arrangement are plain functions of the data (no DOM measuring).
 */
export const GRID = 10;
export const CW = 94; // canvas width in cells (940px); it never grows sideways
export const CH = 60; // minimum canvas height in cells (600px); it grows downwards with the content
export const PW = 20, PH = 5; // parent card (taller than a sub-node)
export const NW = 24, NH = 8; // note card (text is cut with an ellipsis when longer)
export const SH = 4; // sub-node card height; its width depends on the titles (see subWidth)
export const SW_MIN = 8, SW_MAX = 30; // titles longer than this are cut with an ellipsis
const BOTTOM = 6; // free space kept below the lowest card
export const GAP = 4; // parent <-> sub-node block
export const CG = 1, RG = 1; // column and row gap inside the block

export const SIDES = ['right', 'left', 'top', 'bottom'] as const;
export type Side = (typeof SIDES)[number];
export type Pos = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };
/** A draft or saved change: parent positions, and per-sub-node offsets from the parent's top-left corner. */
export type Layout = { pos: Record<string, Pos>; off: Record<string, Pos> };

/** True when every node has a position; otherwise the automatic layout is used. */
export const positioned = (nodes: RoadmapNode[]) => nodes.length > 0 && nodes.every((n) => n.x !== undefined && n.y !== undefined);

// ---- Sub-node width: as wide as the longest title of the parent's sub-nodes, within limits ----
const FONT = '16px system-ui, sans-serif';
const widths = new Map<string, number>();
let ctx: CanvasRenderingContext2D | null | undefined;

/** Pixel width of a title. Measured with the real font in the browser; estimated elsewhere (tests). */
function textPx(text: string): number {
  const known = widths.get(text);
  if (known !== undefined) return known;
  if (ctx === undefined) {
    ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
    if (ctx) ctx.font = FONT;
  }
  const px = ctx ? ctx.measureText(text).width : text.length * 8.5;
  if (widths.size > 2000) widths.clear();
  widths.set(text, px);
  return px;
}

/** Width in cells shared by all sub-nodes of a node (even; a block may sit on a half cell to stay centred). */
export function subWidth(node: RoadmapNode): number {
  if (!node.children.length) return SW_MAX;
  const widest = Math.max(...node.children.map((c) => textPx(c.title)));
  const cells = Math.ceil((widest + 32) / GRID); // padding, border and a little slack
  return Math.min(SW_MAX, Math.max(SW_MIN, cells + (cells % 2)));
}

/** Where sub-node `i` of `n` sits for a preset: a grid of `cols` columns on one side of the parent. */
export function slotOffset(side: Side, cols: number, n: number, i: number, SW: number = SW_MAX): Pos {
  const used = Math.min(cols, n), rows = Math.ceil(n / cols);
  const c = i % cols, r = Math.floor(i / cols);
  const blockW = used * SW + (used - 1) * CG, blockH = rows * SH + (rows - 1) * RG;
  const alongX = c * (SW + CG), alongY = r * (SH + RG);
  switch (side) {
    case 'right': return { x: PW + GAP + alongX, y: (PH - blockH) / 2 + alongY };
    case 'left': return { x: -GAP - SW - alongX, y: (PH - blockH) / 2 + alongY };
    case 'bottom': return { x: (PW - blockW) / 2 + alongX, y: PH + GAP + alongY };
    case 'top': return { x: (PW - blockW) / 2 + alongX, y: -GAP - SH - alongY };
  }
}

/** Offset of every sub-node from its parent: a dragged one keeps its own, the rest follow the preset. */
export function offsetsOf(node: RoadmapNode, over: Record<string, Pos> = {}): Record<string, Pos> {
  const side = node.side ?? 'right', n = node.children.length, sw = subWidth(node), cols = fitCols(side, node.cols ?? 1, sw);
  return Object.fromEntries(node.children.map((c, i) => [
    c.id,
    own(over, c.id) ?? (c.dx !== undefined && c.dy !== undefined ? { x: c.dx, y: c.dy } : slotOffset(side, cols, n, i, sw)),
  ]));
}

/** The group's extent relative to the parent's top-left corner. */
export function relBounds(offs: Record<string, Pos>, SW: number = SW_MAX) {
  let minX = 0, minY = 0, maxX = PW, maxY = PH;
  for (const o of Object.values(offs)) {
    minX = Math.min(minX, o.x); minY = Math.min(minY, o.y);
    maxX = Math.max(maxX, o.x + SW); maxY = Math.max(maxY, o.y + SH);
  }
  return { minX, minY, maxX, maxY };
}

/** Own-property lookup: ids come from files, so a key like "constructor" must never hit the prototype. */
export const own = <T,>(o: Record<string, T> | null | undefined, k: string): T | undefined =>
  o && Object.hasOwn(o, k) ? o[k] : undefined;
const dict = <T,>() => Object.create(null) as Record<string, T>; // no prototype: any id is a plain key

/**
 * Columns that really fit: a preset never makes a group wider than the canvas. The fit is always measured against
 * the original 84-cell width, not CW: saved layouts place their groups assuming those columns, so a wider canvas
 * must not re-arrange them (and overlap their neighbours). The extra width is room to place groups.
 */
const FIT_W = 84;
function fitCols(side: Side, cols: number, sw: number): number {
  const room = side === 'left' || side === 'right' ? FIT_W - PW - GAP : FIT_W;
  return Math.max(1, Math.min(cols, Math.floor((room + CG) / (sw + CG))));
}

const between = (v: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi < lo ? lo : hi, v)));

/** Keeps the whole group (parent and sub-nodes) inside the canvas sideways and below the top; downwards it may grow. */
export function clampGroup(p: Pos, offs: Record<string, Pos>, SW: number = SW_MAX): Pos {
  const b = relBounds(offs, SW);
  // Whole cells only: round inward, so a half-cell extent (centred presets) can't end up past the edge.
  return {
    x: between(p.x, Math.ceil(-b.minX), Math.floor(CW - b.maxX)),
    y: between(p.y, Math.ceil(-b.minY), Math.floor(LIMITS.cells - b.maxY)),
  };
}

/** Canvas height in pixels: at least the minimum, otherwise down to the lowest card plus some room. */
export function canvasHeight(r: Resolved): number {
  let low = 0;
  for (const b of [...Object.values(r.parents), ...Object.values(r.subs), ...Object.values(r.notes)]) low = Math.max(low, b.y + b.h);
  return Math.max(CH, low + BOTTOM) * GRID;
}

export type Resolved = {
  parents: Record<string, Box>;
  subs: Record<string, Box>;
  notes: Record<string, Box>;
  pos: Record<string, Pos>; // effective positions of parents and notes
  off: Record<string, Pos>; // effective sub-node offsets
};

/** Final boxes for drawing, or null when the roadmap has no free layout. A draft overrides saved values. */
export function resolve(nodes: RoadmapNode[], draft?: Layout | null, notes: Note[] = []): Resolved | null {
  const out: Resolved = { parents: dict(), subs: dict(), notes: dict(), pos: dict(), off: dict() };
  // Cards and drags are keyed by id: a file that reuses an id can't be laid out freely (ordered view instead).
  const ids = new Set<string>();
  for (const id of [...notes.map((x) => x.id), ...nodes.flatMap((n) => [n.id, ...n.children.map((c) => c.id)])]) { if (ids.has(id)) return null; ids.add(id); }
  for (const n of nodes) {
    const raw = own(draft?.pos, n.id) ?? (n.x !== undefined && n.y !== undefined ? { x: n.x, y: n.y } : null);
    if (!raw) return null;
    const offs = offsetsOf(n, draft?.off), sw = subWidth(n);
    const b = relBounds(offs, sw);
    if (Math.ceil(b.maxX) - Math.floor(b.minX) > CW) return null; // an imported group wider than the canvas can't be shown: ordered view
    const p = clampGroup(raw, offs, sw);
    out.pos[n.id] = p;
    out.parents[n.id] = { ...p, w: PW, h: PH };
    for (const c of n.children) {
      out.off[c.id] = offs[c.id];
      out.subs[c.id] = { x: p.x + offs[c.id].x, y: p.y + offs[c.id].y, w: sw, h: SH };
    }
  }
  if (!nodes.length) return null;
  // Notes: a saved or dragged position, clamped into the canvas; the others wait in rows below everything else.
  const perRow = Math.max(1, Math.floor((CW - 4 + 2) / (NW + 2)));
  const put = (id: string, at: Pos) => {
    const p = { x: between(at.x, 0, CW - NW), y: between(at.y, 0, LIMITS.cells - NH) };
    out.pos[id] = p;
    out.notes[id] = { ...p, w: NW, h: NH };
  };
  const spot = (note: Note) => own(draft?.pos, note.id) ?? (note.x !== undefined && note.y !== undefined ? { x: note.x, y: note.y } : null);
  for (const note of notes) { const s = spot(note); if (s) put(note.id, s); } // saved spots first: they never move
  // Collisions are judged on the final (clamped) rectangle, against every card and every note placed so far.
  const fits = (at: Pos) => {
    const p = { x: between(at.x, 0, CW - NW), y: between(at.y, 0, LIMITS.cells - NH) };
    return ![...Object.values(out.parents), ...Object.values(out.subs), ...Object.values(out.notes)]
      .some((b) => p.x < b.x + b.w && b.x < p.x + NW && p.y < b.y + b.h && b.y < p.y + NH);
  };
  // Waiting notes start below everything, saved notes included, so a new one never lands above a placed one.
  let low = 0;
  for (const b of [...Object.values(out.parents), ...Object.values(out.subs), ...Object.values(out.notes)]) low = Math.max(low, b.y + b.h);
  let k = 0;
  for (const note of notes) {
    if (spot(note)) continue;
    let at: Pos;
    do { at = { x: 2 + (k % perRow) * (NW + 2), y: low + 2 + Math.floor(k / perRow) * (NH + 2) }; k++; }
    while (!fits(at) && at.y <= LIMITS.cells - NH); // skip slots that are taken
    if (!fits(at)) { // past the bottom: every column of the lowest possible row is still a candidate
      const row = Array.from({ length: perRow }, (_, c) => ({ x: 2 + c * (NW + 2), y: LIMITS.cells - NH }));
      const free = row.find(fits);
      if (!free) return null; // no free slot left in the supported range: ordered view
      at = free;
    }
    put(note.id, at);
  }
  return out;
}

/**
 * First arrangement of a roadmap that has none: groups are packed row by row, alternating direction so that
 * consecutive nodes stay close. Rows are added downwards as needed (the canvas grows with them); null when
 * the roadmap is too big to arrange within the supported coordinate range.
 */
export function arrange(nodes: RoadmapNode[]): Record<string, Pos> | null {
  const margin = 2, space = 4;
  let tooWide = false;
  const groups = nodes.map((n) => {
    const b = relBounds(offsetsOf(n), subWidth(n));
    if (Math.ceil(b.maxX) - Math.floor(b.minX) > CW) tooWide = true; // same limit as resolve()
    return { id: n.id, w: b.maxX - b.minX, h: b.maxY - b.minY, ox: -b.minX, oy: -b.minY };
  });
  if (tooWide) return null;
  const rows: { g: (typeof groups)[number]; at: number }[][] = [[]];
  let used = 0;
  for (const g of groups) {
    let row = rows[rows.length - 1];
    if (row.length && used + space + g.w > CW - 2 * margin) { rows.push((row = [])); used = 0; }
    row.push({ g, at: used ? used + space : 0 });
    used = (used ? used + space : 0) + g.w;
  }
  const pos = dict<Pos>();
  let y = margin;
  rows.forEach((row, ri) => {
    const height = Math.max(...row.map((e) => e.g.h));
    for (const { g, at } of row) {
      const left = ri % 2 === 0 ? margin + at : CW - margin - at - g.w;
      pos[g.id] = { x: left + g.ox, y: y + g.oy };
    }
    y += height + space;
  });
  // Rows that would end beyond the supported coordinate range cannot be saved: no arrangement then.
  return y - space + margin > LIMITS.cells ? null : pos;
}

// ---- Connectors ----

type Face = 'top' | 'bottom' | 'left' | 'right';
export type Edge = { key: string; kind: 'chain' | 'sub'; d: string };

/** The sides two boxes face each other with: left/right when side by side, top/bottom when stacked. */
function facing(a: Box, b: Box): [Face, Face] {
  const dx = b.x + b.w / 2 - (a.x + a.w / 2), dy = b.y + b.h / 2 - (a.y + a.h / 2);
  if (Math.abs(dx) * (a.h + b.h) > Math.abs(dy) * (a.w + b.w)) return dx >= 0 ? ['right', 'left'] : ['left', 'right'];
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

const at = (b: Box, side: Face, f: number): Pos =>
  side === 'top' ? { x: b.x + f * b.w, y: b.y } : side === 'bottom' ? { x: b.x + f * b.w, y: b.y + b.h }
  : side === 'left' ? { x: b.x, y: b.y + f * b.h } : { x: b.x + b.w, y: b.y + f * b.h };

type Pt = [number, number];

/** The corners of an elbow line from `p` (leaving through `from`) to `q`, in pixels. */
function route(p: Pos, from: Face, q: Pos): Pt[] {
  const [x1, y1, x2, y2] = [p.x, p.y, q.x, q.y].map((v) => Math.round(v * GRID));
  if (from === 'left' || from === 'right') {
    const mx = Math.round((x1 + x2) / 2);
    return y1 === y2 ? [[x1, y1], [x2, y2]] : [[x1, y1], [mx, y1], [mx, y2], [x2, y2]];
  }
  const my = Math.round((y1 + y2) / 2);
  return x1 === x2 ? [[x1, y1], [x2, y2]] : [[x1, y1], [x1, my], [x2, my], [x2, y2]];
}

const toPath = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');

/** True when the line passes through the inside of the box (touching its edge does not count). */
function crosses(pts: Pt[], b: Box): boolean {
  const [bx1, by1, bx2, by2] = [b.x, b.y, b.x + b.w, b.y + b.h].map((v) => v * GRID);
  return pts.slice(1).some(([x2, y2], i) => {
    const [x1, y1] = pts[i];
    if (x1 === x2) return x1 > bx1 && x1 < bx2 && Math.min(y1, y2) < by2 && Math.max(y1, y2) > by1;
    return y1 > by1 && y1 < by2 && Math.min(x1, x2) < bx2 && Math.max(x1, x2) > bx1;
  });
}

/**
 * One line per link: node to the next node (chain) and parent to each sub-node. Each line leaves from the sides
 * the two boxes face each other with. Several chain lines on one side are spread along it; the sub-node lines
 * of a parent share one point per side.
 */
export function edges(nodes: RoadmapNode[], r: Resolved): Edge[] {
  type E = { key: string; kind: 'chain' | 'sub'; a: string; b: string; ab: Box; bb: Box; sa: Face; sb: Face; skip: boolean };
  const list: E[] = [];
  nodes.forEach((n, i) => {
    if (i > 0) {
      const p = nodes[i - 1];
      const [sa, sb] = facing(r.parents[p.id], r.parents[n.id]);
      list.push({ key: `c${n.id}`, kind: 'chain', a: p.id, b: n.id, ab: r.parents[p.id], bb: r.parents[n.id], sa, sb, skip: false });
    }
    for (const c of n.children) {
      // The line leaves through the sides that face each other, along the axis the sub-node is separated on
      // (the node's own side when both apply). When it would run through a sibling, the sub-node stays
      // unconnected: the sibling in front of it connects instead.
      const a = r.parents[n.id], b = r.subs[c.id];
      const siblings = n.children.filter((o) => o !== c).map((o) => r.subs[o.id]);
      const hSep = b.x >= a.x + a.w || b.x + b.w <= a.x, vSep = b.y >= a.y + a.h || b.y + b.h <= a.y;
      const horizontal = hSep && vSep ? (n.side ?? 'right') === 'right' || n.side === 'left' : hSep ? true : vSep ? false : null;
      const [sa, sb] = horizontal === null ? facing(a, b)
        : horizontal ? (b.x + b.w / 2 >= a.x + a.w / 2 ? ['right', 'left'] as [Face, Face] : ['left', 'right'] as [Face, Face])
        : (b.y + b.h / 2 >= a.y + a.h / 2 ? ['bottom', 'top'] as [Face, Face] : ['top', 'bottom'] as [Face, Face]);
      const blocked = siblings.some((o) => crosses(route(at(a, sa, 0.5), sa, at(b, sb, 0.5)), o));
      list.push({ key: `s${c.id}`, kind: 'sub', a: n.id, b: c.id, ab: a, bb: b, sa, sb, skip: blocked });
    }
  });

  // Group the line ends by (box, side) to give each its place along that side.
  const ends = new Map<string, { chain: { e: number; end: 'a' | 'b'; sort: number }[]; sub: boolean }>();
  const slot = (id: string, side: Face) => {
    const k = `${id}:${side}`;
    if (!ends.has(k)) ends.set(k, { chain: [], sub: false });
    return ends.get(k)!;
  };
  list.forEach((e, i) => {
    for (const end of ['a', 'b'] as const) {
      const id = end === 'a' ? e.a : e.b, side = end === 'a' ? e.sa : e.sb, other = end === 'a' ? e.bb : e.ab;
      const s = slot(id, side);
      if (e.kind === 'sub') s.sub = s.sub || !e.skip;
      else s.chain.push({ e: i, end, sort: side === 'top' || side === 'bottom' ? other.x + other.w / 2 : other.y + other.h / 2 });
    }
  });
  const frac = new Map<string, number>();
  for (const s of ends.values()) {
    const m = s.chain.length + (s.sub ? 1 : 0);
    const subSlot = s.sub ? Math.floor((m - 1) / 2) : -1;
    let k = 0;
    for (const c of [...s.chain].sort((x, y) => x.sort - y.sort || x.e - y.e)) {
      if (k === subSlot) k++;
      frac.set(`${c.e}${c.end}`, (k + 1) / (m + 1));
      k++;
    }
    if (s.sub) frac.set(`sub:${subSlot}:${m}`, (subSlot + 1) / (m + 1));
  }
  const subFrac = (id: string, side: Face) => {
    const s = ends.get(`${id}:${side}`)!;
    const m = s.chain.length + 1;
    return (Math.floor((m - 1) / 2) + 1) / (m + 1);
  };

  const out: Edge[] = [];
  list.forEach((e, i) => {
    if (e.skip) return;
    const fa = e.kind === 'sub' ? subFrac(e.a, e.sa) : frac.get(`${i}a`)!;
    const fb = e.kind === 'sub' ? subFrac(e.b, e.sb) : frac.get(`${i}b`)!;
    const pts = route(at(e.ab, e.sa, fa), e.sa, at(e.bb, e.sb, fb));
    out.push({ key: e.key, kind: e.kind, d: toPath(pts) });
  });
  return out.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'chain' ? -1 : 1)); // sub-node lines are drawn on top
}
