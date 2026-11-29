// site.js — progressive enhancement (DYNAMIC.md D2, D3, D4). Zero dependencies, loaded deferred from
// 'self'. Without it every page is complete: the diagrams are static and each recorded run is
// listed as text under "Recorded runs". This file only adds controls and one-time motion:
//   - above each diagram with traces, one <button aria-pressed> per trace plus Clear; selecting a
//     trace highlights its path and states it once in a live region; with motion allowed its edges
//     then draw one after another (TRACE_MS each);
//   - each node becomes a button that opens a step popover (what the step does, file · function,
//     and, when the selected trace passes it, what happened there in that run);
//   - D3 entrances, once per page load: the Four Takes clapper bars snap shut, and each diagram's
//     lines draw (labels and nodes never hide). Skipped under prefers-reduced-motion.
//   - D4 loop: with motion allowed, an accent dot travels each diagram's default trace (the data
//     block's `loop`), 6 s along its edges and a 2 s rest, behind a Pause/Play button placed
//     before the diagram. It runs only while the diagram is on screen and the tab is visible, and
//     is gone while a trace is selected, a popover is open or a draw plays. Pause holds for the
//     page view. Under reduced motion there is no dot and no button.
// Content first: nothing is hidden in CSS. A start state (lines undrawn, clapper open) is set by JS
// only with motion allowed and only while its element is off screen, and it plays as soon as any
// of it is on screen. Choosing a trace, Clear, opening a popover or a layout switch cancels a draw
// and leaves the full path. Animations (site.css, screen + no-preference) touch only transform and
// stroke-dashoffset. No inline styles are written as attributes (CSP style-src 'self'); custom
// properties and positions are set through the CSSOM.
(() => {
  'use strict';
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const IO = window.IntersectionObserver;
  const moving = () => !still.matches && !!IO;
  const watch = (mq, f) => (mq.addEventListener ? mq.addEventListener('change', f) : mq.addListener(f));
  const TRACE_MS = 250;
  const ENTER_MS = 300; // per edge
  const ENTER_SPREAD = 560; // last edge starts by then: entrance <= 860 ms
  const CLAP_MS = 180;
  const CLAP_STAGGER = 80;
  const inView = (el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0; };

  // Once per load: arm(el) when it comes within half a screen (still off screen), play() as soon
  // as any of it is visible. If it is already visible when first seen, now() decides (no arm).
  // Returns a stop function.
  function onEntry(el, h) {
    let near, go;
    const stop = () => { if (near) near.disconnect(); if (go) go.disconnect(); near = go = null; };
    near = new IO((es) => {
      if (!near || !es.some((e) => e.isIntersecting)) return;
      near.disconnect(); near = null;
      if (!moving()) return;
      if (inView(el)) { h.now(); return; }
      h.arm();
      go = new IO((es2) => { if (go && es2.some((e) => e.isIntersecting)) { stop(); h.play(); } });
      go.observe(el);
    }, { rootMargin: '50% 0px 50% 0px' });
    near.observe(el);
    return stop;
  }

  // ---- Four Takes: the clapper bars (decorative stripes) snap shut, 80 ms apart.
  for (const ul of document.querySelectorAll('ul.slates')) {
    if (!moving()) break;
    let t = 0;
    const reset = () => { clearTimeout(t); ul.classList.remove('clap-armed', 'clap-play'); };
    const play = () => {
      ul.classList.remove('clap-armed');
      ul.classList.add('clap-play');
      t = setTimeout(reset, CLAP_MS + CLAP_STAGGER * (ul.children.length - 1) + 50);
    };
    onEntry(ul, { arm: () => ul.classList.add('clap-armed'), play, now: play });
    watch(still, reset);
  }

  // ---- Edge drawing (stroke-dashoffset). A dashed edge keeps its dashes: the dash pattern is
  // repeated over the path's length and followed by a gap as long as the path.
  function prep(p, cls, delay, dur) {
    const L = Math.ceil(p.getTotalLength()) + 2;
    let a = (p.getAttribute('stroke-dasharray') || '').trim().split(/[\s,]+/).map(Number).filter((x) => x > 0);
    let dash = L + ' ' + L;
    let len = L;
    if (a.length) {
      if (a.length % 2) a = a.concat(a);
      const per = a.reduce((x, y) => x + y, 0);
      const n = Math.ceil(L / per);
      dash = Array(n).fill(a.join(' ')).join(' ') + ' 0 ' + L;
      len = n * per;
    }
    p.style.setProperty('--dash', dash);
    p.style.setProperty('--len', len + 'px');
    p.style.setProperty('--d', delay + 'ms');
    p.style.setProperty('--t', dur + 'ms');
    p.classList.add(cls);
  }
  // The build never writes a style attribute (CSP), so the one prep() made is dropped whole.
  // Chrome serializes CSSOM edits into the attribute lazily, and a pending one would write
  // style="" back after the removal; the read flushes it first. Never setAttribute('style', …):
  // under style-src 'self' that is a CSP violation (npm run a11y fails on one).
  function undraw(p) {
    p.classList.remove('dg-armed', 'dg-drawing');
    p.getAttribute('style');
    p.removeAttribute('style');
  }

  // Every diagram on the page (DARE-Rec too), whether or not it has traces.
  const svgs = {};
  for (const svg of document.querySelectorAll('svg.diagram[data-diagram]')) {
    (svgs[svg.getAttribute('data-diagram')] = svgs[svg.getAttribute('data-diagram')] || []).push(svg);
  }
  const shown = (slug) => svgs[slug].find((s) => s.getBoundingClientRect().width > 0);
  const draws = {}; // slug -> { timer, stopEntry }
  // Ends any entrance or trace draw on this diagram at once: every line is whole again.
  function stopDraw(slug) {
    const r = draws[slug];
    if (r) { clearTimeout(r.timer); if (r.stopEntry) r.stopEntry(); }
    draws[slug] = null;
    for (const svg of svgs[slug]) for (const p of svg.querySelectorAll('.dg-armed, .dg-drawing')) undraw(p);
    if (afterDraw) afterDraw(slug);
  }
  let afterDraw = null; // the D4 loop, once set up below
  const stopAll = () => { for (const slug of Object.keys(svgs)) stopDraw(slug); };
  watch(still, stopAll);
  // The h/v layout switch (site.css: 1200px): a draw in the layout that just hid is dropped.
  watch(matchMedia('(min-width: 1200px)'), stopAll);

  for (const slug of Object.keys(svgs)) {
    if (!moving()) break;
    const figure = svgs[slug][0].closest('figure') || svgs[slug][0];
    let armed = null;
    const edgesOf = (svg) => {
      const rank = {};
      [...svg.querySelectorAll('.dg-node')].forEach((g, k) => { rank[g.getAttribute('data-node')] = k; });
      const ps = [...svg.querySelectorAll('.dg-edge')];
      const r = ps.map((p) => rank[(p.getAttribute('data-edge') || '').split('>')[0]] || 0);
      const lo = Math.min(...r);
      const hi = Math.max(...r);
      return ps.map((p, k) => [p, hi > lo ? Math.round(((r[k] - lo) / (hi - lo)) * ENTER_SPREAD) : 0]);
    };
    const arm = () => {
      armed = shown(slug);
      if (armed) for (const [p] of edgesOf(armed)) prep(p, 'dg-armed', 0, 0);
    };
    const play = () => {
      const svg = shown(slug);
      if (!svg || svg !== armed || !draws[slug]) { stopDraw(slug); return; }
      for (const [p, delay] of edgesOf(svg)) { undraw(p); prep(p, 'dg-drawing', delay, ENTER_MS); }
      draws[slug].stopEntry = null;
      draws[slug].timer = setTimeout(() => stopDraw(slug), ENTER_SPREAD + ENTER_MS + 50);
    };
    // Already on screen when first seen: its lines were painted, so they are not taken away.
    draws[slug] = { timer: 0, stopEntry: null };
    draws[slug].stopEntry = onEntry(figure, { arm, play, now: () => stopDraw(slug) });
  }

  const dataEl = document.getElementById('diagram-data');
  if (!dataEl) return;
  let data;
  try { data = JSON.parse(dataEl.textContent); } catch (e) { return; }
  const diagrams = data && data.diagrams;
  if (!diagrams) return;

  const SOURCE = { run: 'Recorded run', fixture: 'Test fixture' };
  const KIND = { model: 'Model', code: 'Code', store: 'Store' };
  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const kindOf = (d, id) => KIND[d.nodes[id].kind] || (d.edges.some((e) => e.from === id) ? 'In' : 'Out');

  // "What each step does" on the page, by step name: the popover repeats that line.
  const stepText = {};
  for (const li of document.querySelectorAll('ol.steps:not(.run-steps) > li')) {
    const name = li.querySelector('.step-name');
    const note = li.querySelector('.step-note');
    if (name && note && note.textContent.trim()) stepText[name.textContent.trim()] = note.textContent.trim();
  }

  // ---- Traces: selection is per diagram and applies to both SVG orientations at once, so a
  // width change (h <-> v) keeps it. Only diagrams in the data block get controls.
  const live = Object.keys(svgs).filter((slug) => diagrams[slug]);
  const selected = {};
  const bars = {};
  let uid = 0;

  function select(slug, id) {
    stopDraw(slug);
    const d = diagrams[slug];
    const t = id ? d.traces.find((x) => x.id === id) : null;
    selected[slug] = t ? t.id : null;
    const nodes = new Set(t ? t.steps.map((s) => s.node) : []);
    const edges = new Set(t ? t.steps.slice(1).map((s, k) => t.steps[k].node + '>' + s.node) : []);
    for (const svg of svgs[slug]) {
      svg.classList.toggle('trace-on', !!t);
      for (const g of svg.querySelectorAll('.dg-node')) g.classList.toggle('on', nodes.has(g.getAttribute('data-node')));
      for (const p of svg.querySelectorAll('.dg-edge')) p.classList.toggle('on', edges.has(p.getAttribute('data-edge')));
    }
    const bar = bars[slug];
    if (!bar) return;
    for (const b of bar.buttons) b.setAttribute('aria-pressed', String(b.getAttribute('data-trace') === selected[slug]));
    bar.status.textContent = t
      ? `${SOURCE[t.kind]} ${t.source.item}, ${t.label}: ${t.steps.map((s) => d.nodes[s.node].label).join(', ')}. ${t.outcome} Select a step on the diagram to read what happened there.`
      : 'No run shown.';
    if (opener && opener.slug === slug) fill();
    if (t && moving()) drawTrace(slug, edges);
    syncLoops();
  }

  // The trace's edges in the order it first takes them, TRACE_MS each, in the visible layout.
  // Nodes are highlighted at once; the live region was set once, above.
  function drawTrace(slug, edges) {
    const svg = shown(slug);
    if (!svg) return;
    let k = 0;
    for (const key of edges) {
      const p = svg.querySelector(`.dg-edge[data-edge="${CSS.escape(key)}"]`);
      if (p) prep(p, 'dg-drawing', TRACE_MS * k++, TRACE_MS);
    }
    draws[slug] = { timer: setTimeout(() => stopDraw(slug), TRACE_MS * k + 50), stopEntry: null };
  }

  for (const slug of live) {
    const d = diagrams[slug];
    if (!d.traces || !d.traces.length) continue;
    const figure = svgs[slug][0].closest('figure') || svgs[slug][0];
    const bar = make('div', 'trace-bar');
    const title = make('p', 'label label-xs trace-bar-title', 'Show a recorded run on the diagram');
    title.id = 'trace-bar-' + ++uid;
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-labelledby', title.id);
    const row = make('div', 'trace-btns');
    const buttons = d.traces.map((t) => {
      const b = make('button', 'trace-btn', t.label);
      b.type = 'button';
      b.setAttribute('data-trace', t.id);
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => select(slug, selected[slug] === t.id ? null : t.id));
      row.appendChild(b);
      return b;
    });
    const clear = make('button', 'trace-btn trace-clear', 'Clear');
    clear.type = 'button';
    clear.addEventListener('click', () => select(slug, null));
    row.appendChild(clear);
    const status = make('p', 'trace-status');
    status.setAttribute('aria-live', 'polite');
    bar.append(title, row, status);
    figure.parentNode.insertBefore(bar, figure);
    bars[slug] = { buttons, status };
  }

  // ---- Step popovers: one per page, inside <main> (position: relative in site.css).
  const host = document.querySelector('main') || document.body;
  const pop = make('div', 'step-pop');
  pop.id = 'step-pop';
  pop.hidden = true;
  host.appendChild(pop);
  let opener = null; // { g, slug, id }
  let pinned = false;
  let timer = 0;
  let refocusing = false;
  let pointerInPop = false;
  // After Escape, hover opens nothing until the pointer moves: closing the popover can uncover
  // another node under a still pointer, and that must not pop up in its place (WCAG 1.4.13).
  let muted = null;
  let pointer = { x: -1, y: -1 };

  function fill() {
    const { slug, id } = opener;
    const d = diagrams[slug];
    const n = d.nodes[id];
    pop.textContent = '';
    pop.appendChild(make('p', 'label label-xs', kindOf(d, id)));
    pop.appendChild(make('p', 'step-pop-name', n.label));
    const what = stepText[n.label] || n.sub;
    if (what) pop.appendChild(make('p', 'step-pop-what', what));
    if (n.file) {
      const p = make('p', 'step-pop-code');
      p.append(make('code', null, n.file), ' · ', make('code', null, n.fn));
      pop.appendChild(p);
    }
    const t = selected[slug] && d.traces.find((x) => x.id === selected[slug]);
    const hits = t ? t.steps.map((s, k) => ({ s, k })).filter((x) => x.s.node === id) : [];
    if (hits.length) {
      const box = make('div', 'step-pop-run');
      box.appendChild(make('p', 'label label-xs', 'In this run: ' + t.label));
      for (const { s, k } of hits) box.appendChild(make('p', null, (hits.length > 1 ? `Step ${k + 1}: ` : '') + s.note));
      pop.appendChild(box);
    }
  }

  function place() {
    if (!opener) return;
    const r = opener.g.querySelector('.dg-box').getBoundingClientRect();
    if (!r.width) { close(); return; } // its SVG is hidden at this width
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const m = 12;
    const gap = 10;
    pop.style.width = Math.min(320, vw - 2 * m) + 'px';
    const pw = pop.offsetWidth;
    const ph = pop.offsetHeight;
    const left = Math.max(m, Math.min(r.left + r.width / 2 - pw / 2, vw - m - pw));
    // Above the node only if it fits there clear of the sticky header and not below; otherwise
    // below, where its top is always in view and the page scrolls to the rest. Never over the node.
    const head = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 0;
    const below = vh - m - r.bottom - gap >= ph || r.top - gap - head - m < ph;
    const top = below ? r.bottom + gap : r.top - gap - ph;
    const base = host.getBoundingClientRect();
    pop.style.left = left - base.left + 'px';
    pop.style.top = top - base.top + 'px';
  }

  function open(g, slug, pin) {
    clearTimeout(timer);
    stopDraw(slug);
    if (opener && opener.g !== g) close();
    opener = { g, slug, id: g.getAttribute('data-node') };
    syncLoops();
    pinned = pin;
    fill();
    pop.hidden = false;
    g.setAttribute('aria-expanded', 'true');
    g.setAttribute('aria-describedby', pop.id);
    place();
  }

  function close(refocus) {
    clearTimeout(timer);
    if (!opener) return;
    const g = opener.g;
    opener = null;
    pinned = false;
    pointerInPop = false;
    pop.hidden = true;
    g.setAttribute('aria-expanded', 'false');
    g.removeAttribute('aria-describedby');
    syncLoops();
    if (refocus && document.activeElement !== g) {
      refocusing = true;
      g.focus();
      refocusing = false;
    }
  }

  const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (!pinned) close(); }, 200); };
  const keyboardFocus = (g) => { try { return g.matches(':focus-visible'); } catch (e) { return true; } };

  for (const slug of live) {
    const d = diagrams[slug];
    for (const svg of svgs[slug]) {
      // Its nodes become buttons; role="img" would make them presentational.
      svg.setAttribute('role', 'group');
      svg.classList.add('is-live');
      for (const g of svg.querySelectorAll('.dg-edges, .dg-labels')) g.setAttribute('aria-hidden', 'true');
      for (const g of svg.querySelectorAll('.dg-node')) {
        const id = g.getAttribute('data-node');
        if (!d.nodes[id]) continue;
        g.setAttribute('tabindex', '0');
        // Named from its own content (kind, label, subtitle: Chrome gives "CODE Input checks
        // deterministic rules"); an aria-label would not match the visible text (WCAG 2.5.3).
        g.setAttribute('role', 'button');
        g.setAttribute('aria-expanded', 'false');
        g.setAttribute('aria-controls', pop.id);
        const mine = () => opener && opener.g === g;
        // A click pins a popover that hover opened; otherwise click and Enter/Space toggle it.
        g.addEventListener('click', () => { if (mine() && !pinned) pinned = true; else if (mine()) close(); else open(g, slug, true); });
        g.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          if (mine()) close(); else open(g, slug, true);
        });
        g.addEventListener('focus', () => { if (!refocusing && keyboardFocus(g)) open(g, slug, false); });
        g.addEventListener('blur', () => setTimeout(() => {
          if (opener && opener.g === g && !pointerInPop && document.activeElement !== g) close();
        }, 0));
        g.addEventListener('pointerenter', (e) => {
          if (e.pointerType !== 'mouse' || muted) return;
          if (opener && opener.g === g) clearTimeout(timer); else if (!pinned) open(g, slug, false);
        });
        g.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && opener && opener.g === g) later(); });
      }
    }
  }

  pop.addEventListener('pointerenter', () => clearTimeout(timer));
  pop.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') later(); });
  pop.addEventListener('pointerdown', () => { pointerInPop = true; });
  document.addEventListener('pointerdown', (e) => {
    if (!opener || pop.contains(e.target) || opener.g.contains(e.target)) return;
    close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && opener) { e.preventDefault(); muted = { ...pointer }; close(true); }
  });
  document.addEventListener('pointermove', (e) => {
    pointer = { x: e.clientX, y: e.clientY };
    if (muted && (e.clientX !== muted.x || e.clientY !== muted.y)) muted = null;
  });
  window.addEventListener('resize', place);

  // ---- D4: the looping dot. Its position is written per frame as the SVG circle's cx/cy
  // attributes (geometry, not style: no CSP concern); a CSS animation can't follow a run's edges
  // in both layouts. The dot sits under the nodes, so it passes behind them between edges.
  const LOOP_MS = 6000;
  const REST_MS = 2000;
  let paused = false; // for this page view only
  const loops = [];
  function geom(L, svg) {
    L.svg = svg;
    L.segs = [];
    L.total = 0;
    for (let k = 1; k < L.trace.steps.length; k++) {
      const p = svg.querySelector(`.dg-edge[data-edge="${CSS.escape(L.trace.steps[k - 1].node + '>' + L.trace.steps[k].node)}"]`);
      if (!p) continue;
      const len = p.getTotalLength();
      L.segs.push({ p, len, at: L.total });
      L.total += len;
    }
    const vb = svg.viewBox.baseVal;
    const scale = vb && vb.width ? svg.getBoundingClientRect().width / vb.width : 1;
    L.dot.setAttribute('r', (5 / scale).toFixed(2)); // 5 px on screen
    const nodes = svg.querySelector('.dg-nodes');
    nodes.parentNode.insertBefore(L.dot, nodes);
  }
  function put(L) {
    const d = Math.min(L.t / LOOP_MS, 1) * L.total;
    let s = L.segs[0];
    for (const x of L.segs) if (d >= x.at) s = x;
    const pt = s.p.getPointAtLength(Math.min(d - s.at, s.len));
    L.dot.setAttribute('cx', pt.x.toFixed(1));
    L.dot.setAttribute('cy', pt.y.toFixed(1));
  }
  function halt(L) { cancelAnimationFrame(L.raf); L.raf = 0; L.last = 0; }
  function frame(L, now) {
    L.t = (L.t + Math.min(now - (L.last || now), 100)) % (LOOP_MS + REST_MS);
    L.last = now;
    put(L);
    L.raf = requestAnimationFrame((n) => frame(L, n));
  }
  // One rule for every state change: show the dot only with motion allowed and nothing else on
  // the diagram; run it only while also unpaused, on screen and in a visible tab.
  function sync(L) {
    const ok = moving();
    L.bar.hidden = !ok;
    const svg = ok && !selected[L.slug] && !opener && !draws[L.slug] && shown(L.slug);
    if (!svg) { halt(L); L.dot.remove(); L.t = 0; return; }
    if (L.svg !== svg || !L.dot.isConnected) geom(L, svg);
    if (!L.segs.length) return;
    put(L);
    if (paused || !L.near || document.hidden) halt(L);
    else if (!L.raf) L.raf = requestAnimationFrame((n) => frame(L, n));
  }
  function syncLoops() { for (const L of loops) sync(L); }

  for (const slug of live) {
    const d = diagrams[slug];
    const trace = d.loop && d.traces && d.traces.find((x) => x.id === d.loop);
    if (!trace || !IO) continue;
    const figure = svgs[slug][0].closest('figure') || svgs[slug][0];
    const bar = make('div', 'loop-bar');
    const btn = make('button', 'loop-btn', 'Pause motion');
    btn.type = 'button';
    btn.addEventListener('click', () => {
      paused = !paused;
      for (const L of loops) L.btn.textContent = paused ? 'Play motion' : 'Pause motion';
      syncLoops();
    });
    bar.append(btn, make('p', 'loop-note', `The moving dot follows ${SOURCE[trace.kind].toLowerCase()} ${trace.source.item}, ${trace.label}.`));
    figure.parentNode.insertBefore(bar, figure);
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('class', 'dg-dot');
    dot.setAttribute('aria-hidden', 'true');
    const L = { slug, trace, bar, btn, dot, svg: null, segs: [], total: 0, t: 0, raf: 0, last: 0, near: false };
    loops.push(L);
    new IO((es) => { L.near = es.some((e) => e.isIntersecting); sync(L); }).observe(figure);
    sync(L);
  }
  if (loops.length) {
    afterDraw = syncLoops;
    watch(still, syncLoops);
    document.addEventListener('visibilitychange', syncLoops);
  }
})();
