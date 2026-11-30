// traces.mjs — recorded runs through a diagram (DYNAMIC.md D1). Zero dependencies.
// Called by build.mjs (validate + render) and check.mjs (validate again, against dist/).
//
// content/traces/<slug>.json, one per diagram:
//   { _source, traces: [{ id, label, kind: run|fixture,
//                         source: { file, url?, item, more?: [{ file, url?, what }] },
//                         outcome, steps: [{ node, note }], export_path? }],
//     export_nodes?: { "<graph node>": ["<diagram node id>", ...] },
//     stage_nodes?: { "<guardrail stage>": "<diagram node id>" },
//     loop: "<trace id>" (required with traces: the default run the D4 dot follows, the
//            answered or successful one),
//     none?: "why there are no traces" (required when traces is empty) }
// A `url` must be a GitHub blob link pinned to a full commit sha and end in its `file`.
// `export_nodes` ties a repo's own node-path export to the diagram: each mapped diagram node's
// `fn` must name its graph node, every non-io node must be mapped once, and every trace needs an
// `export_path` (copied from the export) equal to its steps with io nodes left out and runs of
// diagram nodes that share one graph node folded into it (a node repeated on a self-loop stays).
// `stage_nodes` names, per guardrail stage in the export, a diagram node that a trace includes
// if and only if its `export_stage` (copied from the export's guardrail_stage) is that stage.
// Folding can't tell Input checks alone from Input checks + Scope classifier; this rule can.
// A trace is a path through the diagram: every step names a node of the spec, and each pair of
// consecutive steps must be an edge of the spec (a repeated node needs a self-loop edge).
//
// Page output, for `<!-- @runs slug -->`: a "Recorded runs" list that works without JS: for each
// trace its label, source (file · item), outcome and the steps as an ordered list. For the page as
// a whole: one <script type="application/json" id="diagram-data"> (data only, never executed, so
// the CSP's script-src 'self' is untouched) with each diagram's nodes, edges and traces for site.js.

const KINDS = { run: 'Recorded run', fixture: 'Test fixture' };
const ID_RE = /^[A-Za-z0-9_-]+$/;
const PINNED_RE = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/blob\/[0-9a-f]{40}\/\S+$/;
const urlErrors = (name, o) => (o?.url === undefined ? [] : !PINNED_RE.test(o.url) || !o.url.endsWith(`/${o.file}`)
  ? [`${name}: url ${JSON.stringify(o.url)} must be a GitHub blob link pinned to a full commit sha, ending in /${o.file}`] : []);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const str = (v) => typeof v === 'string' && v.trim() !== '';

// Kind label for a step row, as on the pages' own step lists: io nodes are In, or Out when no
// edge leaves them.
export function kindLabel(spec, node) {
  if (node.kind === 'model') return 'Model';
  if (node.kind === 'code') return 'Code';
  if (node.kind === 'store') return 'Store';
  return spec.edges.some((e) => e.from === node.id) ? 'In' : 'Out';
}

// Node details the diagram must carry: `file` and `fn` on every node except In/Out terminals.
export function nodeDetailErrors(spec) {
  return (spec.nodes ?? []).filter((n) => n.kind !== 'io' && (!str(n.file) || !str(n.fn)))
    .map((n) => `node "${n.id}" needs "file" and "fn" (the code that runs this step)`);
}

// A diagram of code in THIS repo (A4, Sri's request path) names it in `at_file` and gives every non-io
// node `at`: a line of code that occurs exactly once in at_file, or [call, line] where `call` occurs once
// in at_file and `line` occurs once after it in the file's text of the function `call` invokes. The nodes,
// taken by row, must appear in that file in the same order (compared as [position, inner position]), each
// node's `file` must exist here and define the function its `fn` starts with. So the drawing fails the
// build when the code's order changes. `read(path)` returns a file's text or null.
export function codeOrderErrors(spec, read) {
  if (spec.at_file === undefined) return [];
  const errors = [];
  const src = read(spec.at_file);
  if (src === null) return [`at_file "${spec.at_file}" does not exist in this repo`];
  const once = (text, s, where) => {
    const i = text.indexOf(s);
    if (i < 0) { errors.push(`${where}: ${JSON.stringify(s)} is not in ${spec.at_file}`); return -1; }
    if (text.indexOf(s, i + 1) >= 0) { errors.push(`${where}: ${JSON.stringify(s)} occurs more than once in ${spec.at_file}`); return -1; }
    return i;
  };
  let prev = null;
  for (const n of [...(spec.nodes ?? [])].sort((p, q) => p.row - q.row || p.col - q.col)) {
    if (n.kind === 'io') continue;
    const where = `node "${n.id}"`;
    const at = n.at;
    if (!Array.isArray(at) || !at.length || at.length > 2 || !at.every((s) => typeof s === 'string' && s.trim())) { errors.push(`${where} needs "at": [line] or [call, line in the called function]`); continue; }
    const own = n.file && read(n.file);
    const name = /^[A-Za-z_$][\w$]*/.exec(n.fn ?? '')?.[0];
    if (own === null || own === undefined) errors.push(`${where}: file "${n.file}" does not exist in this repo`);
    else if (!name || !new RegExp(`\\bfunction\\s+${name}\\b|\\b(?:const|let)\\s+${name}\\s*=`).test(own)) errors.push(`${where}: fn "${n.fn}" names no function defined in ${n.file}`);
    const p0 = once(src, at[0], where);
    if (p0 < 0) continue;
    let pos = [p0, -1];
    if (at.length === 2) {
      const callee = /([A-Za-z_$][\w$]*)\s*\(\s*[^()]*$/.exec(at[0])?.[1];
      const def = callee ? new RegExp(`function\\s+${callee}\\s*\\(`).exec(src) : null;
      if (!def) { errors.push(`${where}: ${JSON.stringify(at[0])} calls no function defined in ${spec.at_file}`); continue; }
      const end = src.indexOf('\n}\n', def.index);
      const body = src.slice(def.index, end < 0 ? undefined : end);
      const i = body.indexOf(at[1]);
      if (i < 0 || body.indexOf(at[1], i + 1) >= 0) { errors.push(`${where}: ${JSON.stringify(at[1])} must occur exactly once in ${callee}()`); continue; }
      pos = [p0, i];
    }
    if (prev && (pos[0] < prev.pos[0] || (pos[0] === prev.pos[0] && pos[1] <= prev.pos[1]))) errors.push(`${where} is drawn after "${prev.id}" but runs before it in ${spec.at_file}`);
    prev = { id: n.id, pos };
  }
  return errors;
}

export function validateTraces(spec, data) {
  const errors = [];
  if (!data || typeof data !== 'object' || !Array.isArray(data.traces)) return ['needs a "traces" array'];
  const nodes = new Map((spec.nodes ?? []).map((n) => [n.id, n]));
  const edges = new Set((spec.edges ?? []).map((e) => `${e.from} -> ${e.to}`));
  if (!data.traces.length && !str(data.none)) errors.push('has no traces: give "none", the reason, which the page shows');
  if (data.traces.length && data.none !== undefined) errors.push('has traces and "none"; drop "none"');
  if (data.traces.length && !data.traces.some((t) => t && t.id === data.loop)) errors.push(`needs "loop": the id of the trace the looping dot follows (one of ${data.traces.map((t) => t?.id).join(', ')}), got ${JSON.stringify(data.loop)}`);
  if (!data.traces.length && data.loop !== undefined) errors.push('has "loop" but no traces; drop "loop"');
  const ids = new Set();
  data.traces.forEach((t, i) => {
    const name = `trace ${JSON.stringify(t?.id ?? i)}`;
    if (!t || typeof t !== 'object') { errors.push(`${name} is not an object`); return; }
    if (!str(t.id) || !ID_RE.test(t.id)) errors.push(`${name} needs an "id" of letters, digits, _ or -`);
    else if (ids.has(t.id)) errors.push(`${name}: duplicate id`);
    ids.add(t.id);
    if (!str(t.label)) errors.push(`${name} needs a "label"`);
    if (!KINDS[t.kind]) errors.push(`${name} needs "kind": ${Object.keys(KINDS).join(' or ')}`);
    if (!str(t.outcome)) errors.push(`${name} needs an "outcome"`);
    if (!t.source || !str(t.source.file) || !str(t.source.item)) errors.push(`${name} has no source: needs "source": { "file", "item" }`);
    for (const m of t.source?.more ?? []) if (!str(m?.file) || !str(m?.what)) errors.push(`${name}: every "source.more" entry needs "file" and "what"`);
    errors.push(...urlErrors(`${name} source`, t.source), ...(t.source?.more ?? []).flatMap((m) => urlErrors(`${name} source.more`, m)));
    if (!Array.isArray(t.steps) || t.steps.length < 2) { errors.push(`${name} needs at least two "steps"`); return; }
    t.steps.forEach((s, k) => {
      if (!nodes.has(s?.node)) errors.push(`${name}, step ${k + 1}: unknown node "${s?.node}"`);
      if (!str(s?.note)) errors.push(`${name}, step ${k + 1} (${s?.node}): needs a "note" saying what happened there in this run`);
      if (k && nodes.has(s?.node) && nodes.has(t.steps[k - 1]?.node) && !edges.has(`${t.steps[k - 1].node} -> ${s.node}`)) {
        errors.push(`${name}, steps ${k}–${k + 1}: no edge ${t.steps[k - 1].node} -> ${s.node} in the diagram`);
      }
    });
  });
  if (data.export_nodes !== undefined) errors.push(...exportErrors(spec, data));
  return errors;
}

// The export map and each trace's export_path (see the header).
function exportErrors(spec, data) {
  const errors = [];
  const nodes = new Map((spec.nodes ?? []).map((n) => [n.id, n]));
  const graphOf = new Map();
  for (const [g, ids] of Object.entries(data.export_nodes ?? {})) {
    if (!Array.isArray(ids) || !ids.length) { errors.push(`export_nodes "${g}" needs a list of diagram node ids`); continue; }
    for (const id of ids) {
      const n = nodes.get(id);
      if (!n || n.kind === 'io') { errors.push(`export_nodes "${g}" names "${id}", which is not a non-io node of the diagram`); continue; }
      if (graphOf.has(id)) errors.push(`export_nodes maps diagram node "${id}" twice`);
      graphOf.set(id, g);
      if (!new RegExp(`(^|[^A-Za-z0-9_])${g.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9_])`).test(n.fn ?? '')) errors.push(`export_nodes "${g}" -> "${id}": its fn "${n.fn}" does not name ${g}`);
    }
  }
  for (const n of nodes.values()) if (n.kind !== 'io' && !graphOf.has(n.id)) errors.push(`export_nodes does not map diagram node "${n.id}"`);
  for (const t of data.traces) {
    const name = `trace ${JSON.stringify(t?.id)}`;
    if (!Array.isArray(t?.export_path) || !t.export_path.length) { errors.push(`${name} needs "export_path" (the path recorded in the export)`); continue; }
    const folded = [];
    let prev = null;
    for (const s of t.steps ?? []) {
      const g = graphOf.get(s?.node);
      if (!g) { prev = null; continue; }
      if (!(prev && prev.g === g && prev.node !== s.node)) folded.push(g);
      prev = { g, node: s.node };
    }
    if (folded.join(' > ') !== t.export_path.join(' > ')) errors.push(`${name}: steps give ${folded.join(' > ')}, export_path is ${t.export_path.join(' > ')}`);
  }
  for (const [stage, id] of Object.entries(data.stage_nodes ?? {})) {
    if (!nodes.has(id)) { errors.push(`stage_nodes "${stage}" names "${id}", which is not a node of the diagram`); continue; }
    for (const t of data.traces) {
      const name = `trace ${JSON.stringify(t?.id)}`;
      if (!str(t?.export_stage)) { errors.push(`${name} needs "export_stage" (the export's guardrail_stage)`); continue; }
      const has = (t.steps ?? []).some((s) => s?.node === id);
      if (has !== (t.export_stage === stage)) errors.push(`${name}: export_stage is ${t.export_stage}, so it must ${has ? 'not ' : ''}include the "${id}" step (included if and only if the stage is ${stage})`);
    }
  }
  return errors;
}

// The no-JS list. Ids: runs-<slug> on the section heading, run-<slug>-<trace id> on each run.
export function renderRuns(spec, data, slug) {
  const nodes = new Map(spec.nodes.map((n) => [n.id, n]));
  const head = `<h4 class="steps-title" id="runs-${esc(slug)}">Recorded runs</h4>`;
  if (!data.traces.length) return `<section class="runs" aria-labelledby="runs-${esc(slug)}">\n${head}\n<p class="runs-none">${esc(data.none)}</p>\n</section>`;
  const code = (s) => `<code>${esc(s)}</code>`;
  const file = (o) => (o.url ? `<a href="${esc(o.url)}">${code(o.file)}</a>` : code(o.file));
  const runs = data.traces.map((t) => {
    const more = (t.source.more ?? []).map((m) => `<li>${file(m)}: ${esc(m.what)}</li>`).join('');
    const steps = t.steps.map((s) => {
      const n = nodes.get(s.node);
      return `<li data-node="${esc(n.id)}"><span class="label label-xs">${kindLabel(spec, n)}</span><span class="step-name">${esc(n.label)}</span><span class="step-note">${esc(s.note)}</span></li>`;
    }).join('\n');
    return [`<li class="run" id="run-${esc(slug)}-${esc(t.id)}" data-trace="${esc(t.id)}">`,
      `<h5 class="run-label">${esc(t.label)}</h5>`,
      '<dl class="run-meta">',
      `<div><dt class="label label-xs">Source</dt><dd>${KINDS[t.kind]}: ${file(t.source)} · ${code(t.source.item)}${more ? `<ul class="run-more">${more}</ul>` : ''}</dd></div>`,
      `<div><dt class="label label-xs">Outcome</dt><dd>${esc(t.outcome)}</dd></div>`,
      '</dl>',
      `<ol class="steps run-steps" aria-label="Steps of: ${esc(t.label)}">\n${steps}\n</ol>`,
      '</li>'].join('\n');
  }).join('\n');
  return [`<section class="runs" aria-labelledby="runs-${esc(slug)}">`, head,
    '<p class="runs-intro">Each run is a path through the diagram above, taken from a run record or a test fixture in the repo. Source names the file and the item.</p>',
    `<ol class="runs-list">\n${runs}\n</ol>`, '</section>'].join('\n');
}

// What site.js will read: per diagram, its nodes (with file and fn), edges and traces.
export function diagramData(spec, data) {
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
  return {
    title: spec.title,
    nodes: Object.fromEntries(spec.nodes.map((n) => [n.id, pick(n, ['label', 'sub', 'kind', 'file', 'fn'])])),
    edges: spec.edges.map((e) => pick(e, ['from', 'to', 'label', 'conditional', 'tone'])),
    traces: data.traces,
    ...(data.loop ? { loop: data.loop } : {}),
    ...(data.none ? { none: data.none } : {}),
  };
}

// The page's data block. "<" is escaped so no string can close the <script>.
export const dataBlock = (byslug) => `<script type="application/json" id="diagram-data">${JSON.stringify({ version: 1, diagrams: byslug }).replace(/</g, '\\u003c')}</script>`;
