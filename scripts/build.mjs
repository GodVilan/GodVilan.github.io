// build.mjs — assemble the static site into dist/. Zero dependencies.
//
//   src/pages/**/*.html   pages; output path = same relative path under dist/ (clean URLs by Vercel)
//   src/partials/*.html   pulled in with <!-- @include name -->
//   content/facts.json    every number; written in pages as {{fact:id}}
//
// A page may start with a front-matter block of `key: value` lines between `---` fences.
// `title` and `description` are required. Values are available as {{page.key}}; the build
// also sets {{page.url}} and {{page.canonical}}. `sitemap: no` keeps a page out of sitemap.xml.
// {{site.origin}} and {{site.year}} are global. Unknown ids of any kind fail the build.
// <!-- @diagram slug --> renders content/diagrams/<slug>.json as inline SVG (scripts/diagram.mjs).
// <!-- @runs slug --> renders content/traces/<slug>.json as the "Recorded runs" list (scripts/traces.mjs).
// Every @diagram needs its @runs on the same page and the reverse; a page with diagrams gets one
// <script type="application/json" id="diagram-data"> before </body> (data for site.js, never run),
// then <script src="/assets/js/site.js" defer>. A page with the Four Takes strip (ul.slates) gets
// the script alone, for the D3 clapper snap. Every page gets <script src="/assets/js/ask.js" defer>
// last (A3: Sri's status check and dock).
// <!-- @jsonld --> (in head.html) becomes the page's JSON-LD, chosen by front matter `schema:`:
// `person` (homepage only) or `creativework` (case studies); nothing when unset. Person data
// comes from content/person.json. `og_type:` sets og:type (default "website").
// Text pages (src/pages/**/*.txt, e.g. llms.txt) get {{site.*}} and {{fact:id}} too, unescaped.
//
// Besides dist/, the build writes .build/manifest.json (pages -> facts used) for check.mjs, and the
// assistant's chunk index (scripts/assistant-index.mjs) to api/_assistant/index.json: outside dist/,
// so it is never served; index errors (phone/email patterns, retracted value, no anchor ...) fail the build.

import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderDiagram } from './diagram.mjs';
import { validateTraces, renderRuns, diagramData, dataBlock, codeOrderErrors } from './traces.mjs';
import { buildIndex, INDEX_FILE, NOT_INDEXED } from './assistant-index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PAGES = join(ROOT, 'src', 'pages');
const PARTIALS = join(ROOT, 'src', 'partials');
const ORIGIN = 'https://srikanthreddynandireddy.me';
// Diagram pages load the one script (DYNAMIC.md D2): deferred, from 'self'. Pages read fully without it.
const SITE_JS = '<script src="/assets/js/site.js" defer></script>';
// Sri (ASSISTANT.md A3): every page loads ask.js, which asks GET /api/ask whether the assistant is
// open and only then adds the dock; assistant.js (the panel) is added on demand, never as a static
// <script>. src/partials/ask.html is the JS-off fallback (a <noscript> link to /#contact).
const ASK_JS = '<script src="/assets/js/ask.js" defer></script>';
const SLATES = /<ul class="slates"/; // a page with the Four Takes strip loads site.js (D3 clapper)
const OG_IMAGE = '/assets/img/og-image.png'; // made by scripts/og-image.mjs, committed
const ROOT_FILES = ['SRIKANTH_REDDY_NANDIREDDY.pdf', 'robots.txt'];
const FAVICONS = ['favicon.ico', 'favicon.svg', 'favicon-16.png', 'favicon-32.png',
  'apple-touch-icon.png', 'icon-192.png', 'icon-512.png'];

const errors = [];
const posix = (p) => p.split(sep).join('/');
const walk = (dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const notJunk = (src) => !/(^|[\\/])\.DS_Store$/.test(src);

function copy(from, to) {
  if (!existsSync(from)) { errors.push(`missing source file: ${posix(relative(ROOT, from))}`); return; }
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, filter: notJunk });
}

// URL for a page path: index.html -> /, work/index.html -> /work, work/scholium.html -> /work/scholium
function urlFor(rel) {
  const p = '/' + rel.replace(/\.html$/, '').replace(/(^|\/)index$/, '');
  return p.length > 1 ? p.replace(/\/$/, '') : '/';
}

function frontMatter(raw, rel) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!m) return { meta: {}, body: raw };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const kv = line.match(/^([a-z][a-z0-9_-]*)\s*:\s*(.*)$/i);
    if (!kv) { errors.push(`${rel}: bad front-matter line: "${line}"`); continue; }
    meta[kv[1]] = kv[2].trim();
  }
  return { meta, body: raw.slice(m[0].length) };
}

function includes(html, rel, depth = 0) {
  return html.replace(/<!--\s*@include\s+([A-Za-z0-9_-]+)\s*-->/g, (_, name) => {
    const file = join(PARTIALS, `${name}.html`);
    if (!existsSync(file)) { errors.push(`${rel}: unknown partial "${name}" (no src/partials/${name}.html)`); return ''; }
    if (depth > 8) { errors.push(`${rel}: partials nested too deep at "${name}"`); return ''; }
    return includes(readFileSync(file, 'utf8').trimEnd(), rel, depth + 1);
  });
}

// ---- 1. clean and copy static files
rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
copy(join(ROOT, 'assets'), join(DIST, 'assets'));
for (const f of ROOT_FILES) copy(join(ROOT, f), join(DIST, f));
for (const f of FAVICONS) copy(join(ROOT, 'images', f), join(DIST, f));

// ---- 2. render pages
const facts = JSON.parse(readFileSync(join(ROOT, 'content', 'facts.json'), 'utf8')).facts;
const person = JSON.parse(readFileSync(join(ROOT, 'content', 'person.json'), 'utf8'));
const site = { origin: ORIGIN, year: String(new Date().getFullYear()) };

// {{fact:id}} -> value, unescaped (for JSON-LD and text pages); records the ids used.
function plainFacts(s, rel, used) {
  return String(s).replace(/\{\{\s*fact:([A-Za-z0-9._-]+)\s*\}\}/g, (all, id) => {
    if (!facts[id]) { errors.push(`${rel}: unknown fact id "${id}" (not in content/facts.json)`); return all; }
    used.add(id);
    return facts[id].value;
  });
}

// JSON-LD for a page, from its front matter. Escapes "<" so the block can't close its <script>.
function jsonLd(meta, page, rel, used) {
  if (!meta.schema) return '';
  const home = ORIGIN + '/';
  const text = (k) => plainFacts(meta[k] ?? '', rel, used);
  let data;
  if (meta.schema === 'person') {
    if (rel !== 'index.html') errors.push(`${rel}: schema "person" belongs on the homepage only`);
    data = {
      '@context': 'https://schema.org', '@type': 'Person', name: person.name, url: home,
      jobTitle: person.jobTitle, description: text('description'), sameAs: person.sameAs,
      alumniOf: person.alumniOf,
    };
  } else if (meta.schema === 'creativework') {
    for (const k of ['name', 'summary']) if (!meta[k]) errors.push(`${rel}: schema "creativework" needs front matter "${k}"`);
    data = {
      '@context': 'https://schema.org', '@type': 'CreativeWork', name: text('name'), headline: text('name'),
      description: text('description'), abstract: text('summary'), url: page.canonical, inLanguage: 'en',
      image: ORIGIN + OG_IMAGE,
      author: { '@type': 'Person', name: person.name, url: home },
      isPartOf: { '@type': 'WebSite', name: person.name, url: home },
    };
  } else {
    errors.push(`${rel}: unknown schema "${meta.schema}" (use person or creativework)`);
    return '';
  }
  return `<script type="application/ld+json">\n${JSON.stringify(data, null, 2).replace(/</g, '\\u003c')}\n</script>`;
}
// A diagram spec and its traces. Trace errors fail the build; a missing traces file too.
const diagramCache = new Map();
function loadDiagram(slug, rel) {
  if (diagramCache.has(slug)) return diagramCache.get(slug);
  const src = join(ROOT, 'content', 'diagrams', `${slug}.json`);
  if (!existsSync(src)) { errors.push(`${rel}: unknown diagram "${slug}" (no content/diagrams/${slug}.json)`); return null; }
  let spec;
  try { spec = JSON.parse(readFileSync(src, 'utf8')); } catch (e) { errors.push(`content/diagrams/${slug}.json: ${e.message}`); return null; }
  // A diagram of this repo's own code (at_file) must match that code's order (scripts/traces.mjs).
  errors.push(...codeOrderErrors(spec, (p) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), 'utf8') : null)).map((m) => `content/diagrams/${slug}.json: ${m}`));
  const tsrc = join(ROOT, 'content', 'traces', `${slug}.json`);
  let traces = null;
  if (!existsSync(tsrc)) errors.push(`content/traces/${slug}.json: missing (every diagram needs its traces file; give "traces": [] and "none" if it has none)`);
  else {
    try { traces = JSON.parse(readFileSync(tsrc, 'utf8')); } catch (e) { errors.push(`content/traces/${slug}.json: ${e.message}`); }
    const bad = traces ? validateTraces(spec, traces) : [];
    errors.push(...bad.map((m) => `content/traces/${slug}.json: ${m}`));
    if (bad.length) traces = null;
  }
  const out = { spec, traces };
  diagramCache.set(slug, out);
  return out;
}
const manifest = { builtAt: new Date().toISOString(), pages: {} };
const sitemap = [];
const indexed = []; // public pages for the assistant index: { url, title, html, facts }

for (const file of walk(PAGES).filter(notJunk).sort()) {
  const rel = posix(relative(PAGES, file));
  const out = join(DIST, rel);
  if (rel.endsWith('.txt')) {
    const used = new Set();
    let txt = readFileSync(file, 'utf8').replace(/\{\{\s*site\.([A-Za-z0-9_-]+)\s*\}\}/g, (all, key) => {
      if (site[key] === undefined) { errors.push(`${rel}: unknown site variable "${key}" in ${all}`); return all; }
      return site[key];
    });
    txt = plainFacts(txt, rel, used);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, txt);
    manifest.pages[rel] = { url: '/' + rel, facts: [...used].sort() };
    continue;
  }
  if (!rel.endsWith('.html')) { copy(file, out); continue; }

  const { meta, body } = frontMatter(readFileSync(file, 'utf8'), rel);
  for (const k of ['title', 'description']) {
    if (!meta[k]) errors.push(`${rel}: front matter needs "${k}"`);
  }
  const url = urlFor(rel);
  const page = { og_type: 'website', ...meta, url, canonical: ORIGIN + (url === '/' ? '/' : url) };
  const used = new Set();

  let html = includes(body, rel);
  html = html.replace(/<!--\s*@jsonld\s*-->/g, () => jsonLd(meta, page, rel, used));
  const drawn = new Map(); // slug -> { spec, traces } for this page
  html = html.replace(/<!--\s*@diagram\s+([A-Za-z0-9_-]+)\s*-->/g, (_, slug) => {
    const loaded = loadDiagram(slug, rel);
    if (!loaded) return '';
    drawn.set(slug, loaded);
    const { svg, errors: bad } = renderDiagram(loaded.spec, slug);
    errors.push(...bad.map((m) => `content/diagrams/${slug}.json: ${m}`));
    return svg;
  });
  const listed = new Set();
  html = html.replace(/<!--\s*@runs\s+([A-Za-z0-9_-]+)\s*-->/g, (_, slug) => {
    listed.add(slug);
    const d = drawn.get(slug);
    if (!d) { errors.push(`${rel}: <!-- @runs ${slug} --> without <!-- @diagram ${slug} --> before it`); return ''; }
    return d.traces ? renderRuns(d.spec, d.traces, slug) : '';
  });
  for (const slug of drawn.keys()) if (!listed.has(slug)) errors.push(`${rel}: diagram "${slug}" has no <!-- @runs ${slug} --> (the no-JS list of its recorded runs)`);
  if (drawn.size) {
    const data = Object.fromEntries([...drawn].filter(([, d]) => d.traces).map(([slug, d]) => [slug, diagramData(d.spec, d.traces)]));
    if (!/<\/body>/i.test(html)) errors.push(`${rel}: has a diagram but no </body> for its data block`);
    html = html.replace(/<\/body>/i, `${dataBlock(data)}\n${SITE_JS}\n</body>`);
  } else if (SLATES.test(html)) {
    // D3: the Four Takes clapper snap needs site.js too (no data block).
    html = html.replace(/<\/body>/i, `${SITE_JS}\n</body>`);
  }
  html = html.replace(/<\/body>/i, `${ASK_JS}\n</body>`);
  html = html.replace(/\{\{\s*(page|site)\.([A-Za-z0-9_-]+)\s*\}\}/g, (all, scope, key) => {
    const v = (scope === 'page' ? page : site)[key];
    if (v === undefined) { errors.push(`${rel}: unknown ${scope} variable "${key}" in ${all}`); return all; }
    return esc(v);
  });
  html = html.replace(/\{\{\s*fact:([A-Za-z0-9._-]+)\s*\}\}/g, (all, id) => {
    const f = facts[id];
    if (!f) { errors.push(`${rel}: unknown fact id "${id}" (not in content/facts.json)`); return all; }
    used.add(id);
    return esc(f.value);
  });

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  manifest.pages[rel] = { url, facts: [...used].sort() };
  if (rel !== '404.html' && meta.sitemap !== 'no') sitemap.push(page.canonical);
  if (rel !== '404.html' && !NOT_INDEXED.has(url) && !/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) {
    const t = html.match(/<title>([\s\S]*?)<\/title>/i);
    indexed.push({ url, title: t ? t[1].trim() : '', html, facts: [...used].sort() }); // title decoded in buildIndex
  }
}

// ---- 2b. the assistant's chunk index (ASSISTANT.md A1), written outside dist/
const assistant = buildIndex(indexed, facts);
errors.push(...assistant.errors.map((m) => `assistant ${m}`));
mkdirSync(join(ROOT, dirname(INDEX_FILE)), { recursive: true });
writeFileSync(join(ROOT, INDEX_FILE), JSON.stringify(assistant.index, null, 1) + '\n');

// ---- 3. sitemap + manifest
writeFileSync(join(DIST, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  sitemap.map((u) => `  <url><loc>${esc(u)}</loc></url>\n`).join('') + '</urlset>\n');
mkdirSync(join(ROOT, '.build'), { recursive: true });
writeFileSync(join(ROOT, '.build', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

// ---- 4. report
if (errors.length) {
  console.error(`build: FAILED with ${errors.length} error(s)`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
const pages = Object.entries(manifest.pages);
console.log(`build: ${pages.length} page(s) -> dist/`);
for (const [rel, p] of pages) console.log(`  ${p.url.padEnd(20)} <- src/pages/${rel}  (${p.facts.length} fact${p.facts.length === 1 ? '' : 's'})`);
console.log(`  sitemap.xml: ${sitemap.length} URL(s)`);
console.log(`  ${INDEX_FILE}: ${assistant.index.chunks.length} chunks from ${assistant.index.pages.length} pages, ${assistant.index.facts.length} facts (not in dist/)`);
console.log(`  copied: assets/, ${ROOT_FILES.join(', ')}, ${FAVICONS.length} favicons`);
