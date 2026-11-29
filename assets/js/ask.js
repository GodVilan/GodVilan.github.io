// ask.js — Sri's dock (ASSISTANT.md A3). Zero dependencies, deferred, every page. JS off: the
// <noscript> link to /#contact.
// 1. GET /api/ask; unless {"open": true}, nothing is added. 2. A fixed dock (nudge + 58px button);
// motion in site.css. html.has-sri pads the footer and sets scroll-padding-bottom. Phones (<768px):
// the dock appears on the first scroll. 3. The button adds assistant.js and opens it, focus in the
// field. Auto-open: once per visitor (localStorage flag, set when it opens; if storage fails, once
// per page), ~2 s after load, non-modal, focus not moved.
(() => {
  'use strict';
  const API = '/api/ask';
  const SRC = '/assets/js/assistant.js';
  const AUTO_KEY = 'sri-auto-opened';
  const SVG = 'http://www.w3.org/2000/svg';
  const OPEN = '.sri-panel:not([hidden])';
  let pending = false;
  let auto = 0;

  const seen = () => { try { return localStorage.getItem(AUTO_KEY) === '1'; } catch { return false; } };
  const mark = () => { try { localStorage.setItem(AUTO_KEY, '1'); } catch { /* once per page */ } };
  const el = (tag, cls, attrs) => {
    const n = tag === 'svg' || tag === 'path' ? document.createElementNS(SVG, tag) : document.createElement(tag);
    if (cls) n.setAttribute('class', cls);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };

  function withPanel(then) {
    if (window.srnAssistant) { then(window.srnAssistant); return; }
    if (pending) return;
    pending = true;
    const s = el('script', '', { src: SRC });
    s.onload = () => { pending = false; if (window.srnAssistant) then(window.srnAssistant); };
    s.onerror = () => { pending = false; s.remove(); };
    document.head.append(s);
  }

  function dock() {
    const d = el('div', 'sri-dock', { id: 'sri-dock' });
    const nudge = el('span', 'sri-nudge', { 'aria-hidden': 'true' });
    nudge.textContent = 'Hi, I’m Sri — ask me anything';
    const b = el('button', 'sri-bubble', { type: 'button', 'aria-label': 'Open Sri, Srikanth’s AI assistant', 'aria-expanded': 'false' });
    const svg = el('svg', '', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' });
    svg.append(el('path', '', { d: 'M13 2 4 14h7l-1 8 9-12h-7z' }));
    b.append(el('span', 'sri-ring', { 'aria-hidden': 'true' }), svg);
    b.addEventListener('click', () => { clearTimeout(auto); mark(); withPanel((p) => p.open({ focus: true })); });
    d.append(nudge, b);
    // WCAG 2.4.11: focus that lands partly under the button scrolls clear of it, after the browser's
    // own focus scroll (a task later). scrollIntoView honours scroll-padding; a control taller than
    // the free band gets its top aligned instead.
    addEventListener('focusin', (e) => {
      const t = e.target;
      if (d.hidden || !t.closest || t.closest('.sri-dock,.sri-panel')) return;
      setTimeout(() => {
        const r = t.getBoundingClientRect();
        const q = b.getBoundingClientRect();
        const s = getComputedStyle(document.documentElement);
        const band = innerHeight - parseFloat(s.scrollPaddingTop) - parseFloat(s.scrollPaddingBottom);
        if (r.right > q.left && r.left < q.right && r.bottom > q.top && r.top < q.bottom) t.scrollIntoView({ block: r.height > band ? 'start' : 'nearest' });
      });
    });
    // Phones: hidden until the first scroll (one passive listener); a page loaded scrolled shows it.
    // Closing an auto-opened panel shows it too (focus returns to its button).
    if (matchMedia('(max-width: 767px)').matches && scrollY === 0) {
      d.hidden = true;
      addEventListener('scroll', () => { if (!document.querySelector(OPEN)) d.hidden = false; }, { passive: true, once: true });
    }
    document.body.append(d);
    document.documentElement.classList.add('has-sri');
  }

  function autoOpen() {
    if (seen()) return;
    const go = () => { if (seen() || document.querySelector(OPEN)) return; mark(); withPanel((p) => p.open({ focus: false })); };
    const later = () => { auto = setTimeout(go, 2000); };
    if (document.readyState === 'complete') later(); else addEventListener('load', later, { once: true });
  }

  fetch(API, { method: 'GET', credentials: 'same-origin', headers: { accept: 'application/json' } })
    .then((r) => (r.ok && /^application\/json\b/i.test(r.headers.get('content-type') || '') ? r.json() : null))
    .then((s) => { if (s && s.open === true) { dock(); autoOpen(); } })
    .catch(() => { /* closed: nothing shows */ });
})();
