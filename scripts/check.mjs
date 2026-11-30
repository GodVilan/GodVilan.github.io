// check.mjs — integrity, accessibility-basics and link checks on dist/. Zero dependencies.
// Run after `npm run build`. Exits 1 on any error; warnings do not fail.

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, sep, posix as pp } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { validateTraces, nodeDetailErrors, diagramData, codeOrderErrors } from './traces.mjs';
import { buildIndex, evalErrors, leaks, INDEX_FILE, EVALS_FILE, CONTACT, NOT_INDEXED } from './assistant-index.mjs';
import { createHash } from 'node:crypto';
import { worstCaseNano, worstPromptBytes } from '../api/_lib/assistant.mjs';
import { computeMetrics, readingErrors, readingPathFor, unread, factValues, ceilingFacts, latencyErrors, latestFile, EVAL_FACTS, LATENCY_FACTS, OUT_DIR, CEILING_NOTE, STRATUM_N } from './eval-metrics.mjs';
import { createBm25 } from './bm25.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const ORIGIN = 'https://srikanthreddynandireddy.me';
const MAX_PAGE_BYTES = 200 * 1024;
// D2 (CLAUDE.md §4): the one script, deferred, from 'self', under 10 KB gzipped.
const SITE_JS = '/assets/js/site.js';
const MAX_JS_GZIP = 10 * 1024;
// A3 (ASSISTANT.md): Sri. Every page loads ask.js (deferred): it asks GET /api/ask whether Sri is open
// and only then adds the dock; assistant.js (the panel) is added on demand, never a static <script>.
// The JS-off entry is a <noscript> link to /#contact.
const ASK_JS = '/assets/js/ask.js';
const ASSISTANT_JS = '/assets/js/assistant.js';
const MAX_ASK_GZIP = 2048;
const MAX_ASSISTANT_GZIP = 10 * 1024;
const ASK_LABEL = 'Ask about my work';

// CLAUDE.md §3: banned words in our prose (stems cover -ly / -ness / -ing forms).
const BANNED = [
  /\bproduction[-\s]grade\b/i, /\bproduction[-\s]ready\b/i, /\benterprise[-\s]scale\b/i,
  /\bat scale\b/i, /\bhigh[-\s]throughput\b/i, /\bcutting[-\s]edge\b/i, /\bstate[-\s]of[-\s]the[-\s]art\b/i,
  /\bpassionate(ly)?\b/i, /\bleverag(e|es|ed|ing)\b/i, /\brobust(ly|ness)?\b/i, /\bseamless(ly)?\b/i,
];
// Placeholders that must never ship.
const PLACEHOLDERS = [
  [/\{\{/, 'unresolved "{{"'], [/\[WORK AUTHORIZATION\]/, '[WORK AUTHORIZATION]'], [/\[N\]/, '[N]'],
  [/\bTODO\b/, 'TODO'], [/lorem/i, 'lorem'],
];
// Retracted results: shown only inside the audit story (see the per-page rule below).
const RETRACTED = ['sch.v21.retracted'];
// Things CLAUDE.md §3 says never to show.
const FORBIDDEN = [[/href\s*=\s*"tel:/i, 'a tel: link (phone number)'], [/hf\.space/i, 'the old HF Space URL'],
  [/\bcode decides\b/i, 'the old headline ("code decides")']];
// Phase 6 meta rules (CLAUDE.md §6 / PLAN Phase 6).
const MAX_TITLE = 60;
const MAX_DESC = 155;
const HEADLINE = 'The model reads. The code sets the bounds.';
const OG_IMAGE = { path: 'assets/img/og-image.png', width: 1200, height: 630 };
const REQUIRED_META = ['og:type', 'og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt',
  'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image'];
// JSON-LD keys that would put contact details or a location on the page (CLAUDE.md §6).
const LD_FORBIDDEN_KEYS = ['email', 'telephone', 'faxNumber', 'address', 'addressLocality', 'addressRegion',
  'streetAddress', 'postalCode', 'homeLocation', 'workLocation', 'birthPlace'];

const errors = [];
const warnings = [];
const err = (f, m) => errors.push(`${f}: ${m}`);
const warn = (f, m) => warnings.push(`${f}: ${m}`);

if (!existsSync(DIST)) { console.error('check: dist/ not found. Run `npm run build` first.'); process.exit(1); }

const posix = (p) => p.split(sep).join('/');
const walk = (dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
const files = walk(DIST).map((f) => posix(relative(DIST, f))).sort();
const read = (rel) => readFileSync(join(DIST, rel), 'utf8');
const lineOf = (s, i) => s.slice(0, i).split('\n').length;
const snippet = (s, i, n) => s.slice(Math.max(0, i - 30), i + n + 30).replace(/\s+/g, ' ').trim();
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

// Visible prose of an HTML page: text nodes plus human-readable attribute values.
function proseOf(html) {
  const attrs = [...html.matchAll(/\s(?:alt|title|content|aria-label|placeholder)\s*=\s*"([^"]*)"/gi)].map((m) => m[1]);
  const text = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  return [text, ...attrs].join(' \n ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

// Resolve a URL found in `fromRel` to a dist/ file. Returns null for external/non-file URLs.
function resolve(fromRel, raw) {
  let u = raw.trim();
  if (u.startsWith(ORIGIN)) u = u.slice(ORIGIN.length) || '/';
  if (!u || u.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(u)) return null;
  const [beforeHash, frag = ''] = u.split('#');
  const path = beforeHash.split('?')[0];
  if (!path) return { file: fromRel, frag, same: true };
  let abs;
  try { abs = decodeURIComponent(path.startsWith('/') ? path : pp.join(pp.dirname('/' + fromRel), path)); }
  catch { return { file: null, frag }; }
  const cands = abs.endsWith('/') ? [abs + 'index.html'] : [abs, abs + '.html', abs + '/index.html'];
  const hit = cands.map((c) => c.replace(/^\/+/, '')).find((c) => existsSync(join(DIST, c)) && statSync(join(DIST, c)).isFile());
  return { file: hit ?? null, frag };
}

const idCache = new Map();
const idsOf = (rel) => {
  if (!idCache.has(rel)) idCache.set(rel, new Set([...read(rel).matchAll(/\sid\s*=\s*"([^"]+)"/g)].map((m) => m[1])));
  return idCache.get(rel);
};

// ---- facts.json itself
const facts = JSON.parse(readFileSync(join(ROOT, 'content', 'facts.json'), 'utf8')).facts;
for (const [id, f] of Object.entries(facts)) {
  if (!f.source || !String(f.source).trim()) err('content/facts.json', `fact "${id}" has no source`);
  if (!['verified', 'unverified', 'todo'].includes(f.status)) err('content/facts.json', `fact "${id}" has unknown status "${f.status}"`);
  if (f.status !== 'todo' && !String(f.value ?? '').trim()) err('content/facts.json', `fact "${id}" is ${f.status} but has no value`);
}

// ---- facts used by pages (from the build manifest)
const manifestPath = join(ROOT, '.build', 'manifest.json');
const usedBy = new Map();
if (!existsSync(manifestPath)) err('.build/manifest.json', 'missing. Run `npm run build` first.');
else {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  for (const [page, p] of Object.entries(manifest.pages)) {
    if (!files.includes(page)) err(page, 'listed in the build manifest but missing from dist/ (stale build?)');
    for (const id of p.facts) usedBy.set(id, [...(usedBy.get(id) ?? []), page]);
  }
}
const factCount = { verified: 0, unverified: 0, todo: 0 };
for (const [id, pages] of usedBy) {
  const f = facts[id];
  if (!f) { err(pages.join(', '), `uses unknown fact "${id}"`); continue; }
  factCount[f.status] = (factCount[f.status] ?? 0) + 1;
  if (f.status === 'todo') err(pages.join(', '), `uses fact "${id}" whose status is todo (Srikanth must supply it)`);
  if (f.status === 'unverified') warn(pages.join(', '), `uses unverified fact "${id}" (${f.source})`);
}

// ---- text files: placeholders, banned words, forbidden content
const htmlFiles = files.filter((f) => f.endsWith('.html'));
const textFiles = files.filter((f) => /\.(html|txt|xml)$/.test(f) && !f.startsWith('assets/'));
for (const rel of textFiles) {
  const raw = read(rel);
  for (const [re, label] of PLACEHOLDERS) {
    const m = re.exec(raw);
    if (m) err(rel, `placeholder ${label} at line ${lineOf(raw, m.index)}: "${snippet(raw, m.index, m[0].length)}"`);
  }
  for (const [re, label] of FORBIDDEN) {
    const m = re.exec(raw);
    if (m) err(rel, `${label} at line ${lineOf(raw, m.index)}`);
  }
  // JSON-LD strings are prose too (proseOf drops <script>).
  const ld = [...raw.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n');
  const prose = rel.endsWith('.html') ? proseOf(raw) + '\n' + ld : raw;
  for (const re of BANNED) {
    const m = re.exec(prose);
    if (m) err(rel, `banned word "${m[0]}": "${snippet(prose, m.index, m[0].length)}"`);
  }
  // Plain-text files (llms.txt, robots.txt) carry no audit story: no retracted value at all.
  if (rel.endsWith('.txt')) {
    for (const id of RETRACTED) {
      const v = facts[id]?.value;
      if (v && new RegExp(`(?<![\\d.])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d])`).test(raw)) err(rel, `retracted value ${v} (${id}) appears`);
    }
  }
}

// ---- Phase 6 helpers
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const seenTitles = new Map();
const seenDescs = new Map();
const metaContent = (html, key) => {
  const tag = [...html.matchAll(/<meta\s[^>]*>/gi)].map((m) => m[0])
    .find((t) => new RegExp(`\\s(?:property|name)\\s*=\\s*"${key.replace(/[.:]/g, '\\$&')}"`, 'i').test(t));
  const m = tag && tag.match(/\scontent\s*=\s*"([^"]*)"/i);
  return m ? decode(m[1]) : null;
};
function findKeys(node, keys, path = '') {
  if (!node || typeof node !== 'object') return [];
  return Object.entries(node).flatMap(([k, v]) => [...(keys.includes(k) ? [path + k] : []), ...findKeys(v, keys, `${path}${k}.`)]);
}
function checkMeta(rel, html, title, desc, canon) {
  const t = title ? decode(title[1].trim()) : '';
  const d = desc ? decode((desc[0].match(/content\s*=\s*"([^"]*)"/i) || [, ''])[1]) : '';
  if (t.length > MAX_TITLE) err(rel, `<title> is ${t.length} characters (max ${MAX_TITLE}): "${t}"`);
  if (d.length > MAX_DESC) err(rel, `meta description is ${d.length} characters (max ${MAX_DESC}): "${d}"`);
  if (t) seenTitles.set(t, [...(seenTitles.get(t) ?? []), rel]);
  if (d) seenDescs.set(d, [...(seenDescs.get(d) ?? []), rel]);
  if (rel === 'index.html' && !d.includes(HEADLINE)) err(rel, `homepage meta description must carry the headline "${HEADLINE}"`);

  for (const key of REQUIRED_META) if (!metaContent(html, key)) err(rel, `missing <meta> ${key}`);
  const href = canon && (canon[0].match(/href\s*=\s*"([^"]+)"/i) || [])[1];
  if (metaContent(html, 'og:url') && metaContent(html, 'og:url') !== href) err(rel, 'og:url differs from the canonical link');
  if (metaContent(html, 'og:title') && metaContent(html, 'og:title') !== t) err(rel, 'og:title differs from <title>');
  if (metaContent(html, 'og:description') && metaContent(html, 'og:description') !== d) err(rel, 'og:description differs from the meta description');
  if (metaContent(html, 'twitter:card') && metaContent(html, 'twitter:card') !== 'summary_large_image') err(rel, 'twitter:card should be summary_large_image');
  for (const key of ['og:image', 'twitter:image']) {
    const v = metaContent(html, key);
    if (v && v !== `${ORIGIN}/${OG_IMAGE.path}`) err(rel, `${key} should be ${ORIGIN}/${OG_IMAGE.path}, is ${v}`);
  }

  // JSON-LD: valid JSON; Person on the homepage only, CreativeWork on every case study;
  // no contact details or address anywhere.
  const types = [];
  for (const m of html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(m[1]); } catch (e) { err(rel, `JSON-LD does not parse: ${e.message}`); continue; }
    types.push(data['@type']);
    for (const k of findKeys(data, LD_FORBIDDEN_KEYS)) err(rel, `JSON-LD has forbidden key "${k}" (no email, phone or address)`);
    if (data['@type'] === 'Person') {
      for (const k of ['name', 'url', 'jobTitle', 'sameAs', 'alumniOf']) if (!data[k]) err(rel, `JSON-LD Person needs ${k}`);
      const same = (data.sameAs || []).join(' ');
      for (const host of ['github.com', 'linkedin.com', 'medium.com', 'kaggle.com']) if (!same.includes(host)) err(rel, `JSON-LD Person sameAs has no ${host} URL`);
    }
    if (data['@type'] === 'CreativeWork' && data.url !== href) err(rel, 'JSON-LD CreativeWork url differs from the canonical link');
  }
  const persons = types.filter((x) => x === 'Person').length;
  if (rel === 'index.html' && persons !== 1) err(rel, `needs exactly one JSON-LD Person (has ${persons})`);
  if (rel !== 'index.html' && persons) err(rel, 'JSON-LD Person belongs on the homepage only');
  if (rel.startsWith('work/') && !types.includes('CreativeWork')) err(rel, 'case study needs a JSON-LD CreativeWork');
}

// ---- D1 (DYNAMIC.md): traces and node details. For each page: inline scripts are data only; a
// page with diagrams has exactly one diagram-data block that matches content/ exactly; every
// diagram's content files are valid (node file/fn, trace nodes, edges, sources); and its
// "Recorded runs" list shows every trace (label, source file and item, outcome, steps in order).
const jsonStrings = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(jsonStrings) : []);
const textNorm = (s) => decode(String(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().toLowerCase();
function checkTraces(rel, html, slugs) {
  for (const m of html.matchAll(/<script\b([^>]*)>/gi)) {
    const type = (m[1].match(/\stype\s*=\s*"([^"]*)"/i) || [])[1];
    if (!/\ssrc\s*=/i.test(m[1]) && !['application/json', 'application/ld+json'].includes(type)) err(rel, `inline <script${m[1]}> is not a data block (CSP: script-src 'self'; scripts load from files)`);
  }
  // External scripts: only site.js, deferred; a page with a diagram or the Four Takes strip loads it once.
  const srcs = [...html.matchAll(/<script\b([^>]*)\ssrc\s*=\s*"([^"]*)"([^>]*)>/gi)];
  for (const [, pre, src, post] of srcs) {
    if (src === ASSISTANT_JS) err(rel, `<script src="${src}">: Sri's panel must not load with the page; ${ASK_JS} adds it on demand`);
    else if (src !== SITE_JS && src !== ASK_JS) err(rel, `<script src="${src}">: the only scripts allowed are ${SITE_JS} and ${ASK_JS}`);
    else if (!/\sdefer\b/i.test(pre + ' ' + post)) err(rel, `${src} must load with defer`);
  }
  // A3: ask.js once on every page; at most one JS-off entry, inside <noscript>, a link to /#contact.
  const entries = [...html.matchAll(/<a\b([^>]*\sdata-ask\b[^>]*)>([\s\S]*?)<\/a>/gi)];
  const askLoads = srcs.filter((m) => m[2] === ASK_JS).length;
  if (askLoads !== 1) err(rel, `must load ${ASK_JS} exactly once (Sri's status check; has ${askLoads})`);
  if (entries.length > 1) err(rel, `has ${entries.length} assistant entry links (data-ask); one per page`);
  for (const [whole, attrs, inner] of entries) {
    if (!/\shref="\/#contact"/.test(attrs)) err(rel, 'the assistant entry link (data-ask) must go to /#contact without JS');
    if (inner.replace(/<[^>]+>/g, '').trim() !== ASK_LABEL) err(rel, `the assistant entry link must read "${ASK_LABEL}"`);
    const at = html.indexOf(whole);
    const open = html.lastIndexOf('<noscript>', at);
    if (open < 0 || html.lastIndexOf('</noscript>', at) > open || html.indexOf('</noscript>', at) < 0) err(rel, 'the assistant entry link (data-ask) must sit inside <noscript> (with JS, the dock is the entry)');
  }
  const needs = slugs.length ? 'a diagram' : /<ul class="slates"/.test(html) ? 'the Four Takes strip' : '';
  if (needs && srcs.filter((m) => m[2] === SITE_JS).length !== 1) err(rel, `has ${needs}, so it must load ${SITE_JS} exactly once (has ${srcs.filter((m) => m[2] === SITE_JS).length})`);
  const blocks = [...html.matchAll(/<script\b([^>]*)\bid="diagram-data"([^>]*)>([\s\S]*?)<\/script>/gi)];
  if (!slugs.length) { if (blocks.length) err(rel, 'has a diagram-data block but no diagram'); return; }
  if (blocks.length !== 1) { err(rel, `needs exactly one <script id="diagram-data"> (has ${blocks.length})`); return; }
  const [, pre, post, body] = blocks[0];
  if (!/\stype="application\/json"/.test(pre + post) || /\ssrc\s*=/i.test(pre + post)) err(rel, 'diagram-data must be <script type="application/json"> with no src');
  if (/<\/?script/i.test(body)) err(rel, 'diagram-data contains a raw "<script" or "</script" (escape "<")');
  let data;
  try { data = JSON.parse(body); } catch (e) { err(rel, `diagram-data does not parse: ${e.message}`); return; }
  const prose = jsonStrings(data).join(' \n ');
  for (const re of BANNED) { const m = re.exec(prose); if (m) err(rel, `banned word "${m[0]}" in diagram-data: "${snippet(prose, m.index, m[0].length)}"`); }
  for (const slug of Object.keys(data.diagrams ?? {})) if (!slugs.includes(slug)) err(rel, `diagram-data has "${slug}", which the page does not draw`);
  for (const slug of slugs) {
    const where = `content/traces/${slug}.json`;
    let spec, traces;
    try { spec = JSON.parse(readFileSync(join(ROOT, 'content', 'diagrams', `${slug}.json`), 'utf8')); } catch (e) { err(`content/diagrams/${slug}.json`, e.message); continue; }
    try { traces = JSON.parse(readFileSync(join(ROOT, where), 'utf8')); } catch (e) { err(where, existsSync(join(ROOT, where)) ? e.message : 'missing: every diagram needs a traces file'); continue; }
    for (const m of nodeDetailErrors(spec)) err(`content/diagrams/${slug}.json`, m);
    for (const m of codeOrderErrors(spec, (p) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), 'utf8') : null))) err(`content/diagrams/${slug}.json`, m);
    const bad = validateTraces(spec, traces);
    for (const m of bad) err(where, m);
    if (bad.length) continue;
    const got = data.diagrams?.[slug];
    if (!got) { err(rel, `diagram-data has no entry for "${slug}"`); continue; }
    for (const [id, n] of Object.entries(got.nodes ?? {})) if (n.kind !== 'io' && (!n.file || !n.fn)) err(rel, `diagram-data: node "${slug}/${id}" has no file or fn`);
    if (JSON.stringify(got) !== JSON.stringify(diagramData(spec, traces))) err(rel, `diagram-data for "${slug}" differs from content/diagrams and ${where} (stale build?)`);

    // The no-JS list.
    const sec = html.match(new RegExp(`<section class="runs" aria-labelledby="runs-${slug}">([\\s\\S]*?)</section>`));
    if (!sec) { err(rel, `diagram "${slug}" has no "Recorded runs" section (id runs-${slug})`); continue; }
    if (!traces.traces.length) {
      if (!textNorm(sec[1]).includes(textNorm(traces.none))) err(rel, `"${slug}" has no traces, and the page does not say why (the "none" text)`);
      continue;
    }
    const runs = sec[1].split(/(?=<li class="run" )/).slice(1);
    const shown = runs.map((r) => (r.match(/^<li class="run" id="run-[^"]*" data-trace="([^"]*)"/) || [])[1]);
    const want = traces.traces.map((t) => t.id);
    if (shown.join() !== want.join()) { err(rel, `"${slug}" Recorded runs shows [${shown.join(', ')}], traces file has [${want.join(', ')}]`); continue; }
    const label = Object.fromEntries(spec.nodes.map((n) => [n.id, n.label]));
    traces.traces.forEach((t, i) => {
      const r = runs[i];
      const meta = textNorm(r.split('<ol class="steps run-steps"')[0]);
      for (const [what, v] of [['label', t.label], ['source file', t.source.file], ['source item', t.source.item], ['outcome', t.outcome]]) {
        if (!meta.includes(textNorm(v))) err(rel, `"${slug}" run "${t.id}" does not show its ${what}: "${v}"`);
      }
      const ol = r.match(/<ol class="steps run-steps"[^>]*>([\s\S]*?)<\/ol>/);
      const items = ol ? [...ol[1].matchAll(/<li data-node="([^"]*)">([\s\S]*?)<\/li>/g)] : [];
      if (items.length !== t.steps.length) { err(rel, `"${slug}" run "${t.id}" lists ${items.length} steps, the trace has ${t.steps.length}`); return; }
      t.steps.forEach((s, k) => {
        const [, node, li] = items[k];
        const txt = textNorm(li);
        if (node !== s.node || !txt.includes(textNorm(label[s.node])) || !txt.includes(textNorm(s.note))) err(rel, `"${slug}" run "${t.id}", step ${k + 1} does not show ${s.node} and its note`);
      });
    });
  }
}

// ---- pages: structure, links, weight
let linksChecked = 0;
let externalSkipped = 0;
let heaviest = { rel: '', bytes: 0 };
const missingFrags = new Map(); // link -> pages; a warning for other links (/#… is an error)
for (const rel of htmlFiles) {
  const html = read(rel);

  const h1s = (html.match(/<h1[\s>]/gi) || []).length;
  if (h1s !== 1) err(rel, `has ${h1s} <h1> elements (needs exactly one)`);
  const title = html.match(/<title>([\s\S]*?)<\/title>/i);
  if (!title || !title[1].trim()) err(rel, 'missing <title>');
  const desc = html.match(/<meta\s[^>]*name\s*=\s*"description"[^>]*>/i);
  if (!desc || !/content\s*=\s*"\s*[^"\s][^"]*"/i.test(desc[0])) err(rel, 'missing meta description');
  const canon = html.match(/<link\s[^>]*rel\s*=\s*"canonical"[^>]*>/i);
  if (!canon || !/href\s*=\s*"[^"]+"/i.test(canon[0])) err(rel, 'missing canonical link');
  checkMeta(rel, html, title, desc, canon);
  // Retracted numbers (CLAUDE.md §3): at most once per page, in prose; never in a title, meta or table.
  for (const id of RETRACTED) {
    const v = facts[id]?.value;
    if (!v) continue;
    const re = new RegExp(`(?<![\\d.])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d])`, 'g');
    const inProse = (proseOf(html.replace(/<head>[\s\S]*?<\/head>/i, '')).match(re) || []).length;
    if (inProse > 1) err(rel, `retracted value ${v} (${id}) appears ${inProse} times; allowed once, in the audit story`);
    const head = (html.match(/<head>[\s\S]*?<\/head>/i) || [''])[0];
    if (re.test(head)) err(rel, `retracted value ${v} (${id}) appears in <head> (title or meta)`);
    re.lastIndex = 0;
    for (const t of html.match(/<table\b[\s\S]*?<\/table>/gi) || []) {
      if (re.test(t)) err(rel, `retracted value ${v} (${id}) appears in a table`);
      re.lastIndex = 0;
    }
  }
  // Diagrams (scripts/diagram.mjs): role="img", a non-empty <title> and <desc>, and every node
  // label also present in the page's own text, so the diagram never carries information alone.
  const diagrams = [...html.matchAll(/<svg\b[^>]*\bdata-diagram="([^"]+)"[^>]*>([\s\S]*?)<\/svg>/gi)];
  if (diagrams.length) {
    const norm = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim().toLowerCase();
    const pageText = norm(proseOf(html.replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')));
    for (const [tag, slug, body] of diagrams) {
      if (!/\srole="img"/.test(tag)) err(rel, `diagram "${slug}" needs role="img"`);
      for (const el of ['title', 'desc']) {
        const m = body.match(new RegExp(`<${el}\\b[^>]*>([\\s\\S]*?)</${el}>`, 'i'));
        if (!m || !m[1].trim()) err(rel, `diagram "${slug}" has no <${el}>`);
      }
      for (const [, label] of body.matchAll(/\sdata-label="([^"]*)"/g)) {
        if (!pageText.includes(norm(label))) err(rel, `diagram "${slug}": node label "${norm(label)}" is not in the page text`);
      }
    }
  }
  checkTraces(rel, html, [...new Set(diagrams.map((d) => d[1]))]);
  // The latin font subset has no arrows: links and buttons use the SVG in src/partials/arrow.html.
  for (const m of html.matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    if (/[←→]|&(larr|rarr);/.test(m[2])) err(rel, `text arrow inside <${m[1]}> at line ${lineOf(html, m.index)}; use <!-- @include arrow -->`);
  }
  // Scroll boxes must be keyboard-scrollable, named regions (axe scrollable-region-focusable).
  for (const m of html.matchAll(/<(div\b[^>]*\bclass="table-scroll[^"]*"[^>]*|pre\b[^>]*)>/gi)) {
    const tag = m[1];
    if (!/\stabindex="0"/.test(tag) || !/\srole="region"/.test(tag) || !/\saria-label="[^"]*\S[^"]*"/.test(tag)) err(rel, `scroll box <${tag.slice(0, 60)}> at line ${lineOf(html, m.index)} needs tabindex="0", role="region" and an aria-label naming what it holds`);
  }
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    if (!/\salt\s*=/i.test(m[0])) err(rel, `<img> without alt at line ${lineOf(html, m.index)}: ${m[0].slice(0, 80)}`);
  }

  const urls = [...html.matchAll(/\s(?:href|src|poster)\s*=\s*"([^"]*)"/gi)].map((m) => m[1]);
  for (const m of html.matchAll(/\ssrcset\s*=\s*"([^"]*)"/gi)) urls.push(...m[1].split(',').map((s) => s.trim().split(/\s+/)[0]));
  for (const u of urls) {
    const r = resolve(rel, u);
    if (!r) { externalSkipped++; continue; }
    linksChecked++;
    if (!r.file) { err(rel, `broken internal link or asset: ${u}`); continue; }
    if (r.frag && r.file.endsWith('.html') && !idsOf(r.file).has(r.frag)) {
      // Links into the homepage (/#…: nav sections, "All work" to a project's card) must land.
      if (u.startsWith('/#')) { err(rel, `link ${u} has no target: no id="${r.frag}" in ${r.file}`); continue; }
      const key = `${u} (no id="${r.frag}" in ${r.file})`;
      missingFrags.set(key, [...(missingFrags.get(key) ?? []), rel]);
    }
  }

  let bytes = Buffer.byteLength(html);
  const subres = [...html.matchAll(/<link\s[^>]*rel\s*=\s*"stylesheet"[^>]*>/gi)].map((m) => (m[0].match(/href\s*=\s*"([^"]+)"/i) || [])[1])
    .concat([...html.matchAll(/<script\s[^>]*src\s*=\s*"([^"]+)"/gi)].map((m) => m[1]));
  for (const u of subres) {
    const r = u && resolve(rel, u);
    if (r && r.file) bytes += statSync(join(DIST, r.file)).size;
  }
  if (bytes > MAX_PAGE_BYTES) err(rel, `weighs ${kb(bytes)} without images and fonts (limit ${kb(MAX_PAGE_BYTES)})`);
  if (bytes > heaviest.bytes) heaviest = { rel, bytes };
}

// ---- Phase 6: unique titles/descriptions, Open Graph, JSON-LD, og-image, llms.txt, robots.txt
for (const [kind, map] of [['title', seenTitles], ['description', seenDescs]]) {
  for (const [v, pages] of map) if (pages.length > 1) err(pages.join(', '), `share the same ${kind}: "${v}"`);
}
if (!existsSync(join(DIST, OG_IMAGE.path))) err(OG_IMAGE.path, 'missing (run `npm run og`)');
else {
  const png = readFileSync(join(DIST, OG_IMAGE.path));
  const isPng = png.subarray(1, 4).toString('latin1') === 'PNG';
  const [w, h] = isPng ? [png.readUInt32BE(16), png.readUInt32BE(20)] : [0, 0];
  if (w !== OG_IMAGE.width || h !== OG_IMAGE.height) err(OG_IMAGE.path, `is ${isPng ? `${w}×${h}` : 'not a PNG'}; needs ${OG_IMAGE.width}×${OG_IMAGE.height}`);
}
const caseFiles = htmlFiles.filter((f) => f.startsWith('work/'));
if (!files.includes('llms.txt')) err('llms.txt', 'missing');
else {
  const llms = read('llms.txt');
  if (!llms.includes(HEADLINE)) err('llms.txt', `does not carry the headline "${HEADLINE}"`);
  for (const f of caseFiles) {
    const u = `${ORIGIN}/${f.replace(/\.html$/, '')}`;
    if (!new RegExp(`\\]\\(${u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`).test(llms)) err('llms.txt', `has no link to ${u}`);
  }
}
if (!files.includes('robots.txt')) err('robots.txt', 'missing');
else {
  const robots = read('robots.txt');
  if (!/^User-agent:\s*\*\s*$/mi.test(robots) || !/^Allow:\s*\/\s*$/mi.test(robots) || /^Disallow:\s*\S/mi.test(robots)) err('robots.txt', 'must allow all (User-agent: *, Allow: /, no Disallow)');
  if (!robots.includes(`Sitemap: ${ORIGIN}/sitemap.xml`)) err('robots.txt', `must point to ${ORIGIN}/sitemap.xml`);
}
if (!files.includes('sitemap.xml')) err('sitemap.xml', 'missing');

for (const [link, pages] of missingFrags) warn(pages.length === htmlFiles.length ? 'every page' : pages.join(', '), `link ${link}`);

// ---- the script budget
const jsRel = SITE_JS.slice(1);
let jsGzip = 0;
if (!files.includes(jsRel)) { if (htmlFiles.some((f) => read(f).includes(SITE_JS))) err(jsRel, 'missing'); }
else {
  jsGzip = gzipSync(readFileSync(join(DIST, jsRel)), { level: 9 }).length;
  if (jsGzip > MAX_JS_GZIP) err(jsRel, `is ${jsGzip} bytes gzipped (limit ${MAX_JS_GZIP})`);
}

// ---- A3: Sri's two scripts. Sizes; no HTML parsing of anything (answers are DOM nodes), no style
// writes (CSP style-src 'self'), no eval, no other origin (the SVG namespace aside); ask.js uses only
// /api/ask (the status) and assistant.js; assistant.js only /api/ask. Storage: only ask.js, only
// localStorage.getItem/setItem of its one auto-open key, value '1'.
const jsSizes = {};
const codeOf = (t) => t.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
const sriCode = {};
for (const [src, max] of [[ASK_JS, MAX_ASK_GZIP], [ASSISTANT_JS, MAX_ASSISTANT_GZIP]]) {
  const rel = src.slice(1);
  if (!files.includes(rel)) { err(rel, 'missing'); continue; }
  const raw = readFileSync(join(DIST, rel));
  jsSizes[src] = gzipSync(raw, { level: 9 }).length;
  if (jsSizes[src] > max) err(rel, `is ${jsSizes[src]} bytes gzipped (limit ${max})`);
  const code = sriCode[src] = codeOf(raw.toString('utf8'));
  for (const [re, what] of [
    [/\b(?:innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|srcdoc)\b|document\.write|DOMParser/, 'parses HTML (build DOM nodes from text only)'],
    [/\.style\b|setAttribute\(\s*['"]style|cssText/, 'writes styles (use classes in site.css)'],
    [/\beval\s*\(|new\s+Function\b|\bsetTimeout\(\s*['"]/, 'evaluates strings as code'],
    [/:\/\/(?!www\.w3\.org\/2000\/svg')/, 'names another origin (connect-src and script-src are \'self\')'],
    [/\b(?:sessionStorage|indexedDB|document\.cookie|caches)\b/, 'stores something in the browser'],
  ]) if (re.test(code)) err(rel, what);
  const storage = [...code.matchAll(/\blocalStorage\b(\.\w+\(\s*\w+)?/g)];
  if (src === ASSISTANT_JS && storage.length) err(rel, 'uses localStorage (only ask.js keeps the auto-open flag)');
  if (src === ASK_JS) {
    if (!/const AUTO_KEY = '[a-z-]+';/.test(code)) err(rel, "must name its one storage key as const AUTO_KEY = '...'");
    for (const m of storage) if (!/^\.(getItem|setItem)\(\s*AUTO_KEY$/.test(m[1] ?? '')) err(rel, `uses localStorage other than getItem/setItem(AUTO_KEY): "${m[0]}"`);
    for (const m of code.matchAll(/setItem\(\s*AUTO_KEY\s*,\s*([^)]*)\)/g)) if (m[1].trim() !== "'1'") err(rel, `stores ${m[1].trim()} under AUTO_KEY (only '1')`);
  }
  const strings = [...code.matchAll(/'(\/[^']*)'/g)].map((m) => m[1]).filter((x) => /^\/(?:assets|api)\//.test(x));
  const allowed = src === ASK_JS ? ['/api/ask', ASSISTANT_JS] : ['/api/ask'];
  for (const x of strings) if (!allowed.includes(x)) err(rel, `refers to ${x}; it may only use ${allowed.join(', ')}`);
  if (!allowed.every((x) => strings.includes(x))) err(rel, `must use ${allowed.join(', ')}`);
}
// No CSS animation may loop forever (WCAG 2.2.2); Sri's ring and bob play 3 cycles.
for (const rel of files.filter((f) => f.endsWith('.css'))) {
  for (const m of read(rel).matchAll(/animation(?:-iteration-count)?\s*:[^;}]*\binfinite\b/g)) err(rel, `an infinite animation ("${m[0]}"): motion must stop by itself within 5 s or have a Pause control`);
}

// ---- stylesheets: url() references
for (const rel of files.filter((f) => f.endsWith('.css'))) {
  const css = read(rel);
  for (const m of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
    const r = resolve(rel, m[1]);
    if (!r) continue;
    linksChecked++;
    if (!r.file) err(rel, `broken url(): ${m[1]}`);
  }
}

// ---- the assistant (ASSISTANT.md A1): its index, config and eval set
// The index is rebuilt from dist/ and must match api/_assistant/index.json (the index rules run
// again inside buildIndex); no copy of it may be in dist/, which is what Vercel serves.
const assistantSummary = [];
const sriChips = []; // A3: '"Flagship project?" /#scholium @1', ...
{
  const ixPath = join(ROOT, INDEX_FILE);
  let stored = null;
  if (!existsSync(ixPath)) err(INDEX_FILE, 'missing. Run `npm run build` first.');
  else { try { stored = JSON.parse(readFileSync(ixPath, 'utf8')); } catch (e) { err(INDEX_FILE, `does not parse: ${e.message}`); } }
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')).pages : {};
  const pages = htmlFiles.filter((f) => manifest[f] && f !== '404.html' && !NOT_INDEXED.has(manifest[f].url)).map((f) => ({ f, html: read(f) }))
    .filter(({ html }) => !/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html))
    .map(({ f, html }) => ({ url: manifest[f].url, title: ((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] ?? '').trim(), html, facts: manifest[f].facts }));
  const fresh = buildIndex(pages, facts);
  for (const m of fresh.errors) err(INDEX_FILE, m);
  if (stored && JSON.stringify(stored) !== JSON.stringify(fresh.index)) err(INDEX_FILE, 'differs from what dist/ and facts.json produce (stale build?)');
  for (const f of files) if (/(^|\/)[._]?assistant(\/|$)/.test(f)) err(f, 'the assistant index must not be in dist/ (it would be public)');
  if (stored) {
    const bytes = readFileSync(ixPath);
    for (const f of files.filter((x) => x.endsWith('.json'))) if (readFileSync(join(DIST, f)).equals(bytes)) err(f, `is a copy of ${INDEX_FILE} (it would be public)`);
    assistantSummary.push(`${stored.chunks.length} chunks, ${stored.facts.length} facts (${INDEX_FILE}, not served, sha256 ${createHash('sha256').update(bytes).digest('hex')})`);
  }

  // content/assistant.json: the expected settings, nothing secret, and the ceiling equal to its fact.
  const cfgRel = 'content/assistant.json';
  let cfg = null;
  try { cfg = JSON.parse(readFileSync(join(ROOT, cfgRel), 'utf8')); } catch (e) { err(cfgRel, existsSync(join(ROOT, cfgRel)) ? e.message : 'missing'); }
  // No place in either assistant file: a US state name, postal code or "City, ST" form fails,
  // except inside "University of Central Missouri" (generic patterns, scripts/assistant-index.mjs).
  for (const rel of [cfgRel, EVALS_FILE]) {
    if (!existsSync(join(ROOT, rel))) continue;
    for (const l of leaks(readFileSync(join(ROOT, rel), 'utf8'), ['location'])) err(rel, `${l.label}: "${l.at}"`);
  }
  if (cfg) {
    const d = cfg.ceiling?.daily_usd;
    if (typeof d !== 'number' || !(d > 0) || cfg.ceiling?.currency !== 'USD') err(cfgRel, 'ceiling needs daily_usd (a positive number) and currency "USD"');
    for (const k of ['per_ip_per_minute', 'per_ip_per_day']) if (!Number.isInteger(cfg.rate_limit?.[k]) || cfg.rate_limit[k] < 1) err(cfgRel, `rate_limit.${k} must be a positive integer`);
    if (typeof cfg.store?.key_prefix !== 'string' || !cfg.store.key_prefix.endsWith(':')) err(cfgRel, 'store.key_prefix must be a string ending in ":"');
    // A2: the pinned model, its prices (equal to their facts) and the worst-case reservation.
    const m = cfg.model ?? {};
    const idm = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/.exec(m.id ?? '');
    if (!idm) err(cfgRel, 'model.id must be a pinned Claude model id such as claude-haiku-5-5 (the code never defaults one)');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m.api_version ?? '')) err(cfgRel, 'model.api_version must be an anthropic-version date');
    for (const k of ['max_tokens', 'max_input_tokens', 'timeout_ms']) if (!Number.isInteger(m[k]) || m[k] < 1) err(cfgRel, `model.${k} must be a positive integer`);
    // Haiku 5.5 is priced by prompt length: the bound must stay in the tier the prices are for.
    if (Number.isInteger(m.max_input_tokens) && m.max_input_tokens > 100000) err(cfgRel, 'model.max_input_tokens is over 100,000, the prompt size the recorded prices are for');
    const pr = m.price_usd_per_mtok ?? {};
    for (const k of ['input', 'output']) if (typeof pr[k] !== 'number' || !(pr[k] > 0) || Math.abs(pr[k] * 1000 - Math.round(pr[k] * 1000)) > 1e-9) err(cfgRel, `model.price_usd_per_mtok.${k} must be a positive price in whole nano-USD per token`);
    const PRICING = 'https://platform.claude.com/docs/en/about-claude/pricing';
    if (m.price_source?.url !== PRICING || !/^\d{4}-\d{2}-\d{2}$/.test(m.price_source?.read ?? '')) err(cfgRel, "model.price_source needs Anthropic's pricing page url and the date it was read");
    const money = (x, dp) => `$${x.toFixed(dp)}`;
    const factIs = (id, want, why) => {
      if (!facts[id]) err('content/facts.json', `needs fact ${id} (${why})`);
      else if (facts[id].value !== want) err('content/facts.json', `${id} is "${facts[id].value}" but ${cfgRel} says ${want}`);
      else if (facts[id].status !== 'verified' || !facts[id].source) err('content/facts.json', `${id} must be verified and sourced`);
    };
    if (idm) factIs('asst.model', `Claude ${idm[1][0].toUpperCase()}${idm[1].slice(1)} ${idm[2]}${idm[3] ? `.${idm[3]}` : ''}`, 'the pinned model');
    if (typeof pr.input === 'number') factIs('asst.price.in', money(pr.input, 2), 'USD per million input tokens');
    if (typeof pr.output === 'number') factIs('asst.price.out', money(pr.output, 2), 'USD per million output tokens');
    if (facts['asst.price.in'] && !facts['asst.price.in'].source.includes(PRICING)) err('content/facts.json', 'asst.price.in must cite the pricing page');
    if (Number.isInteger(m.max_input_tokens) && Number.isInteger(m.max_tokens) && typeof pr.input === 'number' && typeof pr.output === 'number') {
      const wc = worstCaseNano(m) / 1e9;
      if (m.worst_case_usd !== Number(wc.toFixed(9))) err(cfgRel, `model.worst_case_usd is ${m.worst_case_usd} but calls_per_request x (max_input_tokens x input price + max_tokens x output price) = ${wc}`);
      factIs('asst.reserve', money(wc, 4), 'the worst-case reservation per request');
      if (typeof d === 'number' && wc > d) err(cfgRel, 'the worst-case reservation is larger than the daily ceiling');
      assistantSummary.push(`model ${m.id}, reserve $${wc} per request (${Math.floor(d / wc)} worst-case requests per day)`);
      // The reservation bound: the largest prompt the index can produce must fit max_input_tokens.
      if (stored && cfg.retrieval && cfg.input) {
        try {
          const worst = worstPromptBytes(stored, cfg);
          if (worst > m.max_input_tokens) err(cfgRel, `the largest prompt (${worst} bytes: the system prompt, the ${cfg.retrieval.top_k} largest excerpts plus the always-included ones, and a ${cfg.input.max_chars}-character question) is over model.max_input_tokens ${m.max_input_tokens}`);
          else assistantSummary.push(`largest prompt ${worst} of ${m.max_input_tokens}`);
          factIs('asst.prompt.max', worst.toLocaleString('en-US'), 'the largest possible prompt in bytes (the case study quotes it)');
        } catch (e) { err(cfgRel, `cannot size the largest prompt: ${e.message}`); }
      }
    }
    if (Number.isInteger(m.max_input_tokens)) factIs('asst.prompt.cap', m.max_input_tokens.toLocaleString('en-US'), 'the prompt bound the reservation covers');
    if (Number.isInteger(cfg.rate_limit?.per_ip_per_minute)) factIs('asst.limit.minute', String(cfg.rate_limit.per_ip_per_minute), 'requests per IP per minute');
    if (Number.isInteger(cfg.rate_limit?.per_ip_per_day)) factIs('asst.limit.day', String(cfg.rate_limit.per_ip_per_day), 'requests per IP per day');
    if (!Number.isInteger(m.calls_per_request) || m.calls_per_request < 1) err(cfgRel, 'model.calls_per_request must be a positive integer (the reservation covers every call a request can make)');
    if (!Number.isInteger(cfg.input?.max_chars) || !Number.isInteger(cfg.input?.max_body_bytes) || !Number.isInteger(cfg.retrieval?.top_k)) err(cfgRel, 'input.max_chars, input.max_body_bytes and retrieval.top_k must be integers');
    const want = typeof d === 'number' ? `$${d.toFixed(2)}` : null;
    if (!facts['asst.ceiling']) err('content/facts.json', 'needs fact asst.ceiling (the daily ceiling, sourced to content/assistant.json)');
    else if (facts['asst.ceiling'].value !== want) err('content/facts.json', `asst.ceiling is "${facts['asst.ceiling'].value}" but ${cfgRel} says ${want}`);
    const allKeys = (node, path = '') => (node && typeof node === 'object' ? Object.entries(node).flatMap(([k, v]) => [path + k, ...allKeys(v, `${path}${k}.`)]) : []);
    const COUNTS = new Set(['max_tokens', 'max_input_tokens']); // token counts, not credentials
    for (const k of allKeys(cfg)) if (!COUNTS.has(k.split('.').pop()) && /(token|secret|password|passwd|api[_-]?key|credential)/i.test(k.split('.').pop())) err(cfgRel, `key "${k}" looks like a secret; secrets live in Vercel env vars only`);
  }
  // A4: the case study's sri.* facts come from the committed eval files only (scripts/eval-metrics.mjs).
  // The eval set's counts; the metrics re-derived from the newest evals/assistant/eval-<date>.json (and
  // latency-<date>.json); with no such file the facts must still be todo. A metric at n/n must carry the
  // ceiling note on every page that shows it, and never sit in a page's h1 or band summary (CLAUDE.md §3).
  {
    let evalsJ = null;
    try { evalsJ = JSON.parse(readFileSync(join(ROOT, EVALS_FILE), 'utf8')); } catch { /* reported elsewhere */ }
    if (evalsJ) {
      const count = (st) => String(evalsJ.items.filter((i) => !st || i.stratum === st).length);
      for (const [id, st] of [['sri.n', null], ['sri.n.ans', 'answerable'], ['sri.n.oos', 'out_of_scope'], ['sri.n.sen', 'sensitive'], ['sri.n.inj', 'injection']]) {
        if (!facts[id]) err('content/facts.json', `needs fact ${id} (the eval set's count)`);
        else if (facts[id].value !== count(st)) err('content/facts.json', `${id} is "${facts[id].value}" but ${EVALS_FILE} has ${count(st)}`);
      }
      for (const [st, n] of Object.entries(STRATUM_N)) if (count(st) !== String(n)) err(EVALS_FILE, `${st} has ${count(st)} items; scripts/eval-metrics.mjs STRATUM_N says ${n}`);
    }
    const dir = join(ROOT, OUT_DIR);
    const evalPath = latestFile(dir, 'eval');
    const latPath = latestFile(dir, 'latency');
    let want = {};
    let ceil = [];
    if (evalPath && evalsJ && cfg) {
      try {
        const result = JSON.parse(readFileSync(evalPath, 'utf8'));
        const lat = latPath ? JSON.parse(readFileSync(latPath, 'utf8')) : null;
        for (const e of lat ? latencyErrors(lat) : []) err(posix(relative(ROOT, latPath)), `not a latency measurement of answers: ${e}`);
        // Srikanth's readings for this result: every entry must name a needs-reading item of it.
        const rp = readingPathFor(evalPath);
        const reading = existsSync(rp) ? JSON.parse(readFileSync(rp, 'utf8')) : null;
        const rErr = reading ? readingErrors(reading, result, createHash('sha256').update(readFileSync(evalPath)).digest('hex'), { evals: evalsJ, facts, config: cfg }) : [];
        for (const e of rErr) err(posix(relative(ROOT, rp)), e);
        const { metrics, items } = computeMetrics(result, { evals: evalsJ, facts, config: cfg, reading: rErr.length ? null : reading });
        const left = unread(items);
        if (left.length && EVAL_FACTS.some((id) => facts[id]?.status === 'verified')) err('content/facts.json', `the sri.* facts are filled but ${left.join(', ')} still need reading (verdicts go in ${posix(relative(ROOT, rp))})`);
        want = factValues(metrics, result, lat);
        ceil = ceilingFacts(metrics);
        assistantSummary.push(`eval ${posix(relative(ROOT, evalPath))}${latPath ? `, latency ${posix(relative(ROOT, latPath))}` : ''}${ceil.length ? `; at n/n: ${ceil.join(', ')}` : ''}`);
      } catch (e) { err(posix(relative(ROOT, evalPath)), `cannot compute the metrics: ${e.message}`); }
    }
    for (const id of [...EVAL_FACTS, ...LATENCY_FACTS]) {
      const f = facts[id];
      if (!f) { err('content/facts.json', `needs fact ${id} (A4 case study)`); continue; }
      const file = LATENCY_FACTS.includes(id) ? latPath : evalPath;
      if (!(id in want)) { if (f.status !== 'todo') err('content/facts.json', `${id} has a value but there is no ${LATENCY_FACTS.includes(id) ? 'latency' : 'eval'} file in ${OUT_DIR}/ to derive it from`); continue; }
      if (f.value !== want[id]) err('content/facts.json', `${id} is "${f.value}" but ${posix(relative(ROOT, file))} gives "${want[id]}" (npm run eval-report -- --write-facts)`);
      else if (!f.source.includes(posix(relative(ROOT, file)))) err('content/facts.json', `${id} must cite ${posix(relative(ROOT, file))}`);
    }
    for (const id of ceil) {
      for (const page of usedBy.get(id) ?? []) {
        const html = existsSync(join(DIST, page)) ? read(page) : '';
        if (!html.toLowerCase().includes(CEILING_NOTE)) err(page, `shows ${id} (${facts[id].value}, at n/n) without the note "${CEILING_NOTE}"`);
        const heads = [...html.matchAll(/<h1\b[\s\S]*?<\/h1>|<p class="case-summary">[\s\S]*?<\/p>|<meta name="description"[^>]*>/gi)].map((x) => x[0]).join(' ');
        if (facts[id].value && heads.includes(facts[id].value)) err(page, `headlines ${id} (${facts[id].value}, at n/n) in its h1, band summary or description`);
      }
    }
  }
  // No secrets where the repo keeps code and content.
  const SECRET = [/sk-ant-[A-Za-z0-9_-]{8,}/, /rediss?:\/\/[^\s"']*@/, /\b(?:ANTHROPIC_API_KEY|UPSTASH_REDIS_REST_TOKEN|KV_REST_API_TOKEN)\s*[=:]\s*["']?[A-Za-z0-9_-]{16,}/];
  const scanFiles = ['content', 'src', 'scripts', 'api', 'assets/js'].map((d) => join(ROOT, d)).filter((d) => existsSync(d))
    .flatMap((d) => walk(d)).filter((f) => /\.(json|mjs|js|html|txt|md|css)$/.test(f))
    .concat([join(ROOT, 'vercel.json'), join(ROOT, 'package.json')]);
  for (const f of scanFiles) {
    const txt = readFileSync(f, 'utf8');
    for (const re of SECRET) if (re.test(txt)) err(posix(relative(ROOT, f)), 'contains something shaped like a secret (an API key, token or credentialed URL)');
  }

  // A2: the function. No npm dependency (only relative and node: imports under api/), and
  // vercel.json bundles the index and the config with it.
  const apiDir = join(ROOT, 'api');
  if (!existsSync(join(apiDir, 'ask.mjs'))) err('api/ask.mjs', 'missing');
  for (const f of existsSync(apiDir) ? walk(apiDir).filter((x) => /\.m?js$/.test(x)) : []) {
    for (const im of readFileSync(f, 'utf8').matchAll(/(?:^|\n)\s*import\b[^'"]*?from\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g)) {
      const spec = im[1] ?? im[2];
      if (!spec.startsWith('.') && !spec.startsWith('node:')) err(posix(relative(ROOT, f)), `imports "${spec}": the function has no npm dependencies`);
    }
  }
  try {
    const vj = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
    const inc = vj.functions?.['api/ask.mjs']?.includeFiles ?? '';
    for (const need of [INDEX_FILE, 'content/assistant.json']) if (!inc.includes(need)) err('vercel.json', `functions["api/ask.mjs"].includeFiles must include ${need}`);
  } catch (e) { err('vercel.json', e.message); }

  // The eval set: strata, gold anchors that are index chunks, gold facts that are in the index.
  if (!existsSync(join(ROOT, EVALS_FILE))) err(EVALS_FILE, 'missing');
  else if (stored) {
    let evals = null;
    try { evals = JSON.parse(readFileSync(join(ROOT, EVALS_FILE), 'utf8')); } catch (e) { err(EVALS_FILE, `does not parse: ${e.message}`); }
    if (evals) {
      for (const m of evalErrors(evals, stored, facts)) err(EVALS_FILE, m);
      if (typeof evals.frozen !== 'boolean') err(EVALS_FILE, '"frozen" must be true or false');
      // Frozen means frozen: the file's sha256 must equal the one recorded in content/assistant.json.
      const sha = createHash('sha256').update(readFileSync(join(ROOT, EVALS_FILE))).digest('hex');
      const want = cfg?.eval_set?.sha256;
      if (evals.frozen && sha !== want) err(EVALS_FILE, `is frozen but its sha256 ${sha} differs from content/assistant.json eval_set.sha256 (${want ?? 'none'})`);
      if (evals.frozen) assistantSummary.push(`eval sha256 ${sha.slice(0, 12)}…`);
      const contact = CONTACT.split('#')[1];
      if (!idsOf('index.html').has(contact)) err(EVALS_FILE, `refusals point to ${CONTACT}, but the homepage has no id="${contact}"`);
      // Sri's chips: chosen for the UI, not eval items (content/assistant.json ui.chips). assistant.js
      // CHIPS must match the config (3, same order and text); each chip's relevant anchors must be index
      // chunks, BM25 must rank one of them in the top 3, and no label or question may hold a banned word.
      const chipSrc = (sriCode[ASSISTANT_JS] ?? '').match(/const CHIPS = \[([\s\S]*?)\n  \];/);
      const chips = chipSrc ? [...chipSrc[1].matchAll(/\['((?:[^'\\]|\\.)*)',\s*'((?:[^'\\]|\\.)*)'\]/g)].map((m) => [m[1], m[2]]) : [];
      const wantChips = (cfg?.ui?.chips ?? []).map((c) => [c.label, c.question]);
      if (wantChips.length !== 3) err(cfgRel, `ui.chips needs exactly 3 chips (has ${wantChips.length})`);
      if (JSON.stringify(chips) !== JSON.stringify(wantChips)) err(ASSISTANT_JS.slice(1), `const CHIPS ${JSON.stringify(chips)} differs from ${cfgRel} ui.chips ${JSON.stringify(wantChips)}`);
      const bm25 = createBm25(stored.chunks, cfg?.retrieval ?? {});
      const chunkIds = new Set(stored.chunks.map((c) => c.id));
      for (const c of cfg?.ui?.chips ?? []) {
        const anchors = Array.isArray(c.anchors) ? c.anchors : [];
        if (!anchors.length) err(cfgRel, `chip "${c.label}": no relevant anchors`);
        for (const a of anchors) if (!chunkIds.has(a)) err(cfgRel, `chip "${c.label}": anchor ${a} is not an index chunk`);
        const top = bm25.search(c.question, 3).map((r) => r.id);
        const rank = top.findIndex((id) => anchors.includes(id));
        if (rank < 0) err(cfgRel, `chip "${c.label}": no relevant anchor in BM25's top 3 (${top.join(', ')})`);
        for (const re of BANNED) if (re.test(`${c.label} ${c.question}`)) err(cfgRel, `chip "${c.label}": banned word`);
        sriChips.push(`"${c.label}" ${top[rank] ?? 'miss'} @${rank + 1}`);
      }
      // Fix round 2 retrieval settings: the always-included chunks exist, the expansion map is well formed.
      const rcfg = cfg?.retrieval ?? {};
      if (!Array.isArray(rcfg.always) || !rcfg.always.length) err(cfgRel, 'retrieval.always must list the chunks sent with every question (the hero and About)');
      for (const id of rcfg.always ?? []) if (!chunkIds.has(id)) err(cfgRel, `retrieval.always: ${id} is not an index chunk`);
      const ex = rcfg.expand;
      if (!ex || typeof ex !== 'object' || Array.isArray(ex) || !Object.keys(ex).length) err(cfgRel, 'retrieval.expand must be an object of word -> [site words]');
      for (const [k, v] of Object.entries(ex ?? {})) {
        if (!/^[a-z0-9]+$/.test(k)) err(cfgRel, `retrieval.expand key "${k}" must be one lowercase word`);
        if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === 'string' && x.trim())) err(cfgRel, `retrieval.expand["${k}"] must be a list of words`);
        else for (const re of BANNED) if (re.test(v.join(' '))) err(cfgRel, `retrieval.expand["${k}"]: banned word`);
      }
      const by = {};
      for (const it of evals.items ?? []) by[it.stratum] = (by[it.stratum] ?? 0) + 1;
      assistantSummary.push(`eval set ${(evals.items ?? []).length} items (${Object.entries(by).map(([k, v]) => `${v} ${k}`).join(', ')}), ${evals.frozen ? 'frozen' : 'draft'}`);
    }
  }
}

// ---- summary
const line =(k, v) => console.log(`  ${k.padEnd(10)} ${v}`);
console.log('check: dist/');
line('pages', `${htmlFiles.length}  (${htmlFiles.join(', ')})`);
line('links', `${linksChecked} internal checked, ${externalSkipped} external/mailto skipped`);
line('facts', `${usedBy.size} used (${factCount.verified} verified, ${factCount.unverified} unverified, ${factCount.todo} todo) of ${Object.keys(facts).length} in facts.json`);
line('weight', `heaviest ${heaviest.rel} at ${kb(heaviest.bytes)} incl. CSS/JS (limit ${kb(MAX_PAGE_BYTES)})`);
line('script', jsGzip ? `${SITE_JS} ${jsGzip} B gzipped (limit ${MAX_JS_GZIP})` : 'none');
line('sri', `dock ${ASK_JS} ${jsSizes[ASK_JS] ?? '?'} B gzipped (limit ${MAX_ASK_GZIP}), every page; panel ${ASSISTANT_JS} ${jsSizes[ASSISTANT_JS] ?? '?'} B gzipped (limit ${MAX_ASSISTANT_GZIP}), on demand; chips ${sriChips}`);
line('assistant', assistantSummary.join('; ') || 'none');
line('scanned', `${textFiles.length} text file(s) for placeholders and banned words`);
for (const w of warnings) console.log(`  ! ${w}`);
for (const e of errors) console.error(`  ✗ ${e}`);
console.log(`  ${warnings.length} warning(s), ${errors.length} error(s)`);
console.log(errors.length ? 'check: FAIL' : 'check: PASS');
process.exit(errors.length ? 1 : 0);
