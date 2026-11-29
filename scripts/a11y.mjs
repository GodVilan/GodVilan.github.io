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
//   6. A3 assistant, on every page with its entry: before any press the entry is one <button>
//      (aria-haspopup="dialog", >= 44px), no <dialog> exists and assistant.js has not loaded. A real
//      Enter opens a modal dialog labelled "Ask about my work", focus lands in the question field,
//      Tab never reaches the page behind it (it may pass through the browser's own UI), and the
//      "what's stored" line is visible under the field. /api/ask is
//      answered inside the browser (CDP Fetch interception; no request reaches any server, so no
//      real call is made): the loading state is announced in role="status"; a canned answer with
//      HTML in it renders as text (no element is created), its two same-site citations become
//      links and three hostile ones (javascript:, //host, https://host) are dropped; refusal,
//      closed, ceiling, rate-limited, an HTML 500 and a network error each show their own title,
//      their message and the contact link, with no sources. axe runs with the answer and with a
//      refusal shown. Escape and Close shut it and return focus to the button; it reopens without
//      loading the script again. 0 CSP violations over the whole step. The console lines Chrome
//      writes for the stubbed 429/500/503 and the failed request are expected and not counted.
// On every page and step, any console error, uncaught exception or CSP line fails.
// Then with JavaScript disabled, on every diagram page: no node has role="button", a tabindex
// or a button role in Chrome's accessibility tree, the SVGs keep role="img", and no trace
// controls, loop control, dot or popover exist (site.js adds them all). On every page with the
// assistant's entry: it is a link to /#contact reading "Ask about my work", and no dialog exists.
// Any axe violation or failed check exits 1.

import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, statSync, mkdtempSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { MESSAGES, STORED } from '../api/_lib/assistant.mjs';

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
const paused = []; // step 6: POSTs to /api/ held by the Fetch domain, answered by the stub
let sriStatus = 'closed'; // what the stubbed GET /api/ask says; steps 1-5 run with Sri closed
let statusAsked = 0;
const securityLog = []; // Chrome's console lines for CSP violations (Log domain, source "security")
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === 'Page.loadEventFired') loaded = true;
  else if (d.method === 'Log.entryAdded' && (d.params.entry.source === 'security' || /Content Security Policy/i.test(d.params.entry.text))) securityLog.push(d.params.entry.text);
  if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') consoleErr.push(`${d.params.entry.source}: ${d.params.entry.text}${d.params.entry.url ? ` (${d.params.entry.url})` : ''}`);
  else if (d.method === 'Runtime.exceptionThrown') consoleErr.push(`exception: ${d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text}`);
  if (d.method === 'Fetch.requestPaused') {
    if (d.params.request.method === 'GET' && new URL(d.params.request.url).pathname === '/api/ask') { statusAsked++; fulfill(d.params, 200, { open: sriStatus === 'open' }); }
    else paused.push(d.params);
  }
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
// Step 6: every request to /api/ is held here and answered by the stub; none reaches a server.
await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/*', requestStage: 'Request' }] });
const nextAsk = async () => { for (let i = 0; i < 100 && !paused.length; i++) await sleep(30); return paused.shift() ?? null; };
const fulfill = (req, status, body, type = 'application/json; charset=utf-8', extra = []) => send('Fetch.fulfillRequest', {
  requestId: req.requestId, responseCode: status,
  responseHeaders: [{ name: 'content-type', value: type }, { name: 'cache-control', value: 'no-store' }, ...extra],
  body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8').toString('base64'),
});
const ASK_EXPECTED = /status of (429|500|503)\b.*\/api\/ask\)$|net::ERR_FAILED.*\/api\/ask\)$/; // the stub's own statuses
const refusalBody = (kind, refusal) => ({ kind, refusal, contact: '/#contact', citations: [], cost: { usd: 0 }, stored: STORED });
const CANNED_ANSWER = {
  kind: 'answer',
  answer: 'Scholium <b>is</b> a **research agent** with its own eval set.\n- one item\n- two items\nIts audit <img src=x onerror="window.__pwned=1"> is on the case study.',
  citations: [
    { href: '/work/scholium#back-title', heading: 'Back', page: 'Scholium case study \u2014 Srikanth Reddy Nandireddy' },
    { href: '/#takes', heading: 'Four takes', page: 'Srikanth Reddy Nandireddy \u2014 Applied AI engineer' },
    { href: 'javascript:window.__pwned=2', heading: 'bad', page: 'bad' },
    { href: '//evil.example/x#a', heading: 'bad', page: 'bad' },
    { href: 'https://evil.example/#a', heading: 'bad', page: 'bad' },
  ],
  cost: { usd: 0.0002 }, stored: STORED,
};
const NOTES = [ // [what, how to answer, data-kind, title, text]
  ['refusal', [200, refusalBody('refusal', MESSAGES.refusal)], 'refusal', 'I can\u2019t answer that one', MESSAGES.refusal],
  ['closed', [200, refusalBody('closed', MESSAGES.closed)], 'closed', 'Sri is switched off', MESSAGES.closed],
  ['ceiling', [503, refusalBody('ceiling', MESSAGES.ceiling)], 'ceiling', 'Today\u2019s budget is used up', MESSAGES.ceiling],
  ['rate limited', [429, refusalBody('limited', MESSAGES.minute), undefined, [{ name: 'retry-after', value: '60' }]], 'limited', 'Question limit reached', MESSAGES.minute],
  ['HTML 500', [500, '<!doctype html><title>oops</title>', 'text/html; charset=utf-8'], 'unavailable', 'I can\u2019t answer right now', 'Please try again later.'],
  ['network error', null, 'unavailable', 'I can\u2019t answer right now', 'Please try again later.'],
];
const key = async (k) => {
  const [code, vk, text] = k === 'Enter' ? ['Enter', 13, '\r'] : k === ' ' ? ['Space', 32, ' '] : k === 'Tab' ? ['Tab', 9] : k === 'Escape' ? ['Escape', 27] : [k, 0, undefined];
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

// ---- 6. Sri (A3). GET /api/ask is answered by the stub (sriStatus), POSTs are held and answered here;
// no request reaches a server. Per width: closed (nothing shows), auto-open (once per visitor, ~2 s
// after load, focus stays put, axe 0), reload and another page (no auto-open), cleared storage (auto-
// opens again), storage that throws (at most once per page), the dock's motion (3 cycles, under 5 s,
// then nothing running; nothing under reduced motion), the user-opened panel (focus in, answers,
// sources, refusal and error kinds, Escape and × return focus), and on every page: axe with the dock
// and the overlap rule (see that loop: strict as loaded, at the page end and for every focusable
// control scrolled into view or Tab-focused; at 1440+ also at every scroll position; below 768px the
// first-scroll and full-scroll coverage are reported).
const SRI_COVER = `(() => {
  const dock = document.getElementById('sri-dock');
  const boxes = [...dock.children].filter((e) => getComputedStyle(e).visibility === 'visible').map((e) => e.getBoundingClientRect()).filter((r) => r.width);
  const hit = (r) => r.width > 0 && r.height > 0 && boxes.some((b) => r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom);
  const out = [];
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = tw.nextNode());) {
    if (!n.textContent.trim() || dock.contains(n) || n.parentElement.closest('.sri-panel, [aria-hidden="true"], noscript, script')) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    if ([...r.getClientRects()].some(hit)) out.push(n.textContent.trim().slice(0, 40));
  }
  return out;
})()`;
const sriLines = [];
const settled = () => ev(`(async () => { for (let i = 0; i < 40; i++) { if (!document.getAnimations().some((a) => a.playState === 'running' && /^sri-(open|pop)$/.test(a.animationName))) return 1; await new Promise((r) => setTimeout(r, 50)); } return 0; })()`);
const sriProblem = (w, m) => problems.push(`${w} sri: ${m}`);
const clearStore = () => ev('(() => { try { localStorage.clear(); } catch {} return 1; })()');
const waitFor = (expr, ms = 4000) => ev(`(async () => { const t0 = performance.now(); while (performance.now() - t0 < ${ms}) { if (${expr}) return true; await new Promise((r) => setTimeout(r, 50)); } return !!(${expr}); })()`);
const PANEL_OPEN = `(!!document.querySelector('.sri-panel') && !document.querySelector('.sri-panel').hidden)`;
const SCRIPTS = `performance.getEntriesByType('resource').filter((e) => new URL(e.name).pathname === '/assets/js/assistant.js').length`;
// Phones (<768px): the dock appears on the visitor's first scroll. firstScroll() is a real wheel step
// (deltaY 100, one notch) in the middle of the viewport; it returns whether the dock then shows.
const DOCK_SHOWN = `(!!document.querySelector('.sri-dock') && !document.querySelector('.sri-dock').hidden)`;
const firstScroll = async (w, h) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(w / 2), y: Math.round(h / 2), deltaX: 0, deltaY: 100 });
  return waitFor(DOCK_SHOWN, 2000);
};
// Focusable controls, and a test of a rect against the dock's visible parts (the button; the nudge
// only while it shows).
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';
const DOCK_HITS = `((r) => { const d = document.getElementById('sri-dock'); if (!d || d.hidden) return false; return [...d.children].filter((e) => getComputedStyle(e).visibility === 'visible').map((e) => e.getBoundingClientRect()).some((b) => b.width && r.width && r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom); })`;
// Coverage of text at every scroll position (25px steps): strict at 1440 and up, reported below 768.
const SRI_SCAN = `(() => {
  const max = document.documentElement.scrollHeight - innerHeight;
  let n = 0, hit = 0;
  for (let y = 0; y <= max; y += 25) { scrollTo(0, y); n++; if (${SRI_COVER}.length) hit++; }
  return { n, hit };
})()`;
for (const [w, h, mobile] of WIDTHS) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 0 });
  await motion('no-preference');
  consoleErr.length = 0;
  securityLog.length = 0;
  paused.length = 0;
  let checks = 0;
  const expect = async (what, expr, ok) => { checks++; let v; try { v = await ev(`(async () => { const $ = (s) => document.querySelector(s); const wait = (ms) => new Promise((r) => setTimeout(r, ms)); ${expr} })()`); } catch (e) { v = `threw ${e.message}`; } if (JSON.stringify(v) !== JSON.stringify(ok)) sriProblem(w, `${what}: got ${JSON.stringify(v)}, want ${JSON.stringify(ok)}`); return v; };
  let csp = 0;
  const cspNow = async () => { csp += await ev('window.__csp.length'); };

  // Closed: nothing shows, the contact links stay.
  sriStatus = 'closed';
  await go('/');
  await clearStore();
  for (const p of ['/', '/work/scholium']) {
    statusAsked = 0;
    await go(p);
    await ev('new Promise((r) => setTimeout(r, 2600))');
    await expect(`closed ${p}`, `return { asked: ${statusAsked > 0}, dock: !!$('.sri-dock'), panel: !!$('.sri-panel'), padded: document.documentElement.classList.contains('has-sri'), panelJs: ${SCRIPTS}, noscriptLink: document.querySelectorAll('a[data-ask]').length, contact: document.querySelectorAll('#contact a').length > 0 };`,
      { asked: true, dock: false, panel: false, padded: false, panelJs: 0, noscriptLink: 0, contact: true });
    await cspNow();
  }

  // Open, first visit: the dock, then auto-open about 2 s after load, without moving focus.
  sriStatus = 'open';
  await go('/');
  await clearStore();
  await go('/');
  if (mobile) {
    await expect('phone: dock hidden until the first scroll', `for (let i = 0; i < 40 && !$('.sri-dock'); i++) await wait(25); return { exists: !!$('.sri-dock'), hidden: $('.sri-dock').hidden, y: scrollY, padded: document.documentElement.classList.contains('has-sri') };`, { exists: true, hidden: true, y: 0, padded: true });
    await expect('phone: the first scroll shows it', `return ${await firstScroll(w, h)};`, true);
  }
  await expect('dock', `for (let i = 0; i < 40 && !$('.sri-dock'); i++) await wait(25); const b = $('.sri-bubble'); const r = b.getBoundingClientRect(); const ring = getComputedStyle($('.sri-ring')), bob = getComputedStyle($('.sri-nudge')); return { name: b.getAttribute('aria-label'), size: Math.round(r.width) + 'x' + Math.round(r.height), round: getComputedStyle(b).borderRadius, nudge: $('.sri-nudge').textContent, fixed: getComputedStyle($('.sri-dock')).position, padded: document.documentElement.classList.contains('has-sri'), cycles: [ring.animationIterationCount, bob.animationIterationCount.split(',')[0].trim()], within5s: [ring, bob].every((c) => parseFloat(c.animationDuration) * 3 + parseFloat(c.animationDelay) <= 5), panelJs: ${SCRIPTS} };`,
    { name: 'Open Sri, Srikanth\u2019s AI assistant', size: '58x58', round: '50%', nudge: 'Hi, I\u2019m Sri \u2014 ask me anything', fixed: 'fixed', padded: true, cycles: ['3', '3'], within5s: true, panelJs: 0 });
  await ev(`(() => { const a = document.querySelector('.hero-actions a'); a.focus(); window.__focused = a; return 1; })()`);
  const opened = await waitFor(PANEL_OPEN, 5000);
  await expect('auto-open', `const nav = performance.getEntriesByType('navigation')[0]; return { opened: ${opened}, afterLoad: Math.round((performance.now() - nav.loadEventEnd) / 100) / 10 >= 1.9, focusKept: document.activeElement === window.__focused, flag: localStorage.getItem('sri-auto-opened'), role: $('.sri-panel').getAttribute('role'), label: document.getElementById($('.sri-panel').getAttribute('aria-labelledby')).textContent, modal: $('.sri-panel').getAttribute('aria-modal'), chips: [...document.querySelectorAll('.sri-chip')].map((c) => c.textContent), greeting: /only from this site\u2019s pages/.test($('.sri-body .sri-bot').textContent), stored: $('#sri-stored').getBoundingClientRect().height > 0 && $('#sri-stored').getBoundingClientRect().top >= $('#sri-field').getBoundingClientRect().bottom, dot: !!$('.sri-head .sri-dot'), dockHidden: $('.sri-dock').hidden };`,
    { opened: true, afterLoad: true, focusKept: true, flag: '1', role: 'dialog', label: 'Sri', modal: null, chips: ['Flagship project?', 'Open to which roles?', 'Orchestrate results?'], greeting: true, stored: true, dot: true, dockHidden: true });
  await settled();
  for (const v of await axe()) sriProblem(w, `auto-opened panel: ${v}`);
  await cspNow();

  // A reload and another page: no auto-open. The dock's motion stops after 3 cycles (on phones they
  // start when the first scroll shows the dock).
  await go('/');
  if (mobile) {
    await expect('reload, phone: hidden and still until the first scroll', `await wait(300); return { hidden: $('.sri-dock').hidden, running: document.getAnimations().filter((a) => a.playState === 'running' && /^sri-/.test(a.animationName)).length };`, { hidden: true, running: 0 });
    await firstScroll(w, h);
  }
  await expect('reload: animating at first', `return document.getAnimations().filter((a) => a.playState === 'running' && /^sri-(ring|bob)$/.test(a.animationName)).map((a) => a.animationName + ' x' + a.effect.getTiming().iterations).sort();`, ['sri-bob x3', 'sri-ring x3']);
  await expect('nudge shown while it bobs', `const r = $('.sri-nudge').getBoundingClientRect(); return r.width > 0 && getComputedStyle($('.sri-nudge')).visibility === 'visible';`, true);
  await expect('reload: no auto-open, motion stopped', `await wait(5200); return { open: ${PANEL_OPEN}, running: document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName), infinite: document.getAnimations().filter((a) => a.effect && a.effect.getTiming().iterations === Infinity).length };`, { open: false, running: [], infinite: 0 });
  await expect('nudge at rest (faded out at every width)', `return getComputedStyle($('.sri-nudge')).visibility;`, 'hidden');
  await go('/work/scholium');
  await expect('another page: no auto-open', `await wait(3000); return { dock: !!$('.sri-dock'), open: ${PANEL_OPEN} };`, { dock: true, open: false });

  // Cleared storage: auto-opens again.
  await clearStore();
  await go('/');
  await expect('cleared storage: auto-opens again', `return ${await waitFor(PANEL_OPEN, 5000)};`, true);

  // Storage that throws: auto-opens once on the page, not again after it is closed.
  const blocked = await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } });" });
  await go('/');
  await expect('storage blocked: auto-opens', `return ${await waitFor(PANEL_OPEN, 5000)};`, true);
  await expect('storage blocked: once per page', `$('.sri-x').click(); await wait(2600); return { open: ${PANEL_OPEN}, focus: document.activeElement === $('.sri-bubble') };`, { open: false, focus: true });
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: blocked.result.identifier });
  await cspNow();

  // Opened by the visitor: focus to the field; a conversation; Escape and × give focus back.
  await go('/work/scholium');
  await ev(`(() => { localStorage.setItem('sri-auto-opened', '1'); return 1; })()`);
  await go('/work/scholium');
  await waitFor(`!!document.querySelector('.sri-bubble')`);
  if (mobile) await firstScroll(w, h);
  await ev(`document.querySelector('.sri-bubble').focus(), 1`);
  await key('Enter');
  await expect('opened by Enter', `const ok = ${await waitFor(PANEL_OPEN)}; return { ok, focus: document.activeElement.id, expanded: $('.sri-bubble').getAttribute('aria-expanded'), panelJs: ${SCRIPTS} };`, { ok: true, focus: 'sri-field', expanded: 'true', panelJs: 1 });
  await send('Input.insertText', { text: 'What is Scholium?' });
  await key('Enter');
  const r1 = await nextAsk();
  if (!r1) sriProblem(w, 'no POST for a typed question');
  else {
    const rq = r1.request;
    if (rq.method !== 'POST' || rq.url !== `${base}/api/ask` || rq.postData !== '{"question":"What is Scholium?"}') sriProblem(w, `request ${rq.method} ${rq.url} ${rq.postData}`);
    await expect('typing dots while waiting', `const t = $('.sri-body .sri-typing'); return t && { dots: t.querySelectorAll('span[aria-hidden="true"]').length, said: t.querySelector('.visually-hidden').textContent, inLog: t.parentElement.getAttribute('role'), user: [...document.querySelectorAll('.sri-body .sri-user')].pop().textContent };`, { dots: 3, said: 'Sri is looking through the site\u2026', inLog: 'log', user: 'What is Scholium?' });
    await fulfill(r1, 200, CANNED_ANSWER);
    await expect('answer', `for (let i = 0; i < 40 && $('.sri-typing'); i++) await wait(25); const m = [...document.querySelectorAll('.sri-body .sri-bot')].pop(); const u = [...document.querySelectorAll('.sri-body .sri-user')].pop(); const b = $('.sri-body').getBoundingClientRect(), mr = m.getBoundingClientRect(), ur = u.getBoundingClientRect(); return { strong: [...m.querySelectorAll('strong')].map((x) => x.textContent), items: m.querySelectorAll('ul > li').length, literal: m.textContent.includes('<b>is</b>') && m.textContent.includes('<img src=x'), elements: m.querySelectorAll('img, b, script').length, pwned: window.__pwned ?? null, cite: m.querySelector('.sri-cite') && m.querySelector('.sri-cite').textContent.trim().startsWith('\u2713 sources:'), links: [...m.querySelectorAll('.sri-cite a')].map((a) => a.getAttribute('href')), contact: m.querySelectorAll('.sri-contact').length, botLeft: mr.left - b.left < 20, userRight: b.right - ur.right < 20 && ur.left - b.left > 20, typing: !!$('.sri-typing'), focus: document.activeElement.id };`,
      { strong: ['research agent'], items: 2, literal: true, elements: 0, pwned: null, cite: true, links: ['/work/scholium#back-title', '/#takes'], contact: 0, botLeft: true, userRight: true, typing: false, focus: 'sri-field' });
    await settled();
    for (const v of await axe()) sriProblem(w, `panel with an answer: ${v}`);
  }
  let first = true;
  for (const [what, how, kind, title, text] of NOTES) {
    if (first) await ev(`document.querySelector('.sri-chip').click(), 1`);
    else { await ev(`document.getElementById('sri-field').focus(), 1`); await send('Input.insertText', { text: `Question for the ${what} case` }); await key('Enter'); }
    const r = await nextAsk();
    if (!r) { sriProblem(w, `${what}: no request`); continue; }
    if (first && r.request.postData !== JSON.stringify({ question: 'What is his flagship project?' })) sriProblem(w, `chip sent ${r.request.postData}`);
    if (how) await fulfill(r, ...how); else await send('Fetch.failRequest', { requestId: r.requestId, errorReason: 'Failed' });
    await expect(what, `for (let i = 0; i < 40 && $('.sri-typing'); i++) await wait(25); const m = [...document.querySelectorAll('.sri-body .sri-bot')].pop(); return { kind: m.dataset.kind, title: m.querySelector('strong').textContent, text: m.querySelectorAll('p')[1].textContent, contact: m.querySelector('.sri-contact a').getAttribute('href'), cite: m.querySelectorAll('.sri-cite').length };`,
      { kind, title, text, contact: '/#contact', cite: 0 });
    if (first) { await settled(); for (const v of await axe()) sriProblem(w, `panel with a refusal: ${v}`); }
    first = false;
  }
  await ev(`document.getElementById('sri-field').focus(), 1`);
  await key('Escape');
  await expect('Escape closes, focus to the dock button', `await wait(50); return { open: ${PANEL_OPEN}, focus: document.activeElement === $('.sri-bubble'), expanded: $('.sri-bubble').getAttribute('aria-expanded') };`, { open: false, focus: true, expanded: 'false' });
  await expect('click reopens, focus to the field, script loaded once', `$('.sri-bubble').click(); await wait(100); return { open: ${PANEL_OPEN}, focus: document.activeElement.id, panelJs: ${SCRIPTS}, panels: document.querySelectorAll('.sri-panel').length };`, { open: true, focus: 'sri-field', panelJs: 1, panels: 1 });
  await expect('\u00d7 closes, focus to the dock button', `$('.sri-x').click(); await wait(50); return { open: ${PANEL_OPEN}, focus: document.activeElement === $('.sri-bubble') };`, { open: false, focus: true });
  if (paused.length) sriProblem(w, `${paused.length} unexpected request(s) to /api/`);
  await cspNow();

  // Every page, the overlap rule (ASSISTANT.md A3, Srikanth 2026-11-29). Strict at every width: no text
  // under the dock as loaded (on phones it is hidden there) and at the page end; no focusable control
  // under it when scrolled into view or when reached by a real Tab (WCAG 2.4.11, held stricter: not
  // even partly covered). At 1440 and up also strict at every scroll position (25px steps). Below
  // 768px the first-scroll and full-scroll coverage are reported as numbers. axe with the dock shown.
  const fullStrict = w >= 1440;
  for (const p of pages) {
    await go(p);
    if (!(await waitFor(`!!document.querySelector('.sri-dock')`))) { sriProblem(w, `${p}: no dock`); continue; }
    await ev('new Promise((r) => setTimeout(r, 300))');
    const atLoad = await ev(`({ y: scrollY, shown: ${DOCK_SHOWN}, cover: ${SRI_COVER} })`);
    if (mobile && (atLoad.shown || atLoad.y !== 0)) sriProblem(w, `${p}: on a phone the dock shows before any scroll (scrollY ${atLoad.y})`);
    if (atLoad.cover.length) sriProblem(w, `${p}: text under the dock as loaded: ${JSON.stringify(atLoad.cover)}`);
    if (!(await firstScroll(w, h))) sriProblem(w, `${p}: the first scroll did not show the dock`);
    // "At rest": the 3 cycles and, on phones, the nudge's fade-out have finished (they start when the
    // dock appears; axe mid-fade measures a half-transparent pill).
    await ev(`(async () => { for (let i = 0; i < 80; i++) { await new Promise((r) => setTimeout(r, 100)); if (i >= 40 && !document.getAnimations().some((a) => a.playState === 'running' && /^sri-/.test(a.animationName))) return 1; } return 0; })()`);
    const afterFirst = await ev(`({ y: Math.round(scrollY), cover: ${SRI_COVER} })`);
    if (fullStrict && afterFirst.cover.length) sriProblem(w, `${p}: text under the dock after the first scroll (scrollY ${afterFirst.y}): ${JSON.stringify(afterFirst.cover)}`);
    for (const v of await axe()) sriProblem(w, `${p} with the dock: ${v}`);
    // Every focusable control (outside Sri), scrolled into view.
    const under = await ev(`(async () => {
      const bad = [];
      const els = [...document.querySelectorAll(${JSON.stringify(FOCUSABLE)})].filter((el) => !el.closest('.sri-dock, .sri-panel') && el.getClientRects().length && !el.disabled);
      for (const el of els) {
        el.scrollIntoView({ block: 'end', behavior: 'instant' });
        await new Promise((r) => requestAnimationFrame(() => r()));
        if (${DOCK_HITS}(el.getBoundingClientRect())) bad.push((el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 30));
      }
      return { n: els.length, bad };
    })()`);
    if (under.bad.length) sriProblem(w, `${p}: under the dock when scrolled into view: ${JSON.stringify(under.bad)}`);
    // Every control reached by real Tab presses from the top (the browser scrolls it into view).
    await ev(`(scrollTo({ top: 0, behavior: 'instant' }), document.activeElement && document.activeElement.blur(), 1)`);
    const tabs = under.n + 8;
    // A control taller than the free band (the viewport less scroll-padding top and bottom) can never
    // be wholly clear of the button: it passes if its top edge sits in the band, above the dock (the
    // start and the focus ring's top are visible; WCAG 2.4.11 asks only "not entirely hidden").
    let reached = 0;
    const tabBad = new Set();
    const tall = new Set();
    for (let i = 0; i < tabs; i++) {
      await key('Tab');
      const f = await ev(`(async () => {
        await new Promise((r) => setTimeout(r, 50)); // after the browser's focus scroll and ask.js's correction
        const a = document.activeElement;
        if (!a || a === document.body || a.closest('.sri-dock, .sri-panel')) return null;
        const r = a.getBoundingClientRect();
        const cs = getComputedStyle(document.documentElement);
        const top = parseFloat(cs.scrollPaddingTop) || 0, bottom = parseFloat(cs.scrollPaddingBottom) || 0;
        const isTall = r.height > innerHeight - top - bottom;
        const d = document.querySelector('.sri-bubble').getBoundingClientRect();
        const topClear = r.top >= top - 1 && r.top < d.top;
        return { hit: ${DOCK_HITS}(r) && !(isTall && topClear), tall: isTall, name: (a.getAttribute('aria-label') || a.textContent || a.tagName).trim().slice(0, 40) };
      })()`);
      if (!f) continue;
      reached++;
      if (f.tall) tall.add(f.name);
      if (f.hit) tabBad.add(f.name);
    }
    if (tabBad.size) sriProblem(w, `${p}: under the dock when focused by Tab: ${JSON.stringify([...tabBad])}`);
    await ev(`scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }), 1`);
    const end = await ev(SRI_COVER);
    if (end.length) sriProblem(w, `${p}: text under the dock at the page end: ${JSON.stringify(end)}`);
    const scan = await ev(SRI_SCAN);
    if (fullStrict && scan.hit) sriProblem(w, `${p}: text under the dock at ${scan.hit} of ${scan.n} scroll positions (strict at ${w}px)`);
    sriLines.push(`  ${String(w).padEnd(5)} ${p.padEnd(24)} sri dock: text under it as loaded ${atLoad.cover.length}${mobile ? ' (hidden)' : ''}, at the end ${end.length}; ${under.n} focusable controls clear when scrolled into view, ${reached} Tab stops clear${tall.size ? ` (taller than the free band, top edge clear: ${[...tall].map((x) => `"${x}"`).join(', ')})` : ''}; after the first scroll (y ${afterFirst.y}) ${afterFirst.cover.length}, whole page ${scan.hit} of ${scan.n} positions ${fullStrict ? '(strict)' : '(reported)'}`);
    await cspNow();
  }

  // Reduced motion: no motion at all, auto-open included.
  await motion('reduce');
  await clearStore();
  await go('/');
  await expect('reduced motion: dock, nothing animating', `for (let i = 0; i < 40 && !$('.sri-dock'); i++) await wait(25); await wait(200); return { dock: !!$('.sri-dock'), anims: document.getAnimations().length, ring: getComputedStyle($('.sri-ring')).animationName, nudge: getComputedStyle($('.sri-nudge')).display };`, { dock: true, anims: 0, ring: 'none', nudge: 'none' });
  await expect('reduced motion: auto-open without motion', `const ok = ${await waitFor(PANEL_OPEN, 5000)}; return { ok, anims: document.getAnimations().length, opening: $('.sri-panel').classList.contains('sri-opening') };`, { ok: true, anims: 0, opening: false });
  await motion('no-preference');
  await cspNow();

  const errs = consoleErr.filter((e) => !ASK_EXPECTED.test(e)); // the stub's 429/500/503 and failed request are deliberate
  for (const e of errs.slice(0, 3)) sriProblem(w, `console ${e}`);
  if (csp || securityLog.length) sriProblem(w, `${csp} CSP violation event(s), ${securityLog.length} security log line(s)`);
  sriLines.push(`  ${String(w).padEnd(5)} sri flow: ${checks} checks (closed, auto-open, reload, other page, cleared storage, blocked storage, motion, conversation, Escape/\u00d7, reduced motion); CSP ${csp + securityLog.length}; console errors ${errs.length}`);
}
sriStatus = 'closed';
lines.push(...sriLines);

// JavaScript off: no button semantics on nodes until site.js adds them.
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Emulation.setScriptExecutionDisabled', { value: true });
for (const p of pages) {
  await go(p);
  const doc = await send('DOM.getDocument', { depth: 0 });
  const q = await send('DOM.querySelectorAll', { nodeId: doc.result.root.nodeId, selector: 'svg.diagram .dg-node' });
  const ids = q.result?.nodeIds ?? [];
  const ask = await ev('(() => { const a = [...document.querySelectorAll("[data-ask]")]; return { n: a.length, ok: a.every((x) => x.tagName === "A" && x.getAttribute("href") === "/#contact" && x.textContent === "Ask about my work" && x.getBoundingClientRect().height >= 44), sri: document.querySelectorAll(".sri-dock, .sri-panel").length }; })()');
  if (ask.n > 1 || !ask.ok || ask.sri) problems.push(`JS off ${p}: assistant entry ${JSON.stringify(ask)} (want at most one visible link to /#contact, no dock or panel)`);
  if (ask.n) lines.push(`  JS off ${p.padEnd(24)} "Ask about my work": a link to /#contact (noscript), no dock`);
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
