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
//   4. On diagram pages, with motion allowed: draw every trace to the end, then interrupt one
//      mid-draw (Clear), recording the console. Any CSP violation (a securitypolicyviolation
//      event or Chrome's security log line) fails, and so does a draw that leaves a drawing class
//      or a style attribute on an edge. The served page must carry the vercel.json CSP header
//      (serve.mjs applies it), or this step fails rather than pass vacuously.
//   5. D4 loop, on every page whose diagram data names a `loop` (and none elsewhere): the
//      Pause/Play button comes before the diagram, is at least 44px, and works by real Enter and
//      Space presses; the dot moves on screen, stops while paused (and stays paused after a trace
//      and Clear), is gone while a trace is selected or a popover is open and moves again after,
//      stops off screen and while the tab reports hidden; under reduced motion (switched on while
//      it runs, and at load) there is no dot and the control is hidden.
// On every page and step, any console error, uncaught exception or CSP line fails.
// Then with JavaScript disabled, on every diagram page: no node has role="button", a tabindex
// or a button role in Chrome's accessibility tree, the SVGs keep role="img", and no trace
// controls, loop control, dot or popover exist (site.js adds them all).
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
const problems0 = [];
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
const consoleErr = []; // console errors, uncaught exceptions and error log lines, per page
const securityLog = []; // Chrome's console lines for CSP violations (Log domain, source "security")
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === 'Page.loadEventFired') loaded = true;
  else if (d.method === 'Log.entryAdded' && (d.params.entry.source === 'security' || /Content Security Policy/i.test(d.params.entry.text))) securityLog.push(d.params.entry.text);
  if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') consoleErr.push(`${d.params.entry.source}: ${d.params.entry.text}${d.params.entry.url ? ` (${d.params.entry.url})` : ''}`);
  else if (d.method === 'Runtime.exceptionThrown') consoleErr.push(`exception: ${d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text}`);
  else if (d.method === 'Runtime.consoleAPICalled' && (d.params.type === 'error' || d.params.type === 'assert')) consoleErr.push(`console.${d.params.type}: ${d.params.args.map((a) => a.value ?? a.description).join(' ')}`);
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
await send('Log.enable');
await send('Runtime.enable');
const key = async (k) => {
  const [code, vk, text] = k === 'Enter' ? ['Enter', 13, '\r'] : k === ' ' ? ['Space', 32, ' '] : [k, 0, undefined];
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
};
const motion = (value) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
// In-page helpers for step 5, defined on each call (navigation clears them).
const LOOP_JS = `window.__l = (() => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const dots = () => [...document.querySelectorAll('svg.diagram .dg-dot')];
  const pos = () => { const d = dots()[0]; return d ? d.getAttribute('cx') + ',' + d.getAttribute('cy') : null; };
  const bar = document.querySelector('.loop-bar');
  return {
    wait, dots, bar, btn: bar && bar.querySelector('button'),
    fig: bar && bar.nextElementSibling,
    // 'moving' | 'still' | 'none' (no dot), over 400 ms
    state: async () => { const a = pos(); await wait(400); const b = pos(); return a === null || b === null ? 'none' : a === b ? 'still' : 'moving'; },
    barShown: () => !!bar && !bar.hidden && bar.getBoundingClientRect().height > 0,
  };
})(); true`;
// Every CSP violation on every page, from before any page script runs.
await send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + (e.blockedURI || 'inline') + (e.sample ? ' ' + JSON.stringify(e.sample) : '')));" });
// Trace draws run only with motion allowed; pin it so a host setting can't skip step 4.
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
const served = (await fetch(base + (pages.find((p) => p.startsWith('/work/')) ?? '/'))).headers.get('content-security-policy') || '';
if (!/style-src 'self'/.test(served) || /style-src[^;]*unsafe-inline/.test(served)) problems0.push(`the served pages lack the vercel.json CSP (style-src 'self'); step 4 needs it: ${served || 'no CSP header'}`);

const problems = [...problems0];
const lines = [];
for (const [w, h, mobile] of WIDTHS) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 0 });
  for (const p of pages) {
    consoleErr.length = 0;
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
      // 4. Trace draws under the served CSP: each trace to the end, then one interrupted by Clear.
      await go(p);
      securityLog.length = 0;
      const draw = await ev(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const bar = document.querySelector('.trace-bar');
        if (!bar) return { traces: 0, csp: window.__csp };
        bar.scrollIntoView({ block: 'start', behavior: 'instant' });
        await wait(1200); // let the entrance finish
        const btns = [...bar.querySelectorAll('.trace-btn[data-trace]')];
        let drew = 0;
        for (const b of btns) {
          b.click();
          if (document.querySelector('.dg-drawing')) drew++;
          while (document.querySelector('.dg-drawing')) await wait(50);
        }
        bar.querySelector('.trace-clear').click();
        btns[0].click();
        await wait(150);
        const mid = document.querySelectorAll('.dg-drawing').length;
        bar.querySelector('.trace-clear').click();
        await wait(100);
        return { traces: btns.length, drew, mid, left: document.querySelectorAll('.dg-drawing, .dg-armed, .dg-edge[style]').length, csp: window.__csp };
      })()`);
      if (draw.traces) {
        const csp = [...new Set([...draw.csp, ...securityLog])];
        if (csp.length) problems.push(`${w} ${p}: ${draw.csp.length} CSP violation event(s), ${securityLog.length} security log line(s) during trace draws: ${csp.slice(0, 3).join(' | ')}`);
        if (draw.drew !== draw.traces || !draw.mid) problems.push(`${w} ${p}: trace draws did not run (${draw.drew}/${draw.traces} drew, ${draw.mid} mid-draw); motion step proves nothing`);
        if (draw.left) problems.push(`${w} ${p}: ${draw.left} edge(s) left with a drawing class or style attribute after the draws`);
        tabInfo += `; draws ${draw.drew}/${draw.traces} + 1 interrupted, CSP violations ${draw.csp.length + securityLog.length}`;
      }
      // 5. The D4 loop.
      await go(p);
      securityLog.length = 0;
      const wantLoops = await ev('(() => { const d = document.getElementById("diagram-data"); return d ? Object.values(JSON.parse(d.textContent).diagrams).filter((x) => x.loop).length : 0; })()');
      const nbars = await ev('document.querySelectorAll(".loop-bar").length');
      if (nbars !== wantLoops) problems.push(`${w} ${p}: ${nbars} loop control(s) for ${wantLoops} diagram(s) with a loop`);
      if (wantLoops && nbars) {
        const L = (expr) => ev(`(async () => { const l = window.__l; ${expr} })()`);
        const seen = [];
        const expect = async (what, expr, ok) => { const v = await L(expr); seen.push(`${what}=${v}`); if (v !== ok) problems.push(`${w} ${p}: loop, ${what}: got ${JSON.stringify(v)}, want ${JSON.stringify(ok)}`); };
        await ev(LOOP_JS);
        const geo = await L(`const b = l.btn.getBoundingClientRect(); return { h: b.height, w: b.width, before: !!(l.bar.compareDocumentPosition(l.fig.querySelector('svg.diagram')) & Node.DOCUMENT_POSITION_FOLLOWING), tag: l.btn.tagName, label: l.btn.textContent };`);
        if (geo.h < 44 || geo.w < 44) problems.push(`${w} ${p}: loop button is ${geo.w}x${geo.h}px, under 44px`);
        if (!geo.before || geo.tag !== 'BUTTON' || geo.label !== 'Pause motion') problems.push(`${w} ${p}: loop control ${JSON.stringify(geo)} (want a <button> "Pause motion" before the diagram)`);
        await expect('on screen', `l.fig.scrollIntoView({ block: 'center', behavior: 'instant' }); await l.wait(1300); return await l.state();`, 'moving');
        await expect('one dot, in the shown layout', `const d = l.dots(); return d.length === 1 && d[0].closest('svg').getBoundingClientRect().width > 0 && getComputedStyle(d[0]).display !== 'none';`, true);
        await L(`l.btn.focus(); return 1;`);
        await key('Enter');
        await expect('label after Enter', `return l.btn.textContent;`, 'Play motion');
        await expect('paused', `return await l.state();`, 'still');
        await expect('trace selected while paused', `document.querySelector('.trace-btn[data-trace]').click(); return await l.state();`, 'none');
        await expect('after Clear, still paused', `document.querySelector('.trace-clear').click(); return await l.state();`, 'still');
        await L(`l.btn.focus(); return 1;`);
        await key(' ');
        await expect('label after Space', `return l.btn.textContent;`, 'Pause motion');
        await expect('playing', `return await l.state();`, 'moving');
        await expect('trace selected', `document.querySelector('.trace-btn[data-trace]').click(); return await l.state();`, 'none');
        await expect('after Clear', `document.querySelector('.trace-clear').click(); await l.wait(100); return await l.state();`, 'moving');
        await expect('popover open', `const g = [...document.querySelectorAll('.dg-node[tabindex]')].find((n) => n.getBoundingClientRect().width); g.focus(); if (document.getElementById('step-pop').hidden) g.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return document.getElementById('step-pop').hidden ? 'popover did not open' : await l.state();`, 'none');
        await key('Escape');
        await expect('popover closed', `return await l.state();`, 'moving');
        await expect('off screen', `scrollTo({ top: 0, behavior: 'instant' }); await l.wait(100); return await l.state();`, 'still');
        await expect('back on screen', `l.fig.scrollIntoView({ block: 'center', behavior: 'instant' }); await l.wait(100); return await l.state();`, 'moving');
        await expect('tab hidden', `Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); await l.wait(50); return await l.state();`, 'still');
        await expect('tab visible', `delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); await l.wait(50); return await l.state();`, 'moving');
        await motion('reduce');
        await expect('reduced motion switched on: dot', `await l.wait(50); return await l.state();`, 'none');
        await expect('reduced motion switched on: control shown', `return l.barShown();`, false);
        await motion('no-preference');
        await expect('motion allowed again', `await l.wait(50); return l.barShown() && await l.state();`, 'moving');
        const csp = await ev('window.__csp.length');
        await motion('reduce');
        await go(p);
        await ev(LOOP_JS);
        await expect('reduced motion at load: dot', `l.fig.scrollIntoView({ block: 'center', behavior: 'instant' }); await l.wait(1300); return l.dots().length;`, 0);
        await expect('reduced motion at load: control shown', `return l.barShown();`, false);
        await motion('no-preference');
        if (csp || securityLog.length) problems.push(`${w} ${p}: ${csp} CSP violation event(s), ${securityLog.length} security log line(s) during the loop checks`);
        tabInfo += `; loop: ${seen.length} checks, CSP ${csp + securityLog.length}`;
      }
    }
    // The 404 page is served with status 404 on purpose; Chrome logs that for the document itself.
    const errs = consoleErr.filter((e) => !(p === '/404' && /status of 404/.test(e) && e.endsWith(`(${base}${p})`)));
    for (const e of errs.slice(0, 3)) problems.push(`${w} ${p}: console ${e}`);
    if (errs.length > 3) problems.push(`${w} ${p}: ${errs.length - 3} more console error(s)`);
    lines.push(`  ${String(w).padEnd(5)} ${p.padEnd(24)} axe ${v1.length}${v2 ? ` / with trace + popover ${v2.length}` : ''}${tabInfo}; console errors ${errs.length}`);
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
  const dom = await ev('({ attrs: document.querySelectorAll(".dg-node[role], .dg-node[tabindex]").length, img: [...document.querySelectorAll("svg.diagram")].every((s) => s.getAttribute("role") === "img"), controls: document.querySelectorAll(".trace-bar, #step-pop, .loop-bar, .dg-dot").length })');
  if (dom.attrs) problems.push(`JS off ${p}: ${dom.attrs} node(s) carry role or tabindex in the HTML`);
  if (!dom.img) problems.push(`JS off ${p}: a diagram SVG lost role="img"`);
  if (dom.controls) problems.push(`JS off ${p}: trace controls, the loop control, the dot or the popover exist without JS`);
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
