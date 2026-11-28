// a11y.mjs — the standing accessibility run (Phase 7 QA, D-phase rule 6). Zero npm dependencies:
// drives headless Chrome over the DevTools protocol (Node's built-in fetch and WebSocket) and
// injects axe-core from a file.
//
//   npm run build && npm run a11y
//   CHROME=/path/to/chrome   (default: Google Chrome / Chromium in the usual places)
//   AXE=/path/to/axe.min.js  (default: the newest axe-core in the npx cache, ~/.npm/_npx/*;
//                             `npx --yes @axe-core/cli --version` puts one there)
//   BASE=http://host:port    (default: starts scripts/serve.mjs on a free port)
//
// For every page in dist/, at 1440px and at 375px (mobile emulation):
//   1. axe on the page as loaded;
//   2. on diagram pages: select the first trace, open a step popover by keyboard, axe again;
//   3. Tab through the page: no focus may land in a diagram layout that is hidden at this width,
//      and every node of the visible layout must be reached.
// Then with JavaScript disabled, on every diagram page: no node has role="button", a tabindex
// or a button role in Chrome's accessibility tree, the SVGs keep role="img", and no trace
// controls or popover exist (site.js adds them all).
// Any axe violation or failed check exits 1.

import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, statSync, mkdtempSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const WIDTHS = [[1440, 900, false], [375, 812, true]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { console.error(`a11y: ${m}`); process.exit(1); };

const chromePath = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
if (!chromePath) fail('no Chrome found; set CHROME=/path/to/chrome');
const axePath = process.env.AXE || (() => {
  const npx = join(homedir(), '.npm', '_npx');
  if (!existsSync(npx)) return null;
  return readdirSync(npx).map((d) => join(npx, d, 'node_modules', 'axe-core', 'axe.min.js')).filter(existsSync)
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
})();
if (!axePath) fail('no axe-core found; set AXE=/path/to/axe.min.js (or run `npx --yes @axe-core/cli --version` once)');
if (!existsSync(DIST)) fail('dist/ not found; run `npm run build` first');
const AXE = readFileSync(axePath, 'utf8');

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const pages = walk(DIST).filter((f) => f.endsWith('.html')).map((f) => relative(DIST, f).split(sep).join('/'))
  .map((r) => (r === 'index.html' ? '/' : `/${r.replace(/\.html$/, '')}`)).sort();

const freePort = () => new Promise((r) => { const s = createServer(); s.listen(0, () => { const { port } = s.address(); s.close(() => r(port)); }); });
let server = null;
let base = process.env.BASE;
if (!base) {
  const port = await freePort();
  server = spawn(process.execPath, [join(ROOT, 'scripts', 'serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/'); break; } catch { await sleep(100); } }
}
const cdpPort = await freePort();
const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'a11y-'))}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { chrome.kill(); if (server) server.kill(); };
let target;
for (let i = 0; i < 100 && !target; i++) { try { target = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(100); } }
if (!target) { cleanup(); fail('Chrome did not start'); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0;
const pending = new Map();
let loaded = false;
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === 'Page.loadEventFired') loaded = true;
});
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate failed');
  return r.result?.result?.value;
};
const go = async (path) => { loaded = false; await send('Page.navigate', { url: base + path }); for (let i = 0; i < 100 && !loaded; i++) await sleep(50); await sleep(250); };
const axe = async () => { await ev(AXE); return ev('axe.run(document).then((r) => r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`))'); };
await send('Page.enable');
await send('DOM.enable');
await send('Accessibility.enable');

const problems = [];
const lines = [];
for (const [w, h, mobile] of WIDTHS) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 0 });
  for (const p of pages) {
    await go(p);
    const v1 = await axe();
    const isDiagram = await ev('!!document.querySelector("svg.diagram")');
    let v2 = null;
    if (isDiagram) {
      const opened = await ev(`(async () => {
        const b = document.querySelector('.trace-btn'); if (b) b.click();
        const vis = [...document.querySelectorAll('.dg-node[tabindex]')].filter((n) => n.getBoundingClientRect().width);
        const g = vis.find((n) => n.classList.contains('on')) || vis[0];
        // Keyboard focus may open it already (site.js); Enter toggles, so press it only if not.
        g.focus();
        const pop = document.getElementById('step-pop');
        if (pop.hidden) g.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await new Promise((r) => setTimeout(r, 50));
        return !document.getElementById('step-pop').hidden;
      })()`);
      if (!opened) problems.push(`${w} ${p}: the step popover did not open`);
      v2 = await axe();
    }
    for (const v of [...v1, ...(v2 ?? []).filter((x) => !v1.includes(x))]) problems.push(`${w} ${p}: ${v}`);
    // Tab order: a fresh load, real Tab key presses from the top of the page.
    let tabInfo = '';
    if (isDiagram) {
      await go(p);
      const want = await ev('[...document.querySelectorAll("svg.diagram")].filter((s) => s.getBoundingClientRect().width).flatMap((s) => [...s.querySelectorAll(".dg-node")].map((g) => g.dataset.node)).length');
      const total = await ev('document.querySelectorAll("a[href], button, [tabindex]").length');
      const seen = new Set();
      let hidden = 0;
      for (let i = 0; i < total + 5; i++) {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        const f = await ev('(() => { const a = document.activeElement; const s = a && a.closest && a.closest("svg.diagram"); return s ? { cls: s.getAttribute("class"), shown: s.getBoundingClientRect().width > 0, node: a.dataset.node } : null; })()');
        if (f && !f.shown) hidden++;
        if (f && f.shown) seen.add(`${f.cls}:${f.node}`);
      }
      if (hidden) problems.push(`${w} ${p}: ${hidden} Tab stop(s) inside the hidden diagram layout`);
      if (seen.size !== want) problems.push(`${w} ${p}: Tab reached ${seen.size} of ${want} visible diagram nodes`);
      tabInfo = `; Tab: ${seen.size}/${want} visible nodes, ${hidden} hidden`;
    }
    lines.push(`  ${String(w).padEnd(5)} ${p.padEnd(24)} axe ${v1.length}${v2 ? ` / with trace + popover ${v2.length}` : ''}${tabInfo}`);
  }
}

// JavaScript off: no button semantics on nodes until site.js adds them.
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Emulation.setScriptExecutionDisabled', { value: true });
for (const p of pages) {
  await go(p);
  const doc = await send('DOM.getDocument', { depth: 0 });
  const q = await send('DOM.querySelectorAll', { nodeId: doc.result.root.nodeId, selector: 'svg.diagram .dg-node' });
  const ids = q.result?.nodeIds ?? [];
  if (!ids.length) continue;
  const roles = new Map();
  for (const nodeId of ids) {
    const ax = await send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    const n = ax.result?.nodes?.[0];
    const role = n?.ignored ? 'ignored' : (n?.role?.value ?? '?');
    const focusable = (n?.properties ?? []).some((x) => x.name === 'focusable' && x.value?.value);
    if (role === 'button' || focusable) problems.push(`JS off ${p}: a node is ${role}${focusable ? ', focusable' : ''}`);
    roles.set(role, (roles.get(role) ?? 0) + 1);
  }
  const dom = await ev('({ attrs: document.querySelectorAll(".dg-node[role], .dg-node[tabindex]").length, img: [...document.querySelectorAll("svg.diagram")].every((s) => s.getAttribute("role") === "img"), controls: document.querySelectorAll(".trace-bar, #step-pop").length })');
  if (dom.attrs) problems.push(`JS off ${p}: ${dom.attrs} node(s) carry role or tabindex in the HTML`);
  if (!dom.img) problems.push(`JS off ${p}: a diagram SVG lost role="img"`);
  if (dom.controls) problems.push(`JS off ${p}: trace controls or the popover exist without JS`);
  lines.push(`  JS off ${p.padEnd(24)} ${ids.length} nodes, AX roles ${[...roles].map(([r, c]) => `${r} ${c}`).join(', ')}; role/tabindex attrs ${dom.attrs}; svg role=img ${dom.img}`);
}
cleanup();
ws.close();

const version = AXE.match(/axe v([\d.]+)/)?.[1] ?? '?';
console.log(`a11y: axe-core ${version}, ${pages.length} pages at ${WIDTHS.map((x) => x[0]).join(' and ')}px, ${base}`);
for (const l of lines) console.log(l);
for (const p of problems) console.error(`  ✗ ${p}`);
console.log(problems.length ? `a11y: FAIL (${problems.length})` : 'a11y: PASS');
process.exit(problems.length ? 1 : 0);
