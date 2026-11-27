// check.mjs — integrity, accessibility-basics and link checks on dist/. Zero dependencies.
// Run after `npm run build`. Exits 1 on any error; warnings do not fail.

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, sep, posix as pp } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const ORIGIN = 'https://srikanthreddynandireddy.me';
const MAX_PAGE_BYTES = 200 * 1024;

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
const FORBIDDEN = [[/href\s*=\s*"tel:/i, 'a tel: link (phone number)'], [/hf\.space/i, 'the old HF Space URL']];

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
  const prose = rel.endsWith('.html') ? proseOf(raw) : raw;
  for (const re of BANNED) {
    const m = re.exec(prose);
    if (m) err(rel, `banned word "${m[0]}": "${snippet(prose, m.index, m[0].length)}"`);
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
  // The latin font subset has no arrows: links and buttons use the SVG in src/partials/arrow.html.
  for (const m of html.matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    if (/[←→]|&(larr|rarr);/.test(m[2])) err(rel, `text arrow inside <${m[1]}> at line ${lineOf(html, m.index)}; use <!-- @include arrow -->`);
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

for (const [link, pages] of missingFrags) warn(pages.length === htmlFiles.length ? 'every page' : pages.join(', '), `link ${link}`);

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

// ---- summary
const line = (k, v) => console.log(`  ${k.padEnd(10)} ${v}`);
console.log('check: dist/');
line('pages', `${htmlFiles.length}  (${htmlFiles.join(', ')})`);
line('links', `${linksChecked} internal checked, ${externalSkipped} external/mailto skipped`);
line('facts', `${usedBy.size} used (${factCount.verified} verified, ${factCount.unverified} unverified, ${factCount.todo} todo) of ${Object.keys(facts).length} in facts.json`);
line('weight', `heaviest ${heaviest.rel} at ${kb(heaviest.bytes)} incl. CSS/JS (limit ${kb(MAX_PAGE_BYTES)})`);
line('scanned', `${textFiles.length} text file(s) for placeholders and banned words`);
for (const w of warnings) console.log(`  ! ${w}`);
for (const e of errors) console.error(`  ✗ ${e}`);
console.log(`  ${warnings.length} warning(s), ${errors.length} error(s)`);
console.log(errors.length ? 'check: FAIL' : 'check: PASS');
process.exit(errors.length ? 1 : 0);
