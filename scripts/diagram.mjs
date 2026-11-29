// diagram.mjs — render content/diagrams/<slug>.json as static, inline SVG. Zero dependencies.
// Called by build.mjs for every `<!-- @diagram slug -->`. Emits two SVGs from one spec:
//   .diagram-v  top-down: the spec's col/row grid as written
//   .diagram-h  left-to-right: the grid rotated (row = position along the flow), wrapped into
//               lines at the rows listed in `breaks`; CSS shows one of the two
//
// Spec: { title, summary?, breaks?: [row, ...], horizontal?: false (top-down only, every width),
//         nodes: [{id, label, sub?, kind: model|code|store|io, col, row, file, fn}],
//         (file and fn, the code that runs the step, are required on every node but io terminals),
//         edges: [{from, to, label?, conditional: bool, side?: left|right, lane?: n, tone?: "refusal"}] }
// Routing, top-down (left-to-right in brackets):
//   self-loop                    right side of the node   [on top]
//   same col, next row           straight                 [straight, label above]
//   same col, other row          side lane: back edges right, forward skips left
//                                                         [right -> top lane, left -> bottom lane]
//   other col                    down then across         [across then down]
//   (h only) next line           the last node of a line to the first of the next: a carriage return
//   (h only) other cross-line    a track in the channel between the two lines
//   (h only) channel ports       a node that sends two or more channel lines (different targets)
//                                out of one side gives each its own x, 28px apart from its centre
//                                outward: the nearest target leaves at the centre on the track
//                                nearest the next line, farther targets further out on higher
//                                tracks, so no drop crosses another's track (MedsGuard's Policy
//                                screen). A carriage return still leaves at the bottom-left third.
// Edges sharing side + lane + target (or the same channel target) share one line and one label.
// Presentation attributes only (CSP style-src 'self'), no animation, role="img", and a <desc>
// generated from the edges so it names every branch. Hooks for site.js (D2): each node is
// g.dg-node[data-node] (with .dg-hit, .dg-ring, .dg-box), each edge path.dg-edge[data-edge="from>to"]. The h layout must keep node labels at
// >= 14px in the 1136px content column, or the build fails and asks for another break.

import { nodeDetailErrors } from './traces.mjs';

const C = { paper: '#F3F0E9', ink: '#111111', ink2: '#2A2824', muted: '#5A5650', mutedDark: '#A8A39A', onInk: '#D9D4C9', card: '#FFFFFF', accent: '#C8371D', accentText: '#B3301A' };
const SANS = "'Instrument Sans', system-ui, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, monospace";
const KINDS = ['model', 'code', 'store', 'io'];
const V = { w: 190, h: 58, ioH: 38, colGap: 40, rowGap: 38, left: 92, right: 124, pad: 12, lane: 28, loop: 22, line: 15, font: 15, sub: 12, edge: 12 };
const HZ = { w: 180, h: 60, ioH: 40, gap: 80, colGap: 40, pad: 12, margin: 28, lane: 28, loop: 22, line: 15, track: 22, font: 16, sub: 13, edge: 12, content: 1136, minPx: 14 };
const CHAR = 7.2; // JetBrains Mono advance at 12px

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const flat = (s) => String(s ?? '').replace(/\s*\n\s*/g, ' ');
const joinOr = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a[a.length - 1]}`);
const wrapWords = (text, max) => flat(text).split(' ').reduce((ls, w) => {
  if (ls.length && (ls[ls.length - 1] + ' ' + w).length <= max) ls[ls.length - 1] += ' ' + w; else ls.push(w);
  return ls;
}, []);
const tone = (e) => (e.tone === 'refusal' ? { stroke: C.accent, text: C.accentText, mk: 'r' } : { stroke: C.ink, text: C.ink2, mk: 'a' });
// Label centre for a shared line: the middle of its widest gap between endpoints.
const widestMid = (xs) => {
  const s = [...new Set(xs)].sort((p, q) => p - q);
  if (s.length < 2) return s[0];
  let bi = 1;
  for (let i = 2; i < s.length; i++) if (s[i] - s[i - 1] > s[bi] - s[bi - 1]) bi = i;
  return (s[bi - 1] + s[bi]) / 2;
};

function validate(spec) {
  const errors = [];
  const nodes = spec.nodes ?? [];
  const edges = spec.edges ?? [];
  if (!spec.title) errors.push('missing "title"');
  if (!nodes.length) errors.push('no nodes');
  const ids = new Set();
  const cells = new Set();
  for (const n of nodes) {
    if (!n.id || !n.label || !KINDS.includes(n.kind) || !Number.isInteger(n.col) || !Number.isInteger(n.row)) {
      errors.push(`node ${JSON.stringify(n.id ?? n)} needs id, label, kind (${KINDS.join('|')}), integer col and row`);
      continue;
    }
    if (ids.has(n.id)) errors.push(`duplicate node id "${n.id}"`);
    if (cells.has(`${n.col},${n.row}`)) errors.push(`two nodes in cell col ${n.col}, row ${n.row}`);
    ids.add(n.id);
    cells.add(`${n.col},${n.row}`);
  }
  errors.push(...nodeDetailErrors(spec));
  for (const e of edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) errors.push(`edge ${e.from} -> ${e.to} names an unknown node`);
    if (typeof e.conditional !== 'boolean') errors.push(`edge ${e.from} -> ${e.to} needs "conditional": true|false`);
    if (e.tone && e.tone !== 'refusal') errors.push(`edge ${e.from} -> ${e.to}: unknown tone "${e.tone}"`);
  }
  return errors;
}

// `half`: half the row pitch, so each node's transparent hit area (.dg-hit) spans its whole row
// band and stays >= 44px tall at 320px; .dg-ring is its focus ring, drawn by site.css only.
function nodeSvg(n, g, half) {
  const dark = n.kind === 'code';
  const fill = { model: C.card, code: C.ink, store: C.card, io: C.paper }[n.kind];
  const dash = n.kind === 'store' ? ' stroke-dasharray="5 4"' : '';
  const rx = n.kind === 'io' ? ` rx="${n.h / 2}"` : '';
  const ringRx = n.kind === 'io' ? ` rx="${n.h / 2 + 6}"` : '';
  const out = [`<g class="dg-node" data-node="${esc(n.id)}" data-kind="${n.kind}" data-label="${esc(n.label)}">`,
    `<rect class="dg-hit" x="${n.x}" y="${n.cy - half}" width="${g.w}" height="${2 * half}" fill="transparent"/>`,
    `<rect class="dg-ring" x="${n.x - 6}" y="${n.y - 6}" width="${g.w + 12}" height="${n.h + 12}" fill="none" stroke="none"${ringRx}/>`,
    `<rect class="dg-box" x="${n.x}" y="${n.y}" width="${g.w}" height="${n.h}" fill="${fill}" stroke="${C.ink}" stroke-width="1.5"${dash}${rx}/>`];
  if (n.kind === 'io') {
    out.push(`<text x="${n.cx}" y="${n.cy + g.font / 3}" text-anchor="middle" font-family="${SANS}" font-size="${g.font}" font-weight="600" fill="${C.ink}">${esc(n.label)}</text>`);
  } else {
    const yl = n.y + 15 + g.font + 4;
    out.push(`<text x="${n.x + 12}" y="${n.y + 15}" font-family="${MONO}" font-size="10" letter-spacing="0.6" fill="${dark ? C.mutedDark : C.muted}">${n.kind.toUpperCase()}</text>`);
    out.push(`<text x="${n.x + 12}" y="${yl}" font-family="${SANS}" font-size="${g.font}" font-weight="600" fill="${dark ? C.paper : C.ink}">${esc(n.label)}</text>`);
    if (n.sub) out.push(`<text x="${n.x + 12}" y="${yl + g.sub + 4}" font-family="${SANS}" font-size="${g.sub}" fill="${dark ? C.onInk : C.muted}">${esc(n.sub)}</text>`);
  }
  out.push('</g>');
  return out.join('');
}

// A label: lines[], x, y = baseline of the first line, anchor, color.
const labelSvg = (l, g) => `<text font-family="${MONO}" font-size="${g.edge}" fill="${l.color}" text-anchor="${l.anchor}">${l.lines.map((t, k) => `<tspan x="${l.x}" y="${l.y + k * g.line}">${esc(t)}</tspan>`).join('')}</text>`;
const pathSvg = (d, e, id) => `<path class="dg-edge" data-edge="${esc(e.from)}>${esc(e.to)}" d="${d}" fill="none" stroke="${tone(e).stroke}" stroke-width="1.5"${e.conditional ? ' stroke-dasharray="5 4"' : ''} marker-end="url(#${id}-${tone(e).mk})"/>`;

function layoutVertical(spec, id) {
  const g = V;
  const byId = {};
  for (const n of spec.nodes) {
    const h = n.kind === 'io' ? g.ioH : g.h;
    const x = g.left + n.col * (g.w + g.colGap);
    const y = g.pad + n.row * (g.h + g.rowGap) + (g.h - h) / 2;
    byId[n.id] = { ...n, x, y, h, L: x, R: x + g.w, T: y, B: y + h, cx: x + g.w / 2, cy: y + h / 2 };
  }
  const cols = Math.max(...spec.nodes.map((n) => n.col)) + 1;
  const rows = Math.max(...spec.nodes.map((n) => n.row)) + 1;
  const W = g.left + cols * g.w + (cols - 1) * g.colGap + g.right;
  const H = 2 * g.pad + rows * g.h + (rows - 1) * g.rowGap;
  const loops = new Set(spec.edges.filter((e) => e.from === e.to).map((e) => e.from));
  // Ports: a node side that carries more than one lane line gives each line its own y, 14px apart,
  // so two lines never share a stub. Lines running up take the upper ports (inner lane first),
  // lines running down the lower ones (outer lane first): no stub then crosses another line's
  // lane. A shared line (same side, lane, target and label) is one port at its target.
  const ports = new Map();
  const laneEnd = (e, i) => {
    const a = byId[e.from];
    const b = byId[e.to];
    if (a === b || a.col !== b.col || (b.row === a.row + 1 && !e.side)) return null;
    const side = e.side ?? (b.row < a.row ? 'right' : 'left');
    const lane = e.lane ?? 1;
    return { side, lane, src: `e${i}`, dst: e.label ? `bus:${side}:${lane}:${e.to}:${e.label}:${e.tone ?? ''}` : `d${i}` };
  };
  const addPort = (n, side, key, dir, lane) => {
    const k = `${n.id}:${side}`;
    const list = ports.get(k) ?? [];
    if (!list.some((p) => p.key === key)) list.push({ key, dir, lane });
    ports.set(k, list);
  };
  spec.edges.forEach((e, i) => {
    const l = laneEnd(e, i);
    if (!l) return;
    const a = byId[e.from];
    const b = byId[e.to];
    addPort(a, l.side, l.src, b.row < a.row ? 'up' : 'down', l.lane);
    addPort(b, l.side, l.dst, a.row < b.row ? 'up' : 'down', l.lane);
  });
  const sideY = (n, side, key) => {
    if (side === 'right' && loops.has(n.id)) return n.cy + 12;
    const list = ports.get(`${n.id}:${side}`) ?? [];
    if (list.length < 2) return n.cy;
    const order = [...list.filter((p) => p.dir === 'up').sort((p, q) => p.lane - q.lane),
      ...list.filter((p) => p.dir === 'down').sort((p, q) => q.lane - p.lane)];
    return n.cy + (order.findIndex((p) => p.key === key) - (order.length - 1) / 2) * 14;
  };
  const paths = [];
  const groups = new Map();
  const labels = [];
  const centred = (lines, x, cy, anchor, color) => ({ lines, x, y: cy - ((lines.length - 1) * g.line) / 2 + 4, anchor, color });

  spec.edges.forEach((e, i) => {
    const a = byId[e.from];
    const b = byId[e.to];
    const lines = e.label ? String(e.label).split('\n') : [];
    let d;
    if (a === b) {
      const y1 = a.cy - 6;
      const y2 = a.cy - 22;
      d = `M${a.R},${y1} H${a.R + g.loop} V${y2} H${a.R}`;
      if (lines.length) labels.push(centred(lines, a.R + g.loop + 6, (y1 + y2) / 2, 'start', tone(e).text));
    } else if (a.col === b.col && b.row === a.row + 1 && !e.side) {
      d = `M${a.cx},${a.B} V${b.T}`;
      if (lines.length) labels.push(centred(lines, a.cx + 8, (a.B + b.T) / 2, 'start', tone(e).text));
    } else if (a.col === b.col) {
      const { side, lane, src, dst } = laneEnd(e, i);
      const lx = side === 'left' ? a.L - g.lane * lane : a.R + g.lane * lane;
      const y1 = sideY(a, side, src);
      const y2 = sideY(b, side, dst);
      d = `M${side === 'left' ? a.L : a.R},${y1} H${lx} V${y2} H${side === 'left' ? b.L : b.R}`;
      if (lines.length) {
        const k = `${side}:${lane}:${e.to}:${e.label}`;
        const grp = groups.get(k) ?? { lines, x: side === 'left' ? lx - 6 : lx + 6, ys: [], anchor: side === 'left' ? 'end' : 'start', color: tone(e).text };
        grp.ys.push(y1, y2);
        groups.set(k, grp);
      }
    } else if (a.row === b.row) {
      const [sx, tx] = b.col > a.col ? [a.R, b.L] : [a.L, b.R];
      d = `M${sx},${a.cy} H${tx}`;
      if (lines.length) labels.push({ lines, x: (sx + tx) / 2, y: a.cy - 8 - (lines.length - 1) * g.line, anchor: 'middle', color: tone(e).text });
    } else {
      d = `M${a.cx},${a.B} V${b.cy} H${b.col > a.col ? b.L : b.R}`;
      if (lines.length) labels.push(centred(lines, a.cx + 8, (a.B + b.cy) / 2, 'start', tone(e).text));
    }
    paths.push({ e, d });
  });
  for (const grp of groups.values()) labels.push(centred(grp.lines, grp.x, (Math.min(...grp.ys) + Math.max(...grp.ys)) / 2, grp.anchor, grp.color));
  return { W, H, g, nodes: spec.nodes.map((n) => byId[n.id]), paths, labels, errors: [] };
}

function layoutHorizontal(spec, id) {
  const g = HZ;
  const errors = [];
  const breaks = [...(spec.breaks ?? [])].sort((p, q) => p - q);
  const lineOf = (row) => breaks.filter((b) => row >= b).length;
  const startOf = (l) => (l === 0 ? 0 : breaks[l - 1]);
  const nLines = breaks.length + 1;
  const loops = new Set(spec.edges.filter((e) => e.from === e.to).map((e) => e.from));
  const nodeById = Object.fromEntries(spec.nodes.map((n) => [n.id, n]));
  const lastIdx = Array.from({ length: nLines }, (_, l) => Math.max(-1, ...spec.nodes.filter((n) => lineOf(n.row) === l).map((n) => n.row - startOf(l))));

  // Classify edges first: lane edges decide each line's top/bottom room, cross-line edges the channels.
  const kinds = spec.edges.map((e) => {
    const a = nodeById[e.from];
    const b = nodeById[e.to];
    const la = lineOf(a.row);
    const lb = lineOf(b.row);
    if (a === b) return { t: 'loop', line: la };
    if (la === lb) {
      if (a.col !== b.col) return { t: 'cross-col' };
      if (b.row === a.row + 1 && !e.side) return { t: 'straight' };
      const side = e.side ?? (b.row < a.row ? 'right' : 'left');
      return { t: 'lane', line: la, top: side === 'right', lane: e.lane ?? 1 };
    }
    if (Math.abs(la - lb) !== 1) { errors.push(`edge ${e.from} -> ${e.to} skips a whole line in the horizontal layout; change "breaks"`); return { t: 'skip' }; }
    const wrap = lb === la + 1 && b.row === a.row + 1 && a.row - startOf(la) === lastIdx[la] && b.row === startOf(lb);
    return { t: wrap ? 'wrap' : 'channel', gap: Math.min(la, lb) };
  });
  const hasTop = Array.from({ length: nLines }, (_, l) => kinds.some((k) => (k.t === 'loop' || (k.t === 'lane' && k.top)) && k.line === l));
  const hasBottom = Array.from({ length: nLines }, (_, l) => kinds.some((k) => k.t === 'lane' && !k.top && k.line === l));
  // Channel tracks between line l and l+1: shared groups first (upper), carriage returns last.
  const tracks = Array.from({ length: nLines - 1 }, () => []);
  spec.edges.forEach((e, i) => {
    const k = kinds[i];
    if (k.t !== 'channel') return;
    k.key = `${e.to}:${e.label ?? ''}:${e.tone ?? ''}`;
    if (!tracks[k.gap].includes(k.key)) tracks[k.gap].push(k.key);
  });
  // Channel ports: per source node and side, its distinct channel lines by target position
  // (line, then index along it), nearest first. Their tracks are ordered farthest first (upper).
  const chOut = new Map();
  spec.edges.forEach((e, i) => {
    const k = kinds[i];
    if (k.t !== 'channel') return;
    const b = nodeById[e.to];
    const side = `${e.from}:${lineOf(b.row) > lineOf(nodeById[e.from].row) ? 'B' : 'T'}`;
    const list = chOut.get(side) ?? [];
    if (!list.some((x) => x.key === k.key)) list.push({ key: k.key, at: lineOf(b.row) * 1000 + b.row - startOf(lineOf(b.row)), gap: k.gap });
    chOut.set(side, list);
  });
  const portOf = {};
  for (const [side, list] of chOut) {
    if (list.length < 2) continue;
    list.sort((p, q) => p.at - q.at);
    list.forEach((x, n) => { portOf[`${side}:${x.key}`] = n * 28; });
    const t = tracks[list[0].gap];
    const mine = t.filter((key) => list.some((x) => x.key === key));
    const order = [...list].reverse().map((x) => x.key);
    let j = 0;
    for (let n = 0; n < t.length; n++) if (mine.includes(t[n])) t[n] = order[j++];
  }
  spec.edges.forEach((e, i) => { if (kinds[i].t === 'wrap') { kinds[i].key = `wrap:${i}`; tracks[kinds[i].gap].push(kinds[i].key); } });

  // Vertical extent of each line, then node boxes.
  const nodeTop = [];
  const trackY = {};
  let y = g.pad;
  for (let l = 0; l < nLines; l++) {
    nodeTop[l] = y + (hasTop[l] ? 66 : 0);
    const cols = Math.max(0, ...spec.nodes.filter((n) => lineOf(n.row) === l).map((n) => n.col)) + 1;
    y = nodeTop[l] + cols * g.h + (cols - 1) * g.colGap + (hasBottom[l] ? 50 : 0);
    if (l < nLines - 1) {
      tracks[l].forEach((key, k) => { trackY[key] = y + 26 + k * g.track; });
      y += 26 + Math.max(0, tracks[l].length - 1) * g.track + 30;
    }
  }
  const H = y + g.pad;
  const byId = {};
  for (const n of spec.nodes) {
    const l = lineOf(n.row);
    const h = n.kind === 'io' ? g.ioH : g.h;
    const x = g.pad + g.margin + (n.row - startOf(l)) * (g.w + g.gap);
    const ny = nodeTop[l] + n.col * (g.h + g.colGap) + (g.h - h) / 2;
    byId[n.id] = { ...n, x, y: ny, h, L: x, R: x + g.w, T: ny, B: ny + h, cx: x + g.w / 2, cy: ny + h / 2 };
  }
  const W = g.pad + g.margin + Math.max(...lastIdx) * (g.w + g.gap) + g.w + g.pad;
  const px = (g.font * g.content) / W;
  if (px < g.minPx) errors.push(`horizontal layout is ${W} wide: node labels would render at ${px.toFixed(1)}px in the ${g.content}px column (need >= ${g.minPx}); add a row to "breaks"`);

  const paths = [];
  const labels = [];
  const groups = new Map();
  const group = (key, init) => { if (!groups.has(key)) groups.set(key, { ...init, xs: [] }); return groups.get(key); };
  spec.edges.forEach((e, i) => {
    const k = kinds[i];
    const a = byId[e.from];
    const b = byId[e.to];
    const text = tone(e).text;
    let d;
    if (k.t === 'skip') return;
    if (k.t === 'loop') {
      const x1 = a.cx - 6;
      const x2 = a.cx - 22;
      d = `M${x1},${a.T} V${a.T - g.loop} H${x2} V${a.T}`;
      if (e.label) { const lines = String(e.label).split('\n'); labels.push({ lines, x: x1, y: a.T - g.loop - 6 - (lines.length - 1) * g.line, anchor: 'end', color: text }); }
    } else if (k.t === 'straight') {
      d = `M${a.R},${a.cy} H${b.L}`;
      if (e.label) { const lines = wrapWords(e.label, Math.floor((g.gap - 8) / CHAR)); labels.push({ lines, x: (a.R + b.L) / 2, y: a.cy - 7 - (lines.length - 1) * g.line, anchor: 'middle', color: text }); }
    } else if (k.t === 'lane') {
      // A node with a self-loop on top takes top-lane edges right of centre, >= 24px from the loop.
      const ex = a.cx + (k.top && loops.has(a.id) ? 24 : 0);
      const nx = b.cx + (k.top && loops.has(b.id) ? 24 : 0);
      const ly = k.top ? Math.min(a.T, b.T) - g.lane * k.lane : Math.max(a.B, b.B) + g.lane * k.lane;
      d = k.top ? `M${ex},${a.T} V${ly} H${nx} V${b.T}` : `M${ex},${a.B} V${ly} H${nx} V${b.B}`;
      if (e.label) group(`lane:${k.top}:${k.lane}:${e.to}:${e.label}`, { lines: wrapWords(e.label, 18), y: k.top ? ly - 6 : ly + 16, color: text, up: k.top }).xs.push(ex, nx);
    } else if (k.t === 'wrap') {
      // Leaves from the bottom-left third, so it stays clear of anything entering the node
      // below at its top-right third (channel edges).
      const ty = trackY[k.key];
      const mx = b.L - 16;
      const ex = a.L + g.w / 3;
      d = `M${ex},${a.B} V${ty} H${mx} V${b.cy} H${b.L}`;
      if (e.label) labels.push({ lines: wrapWords(e.label, 18), x: ex - 8, y: ty - 6, anchor: 'end', color: text });
    } else if (k.t === 'channel') {
      const ty = trackY[k.key];
      const down = lineOf(b.row) > lineOf(a.row);
      const nx = b.L + (2 * g.w) / 3;
      const sx = a.cx + (portOf[`${a.id}:${down ? 'B' : 'T'}:${k.key}`] ?? 0);
      d = `M${sx},${down ? a.B : a.T} V${ty} H${nx} V${down ? b.T : b.B}`;
      if (e.label) group(`ch:${k.key}`, { lines: wrapWords(e.label, 18), y: ty - 6, color: text, up: true }).xs.push(sx, nx);
    } else {
      d = `M${a.R},${a.cy} H${b.cx} V${b.row > a.row ? b.T : b.B}`;
    }
    paths.push({ e, d });
  });
  for (const grp of groups.values()) {
    labels.push({ lines: grp.lines, x: widestMid(grp.xs), y: grp.up ? grp.y - (grp.lines.length - 1) * g.line : grp.y, anchor: 'middle', color: grp.color });
  }
  return { W, H, g, nodes: spec.nodes.map((n) => byId[n.id]), paths, labels, errors };
}

// Readability rules on the routed edges, so one line is never read as another:
//   - two vertical segments of different edges must be >= 24px apart wherever their spans overlap;
//   - a vertical and a horizontal of different edges may cross only where one of them has its
//     arrowhead within 12px of the crossing.
// Edges drawn as one shared line (same target, label and tone) are one line, not two.
// A crossing the layout cannot avoid may be accepted by name in the spec's `allowCrossings`
// ([{ edges: ["a -> b", "c -> d"], why }]); every other crossing fails, and so does a listed
// crossing that no longer occurs.
const MIN_GAP = 24;
const ARROW_NEAR = 12;
const pairKey = (m, n) => [m, n].sort().join(' x ');
function geometryErrors(layout, o, allowed, used) {
  const errors = [];
  const segs = [];
  layout.paths.forEach(({ e, d }, i) => {
    const pts = [];
    let x = 0;
    let y = 0;
    for (const [, cmd, v] of d.matchAll(/([MHV])\s*([-\d.]+(?:,[-\d.]+)?)/g)) {
      if (cmd === 'M') [x, y] = v.split(',').map(Number);
      else if (cmd === 'H') x = +v;
      else y = +v;
      pts.push([x, y]);
    }
    const end = pts[pts.length - 1];
    const name = `${e.from} -> ${e.to}`;
    const bus = e.label ? `${e.to}|${e.label}|${e.tone ?? ''}` : `edge${i}`;
    for (let k = 1; k < pts.length; k++) {
      const [x1, y1] = pts[k - 1];
      const [x2, y2] = pts[k];
      if (x1 === x2 && y1 !== y2) segs.push({ i, name, bus, end, v: true, x: x1, lo: Math.min(y1, y2), hi: Math.max(y1, y2) });
      else if (y1 === y2 && x1 !== x2) segs.push({ i, name, bus, end, v: false, y: y1, lo: Math.min(x1, x2), hi: Math.max(x1, x2) });
    }
  });
  const where = o === 'h' ? 'left-to-right' : 'top-down';
  for (let p = 0; p < segs.length; p++) {
    for (let q = p + 1; q < segs.length; q++) {
      const a = segs[p];
      const b = segs[q];
      if (a.i === b.i || a.bus === b.bus) continue;
      if (a.v && b.v) {
        const overlap = Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo);
        const gap = Math.abs(a.x - b.x);
        if (overlap > 0 && gap < MIN_GAP) errors.push(`${where}: vertical segments of ${a.name} and ${b.name} are ${gap}px apart over ${overlap}px (need >= ${MIN_GAP})`);
      } else if (a.v !== b.v) {
        const [v, h] = a.v ? [a, b] : [b, a];
        if (v.x > h.lo && v.x < h.hi && h.y > v.lo && h.y < v.hi) {
          const near = (end) => Math.hypot(end[0] - v.x, end[1] - h.y) <= ARROW_NEAR;
          const key = pairKey(v.name, h.name);
          if (allowed.has(key)) used.add(key);
          else if (!near(v.end) && !near(h.end)) errors.push(`${where}: ${v.name} crosses ${h.name} at (${v.x}, ${h.y}) with no arrowhead within ${ARROW_NEAR}px`);
        }
      }
    }
  }
  return errors;
}

function svgFor(layout, spec, slug, o, desc) {
  const id = `dg-${slug}-${o}`;
  const marker = (k, fill) => `<marker id="${id}-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="${fill}"/></marker>`;
  // Ink edges first, refusal routes on top so they read through any crossing.
  const ordered = [...layout.paths.filter((p) => p.e.tone !== 'refusal'), ...layout.paths.filter((p) => p.e.tone === 'refusal')];
  return [
    `<svg class="diagram diagram-${o}" data-diagram="${esc(slug)}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.W} ${layout.H}" width="${layout.W}" height="${layout.H}" role="img" aria-labelledby="${id}-title" aria-describedby="${id}-desc">`,
    `<title id="${id}-title">${esc(spec.title)}</title>`,
    `<desc id="${id}-desc">${esc(desc)}</desc>`,
    `<defs>${marker('a', C.ink)}${marker('r', C.accent)}</defs>`,
    `<g class="dg-edges">${ordered.map((p) => pathSvg(p.d, p.e, id)).join('')}</g>`,
    `<g class="dg-nodes">${layout.nodes.map((n) => nodeSvg(n, layout.g, (layout.g.h + (o === 'v' ? layout.g.rowGap : layout.g.colGap)) / 2 - 1)).join('')}</g>`,
    `<g class="dg-labels">${layout.labels.map((l) => labelSvg(l, layout.g)).join('')}</g>`,
    '</svg>',
  ].join('\n');
}

export function renderDiagram(spec, slug) {
  const errors = validate(spec);
  if (errors.length) return { svg: '', errors };
  const label = Object.fromEntries(spec.nodes.map((n) => [n.id, n.label]));
  // <desc>: one sentence per node with outgoing edges, naming every branch and its condition.
  const sentences = [...spec.nodes].sort((p, q) => p.row - q.row || p.col - q.col).map((n) => {
    const outs = spec.edges.filter((e) => e.from === n.id);
    if (!outs.length) return '';
    const cond = (e) => (e.label ? ` (${flat(e.label)})` : '');
    const loops = outs.filter((e) => e.to === e.from).map((e) => `repeats itself${cond(e)}`);
    const goes = outs.filter((e) => e.to !== e.from).map((e) => `${label[e.to]}${cond(e)}`);
    return `${n.label} ${[...loops, goes.length ? `goes to ${joinOr(goes)}` : ''].filter(Boolean).join(' or ')}.`;
  }).filter(Boolean);
  const desc = [flat(spec.summary), ...sentences].filter(Boolean).join(' ');
  const v = layoutVertical(spec);
  // "horizontal": false draws top-down only, at every width (the page's figure carries
  // .diagram-figure-v); for a graph whose side lines the left-to-right layout cannot separate.
  const hOn = spec.horizontal !== false;
  const h = hOn ? layoutHorizontal(spec) : { errors: [], paths: [] };
  const names = new Set(spec.edges.map((e) => `${e.from} -> ${e.to}`));
  const allowed = new Set();
  const geo = [...h.errors];
  for (const c of spec.allowCrossings ?? []) {
    const [m, n] = c.edges ?? [];
    if (!names.has(m) || !names.has(n) || !c.why) geo.push(`allowCrossings entry ${JSON.stringify(c.edges)} must name two edges ("from -> to") and give "why"`);
    else allowed.add(pairKey(m, n));
  }
  const used = new Set();
  geo.push(...geometryErrors(h, 'h', allowed, used), ...geometryErrors(v, 'v', allowed, used));
  for (const key of allowed) if (!used.has(key)) geo.push(`allowCrossings lists ${key}, but those edges no longer cross; remove the entry`);
  if (geo.length) return { svg: '', errors: geo };
  return { svg: hOn ? `${svgFor(h, spec, slug, 'h', desc)}\n${svgFor(v, spec, slug, 'v', desc)}` : svgFor(v, spec, slug, 'v', desc), errors: [] };
}
