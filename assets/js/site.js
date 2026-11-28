// site.js — progressive enhancement for the case-study diagrams (DYNAMIC.md D2). Zero dependencies,
// loaded deferred from 'self'. Without it every page is complete: the diagrams are static and each
// recorded run is listed as text under "Recorded runs". This file only adds controls:
//   - above each diagram with traces, one <button aria-pressed> per trace plus Clear; selecting a
//     trace highlights its path at once (no drawing; motion is D3) and states it in a live region;
//   - each node becomes a button that opens a step popover (what the step does, file · function,
//     and, when the selected trace passes it, what happened there in that run).
// Data comes only from <script type="application/json" id="diagram-data">. No inline styles are
// written as attributes (CSP style-src 'self'); positions are set through the CSSOM.
(() => {
  'use strict';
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
  // width change (h <-> v) keeps it.
  const svgs = {};
  for (const svg of document.querySelectorAll('svg.diagram[data-diagram]')) {
    const slug = svg.getAttribute('data-diagram');
    if (diagrams[slug]) (svgs[slug] = svgs[slug] || []).push(svg);
  }
  const selected = {};
  const bars = {};
  let uid = 0;

  function select(slug, id) {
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
  }

  for (const slug of Object.keys(svgs)) {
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
    if (opener && opener.g !== g) close();
    opener = { g, slug, id: g.getAttribute('data-node') };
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
    if (refocus && document.activeElement !== g) {
      refocusing = true;
      g.focus();
      refocusing = false;
    }
  }

  const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (!pinned) close(); }, 200); };
  const keyboardFocus = (g) => { try { return g.matches(':focus-visible'); } catch (e) { return true; } };

  for (const slug of Object.keys(svgs)) {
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
})();
