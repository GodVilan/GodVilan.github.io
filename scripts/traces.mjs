// traces.mjs — recorded runs through a diagram (DYNAMIC.md D1). Zero dependencies.
// Called by build.mjs (validate + render) and check.mjs (validate again, against dist/).
//
// content/traces/<slug>.json, one per diagram:
//   { _source, traces: [{ id, label, kind: run|fixture, source: { file, item, more?: [{ file, what }] },
//                         outcome, steps: [{ node, note }] }],
//     none?: "why there are no traces" (required when traces is empty) }
// A trace is a path through the diagram: every step names a node of the spec, and each pair of
// consecutive steps must be an edge of the spec (a repeated node needs a self-loop edge).
//
// Page output, for `<!-- @runs slug -->`: a "Recorded runs" list that works without JS: for each
// trace its label, source (file · item), outcome and the steps as an ordered list. For the page as
// a whole: one <script type="application/json" id="diagram-data"> (data only, never executed, so
// the CSP's script-src 'self' is untouched) with each diagram's nodes, edges and traces for site.js.

const KINDS = { run: 'Recorded run', fixture: 'Test fixture' };
const ID_RE = /^[A-Za-z0-9_-]+$/;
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

export function validateTraces(spec, data) {
  const errors = [];
  if (!data || typeof data !== 'object' || !Array.isArray(data.traces)) return ['needs a "traces" array'];
  const nodes = new Map((spec.nodes ?? []).map((n) => [n.id, n]));
  const edges = new Set((spec.edges ?? []).map((e) => `${e.from} -> ${e.to}`));
  if (!data.traces.length && !str(data.none)) errors.push('has no traces: give "none", the reason, which the page shows');
  if (data.traces.length && data.none !== undefined) errors.push('has traces and "none"; drop "none"');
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
    if (!Array.isArray(t.steps) || t.steps.length < 2) { errors.push(`${name} needs at least two "steps"`); return; }
    t.steps.forEach((s, k) => {
      if (!nodes.has(s?.node)) errors.push(`${name}, step ${k + 1}: unknown node "${s?.node}"`);
      if (!str(s?.note)) errors.push(`${name}, step ${k + 1} (${s?.node}): needs a "note" saying what happened there in this run`);
      if (k && nodes.has(s?.node) && nodes.has(t.steps[k - 1]?.node) && !edges.has(`${t.steps[k - 1].node} -> ${s.node}`)) {
        errors.push(`${name}, steps ${k}–${k + 1}: no edge ${t.steps[k - 1].node} -> ${s.node} in the diagram`);
      }
    });
  });
  return errors;
}

// The no-JS list. Ids: runs-<slug> on the section heading, run-<slug>-<trace id> on each run.
export function renderRuns(spec, data, slug) {
  const nodes = new Map(spec.nodes.map((n) => [n.id, n]));
  const head = `<h4 class="steps-title" id="runs-${esc(slug)}">Recorded runs</h4>`;
  if (!data.traces.length) return `<section class="runs" aria-labelledby="runs-${esc(slug)}">\n${head}\n<p class="runs-none">${esc(data.none)}</p>\n</section>`;
  const code = (s) => `<code>${esc(s)}</code>`;
  const runs = data.traces.map((t) => {
    const more = (t.source.more ?? []).map((m) => `<li>${code(m.file)}: ${esc(m.what)}</li>`).join('');
    const steps = t.steps.map((s) => {
      const n = nodes.get(s.node);
      return `<li data-node="${esc(n.id)}"><span class="label label-xs">${kindLabel(spec, n)}</span><span class="step-name">${esc(n.label)}</span><span class="step-note">${esc(s.note)}</span></li>`;
    }).join('\n');
    return [`<li class="run" id="run-${esc(slug)}-${esc(t.id)}" data-trace="${esc(t.id)}">`,
      `<h5 class="run-label">${esc(t.label)}</h5>`,
      '<dl class="run-meta">',
      `<div><dt class="label label-xs">Source</dt><dd>${KINDS[t.kind]}: ${code(t.source.file)} · ${code(t.source.item)}${more ? `<ul class="run-more">${more}</ul>` : ''}</dd></div>`,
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
    ...(data.none ? { none: data.none } : {}),
  };
}

// The page's data block. "<" is escaped so no string can close the <script>.
export const dataBlock = (byslug) => `<script type="application/json" id="diagram-data">${JSON.stringify({ version: 1, diagrams: byslug }).replace(/</g, '\\u003c')}</script>`;
