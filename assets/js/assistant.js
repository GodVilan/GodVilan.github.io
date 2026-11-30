// assistant.js — Sri's panel (ASSISTANT.md A3, after v1-live's "Sri"). Zero dependencies, from 'self'.
// Never on a page at load: assets/js/ask.js adds it when the dock button is pressed or when Sri
// auto-opens (once per visitor), and calls srnAssistant.open({ focus }).
//
//   - A non-modal role="dialog" card, bottom-right (full width at the bottom on phones). Opened by
//     the button: focus moves to the field. Auto-opened: focus stays where it was. Escape (from
//     inside the panel) and × close it and return focus to the dock button.
//   - Header: "Sri" avatar, the green open dot, "Srikanth's AI assistant", ×. A greeting, three
//     question chips, the conversation (the visitor's messages right, Sri's left), the field and
//     → send, the footer line and the "what's stored" line.
//   - POST /api/ask (same origin; CSP connect-src 'self'), {question}; contract in api/ask.mjs.
//     While waiting, typing dots (createElement). An answer gets a "✓ source" line whose links go
//     to each citation's url#id (same-site "/path#id" only). Every other kind shows its title, the
//     server's message and the contact link, never sources.
//   - Rendering like v1-live's sriRender: **bold**, *italic*, `code`, "- " and "1. " lists, built
//     as DOM nodes; nothing the server sends is ever parsed as HTML.
// No style writes (classes in site.css; motion only under prefers-reduced-motion: no-preference),
// no storage (ask.js keeps the one auto-open flag), no cookies, no analytics.
(() => {
  'use strict';
  if (window.srnAssistant) return;
  const API = '/api/ask';
  const CONTACT = '/#contact';
  const MAX_CHARS = 300;
  const TIMEOUT_MS = 30000;
  const SVG = 'http://www.w3.org/2000/svg';
  const GREETING = 'Hi, I’m **Sri**, Srikanth’s AI assistant. I answer only from this site’s pages, and I link the section each answer comes from. For anything else, I’ll point you to his contact links.';
  // [label, question]: recruiter-facing questions chosen for the UI (not eval items). Each mirrors
  // content/assistant.json ui.chips, where check.mjs checks that BM25 ranks a relevant anchor in the
  // top 3.
  const CHIPS = [
    ['Flagship project?', 'What is his flagship project?'],
    ['Open to which roles?', 'Which roles is Srikanth open to?'],
    ['Orchestrate results?', 'How did he place in the HackerRank Orchestrate competitions?'],
  ];
  const HREF = /^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?#[A-Za-z0-9_-]+$/;
  const KINDS = {
    refusal: ['I can’t answer that one', 'I can only answer questions about Srikanth’s work that this site covers.'],
    closed: ['Sri is switched off', 'I’m not taking questions right now. Everything I know is on these pages.'],
    ceiling: ['Today’s budget is used up', 'I’ll be back after midnight UTC. Everything I know is on these pages.'],
    limited: ['Question limit reached', 'That’s a lot of questions in a short time. Please wait a minute and try again.'],
    invalid: ['That question couldn’t be sent', 'Please ask a short question about Srikanth’s work.'],
    unavailable: ['I can’t answer right now', 'Please try again later.'],
  };

  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'text') n.textContent = v;
      else n.setAttribute(k, v);
    }
    for (const c of kids) if (c) n.append(c);
    return n;
  };

  // ---- rendering (v1-live's sriRender, as DOM nodes)
  function inline(parent, str) {
    const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
    let last = 0;
    let m;
    while ((m = re.exec(str))) {
      if (m.index > last) parent.append(str.slice(last, m.index));
      const t = m[0];
      parent.append(t[0] === '`' ? el('code', { text: t.slice(1, -1) }) : t.startsWith('**') ? el('strong', { text: t.slice(2, -2) }) : el('em', { text: t.slice(1, -1) }));
      last = re.lastIndex;
    }
    if (last < str.length) parent.append(str.slice(last));
  }
  const BULLET = /^\s*[-*]\s+/;
  const NUMBER = /^\s*\d+\.\s+/;
  function render(box, text) {
    const lines = String(text).replace(/\r\n/g, '\n').split('\n');
    let i = 0;
    while (i < lines.length) {
      if (!lines[i].trim()) { i++; continue; }
      const kind = BULLET.test(lines[i]) ? BULLET : NUMBER.test(lines[i]) ? NUMBER : null;
      if (kind) {
        const list = el(kind === BULLET ? 'ul' : 'ol');
        while (i < lines.length && kind.test(lines[i])) { const li = el('li'); inline(li, lines[i].replace(kind, '')); list.append(li); i++; }
        box.append(list);
        continue;
      }
      const p = el('p');
      let first = true;
      while (i < lines.length && lines[i].trim() && !BULLET.test(lines[i]) && !NUMBER.test(lines[i])) {
        if (!first) p.append(el('br'));
        inline(p, lines[i]);
        first = false;
        i++;
      }
      box.append(p);
    }
  }

  // ---- the panel
  let panel, body, field, sendBtn, bubble;
  let busy = false;
  const svg = (d, cls) => {
    const s = document.createElementNS(SVG, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    if (cls) s.setAttribute('class', cls);
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    s.append(p);
    return s;
  };

  function build() {
    const close = el('button', { type: 'button', class: 'sri-x', 'aria-label': 'Close Sri' }, '×');
    body = el('div', { class: 'sri-body', role: 'log', 'aria-label': 'Conversation with Sri' });
    field = el('input', { id: 'sri-field', type: 'text', maxlength: String(MAX_CHARS), placeholder: 'Ask about his work…', autocomplete: 'off', enterkeyhint: 'send', 'aria-label': 'Ask Sri a question', 'aria-describedby': 'sri-stored' });
    sendBtn = el('button', { type: 'submit', class: 'sri-send', 'aria-label': 'Send' }, svg('M4 11h12.2l-5.6-5.6L12 4l8 8-8 8-1.4-1.4 5.6-5.6H4z'));
    const chips = el('div', { class: 'sri-chips', role: 'group', 'aria-label': 'Suggested questions' },
      ...CHIPS.map(([label, q]) => {
        const c = el('button', { type: 'button', class: 'sri-chip', text: label });
        c.addEventListener('click', () => ask(q));
        return c;
      }));
    const form = el('form', { class: 'sri-input', novalidate: '' }, field, sendBtn);
    panel = el('div', { class: 'sri-panel', id: 'sri-panel', role: 'dialog', 'aria-labelledby': 'sri-title', hidden: '' },
      el('div', { class: 'sri-head' },
        el('div', { class: 'sri-avatar', 'aria-hidden': 'true', text: 'Sri' }),
        el('div', null,
          el('h2', { class: 'sri-title', id: 'sri-title', text: 'Sri' }),
          el('p', { class: 'sri-sub' }, el('span', { class: 'sri-dot', 'aria-hidden': 'true' }), 'Srikanth’s AI assistant')),
        close),
      body, chips, form,
      el('p', { class: 'sri-foot', text: 'answers only from this site’s pages · declines anything off-topic' }),
      el('p', { class: 'sri-stored', id: 'sri-stored', text: 'No question or answer text is stored or logged: only request counts and cost.' }));
    const hello = el('div', { class: 'sri-msg sri-bot' });
    render(hello, GREETING);
    body.append(hello);

    close.addEventListener('click', () => shut(true));
    form.addEventListener('submit', (e) => { e.preventDefault(); const v = field.value.replace(/\s+/g, ' ').trim(); if (!v) { field.focus(); return; } field.value = ''; ask(v); });
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); shut(true); } });
    // Following a source or the contact link leaves the panel; the page takes focus.
    panel.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('a[href]')) shut(false); });
    panel.addEventListener('animationend', () => panel.classList.remove('sri-opening'));
    document.body.append(panel);
  }

  // A classic (space-taking) scrollbar adds its width to the right gutter, so the visitor's bubble would
  // sit 16px + the bar from the edge while Sri's sits 16px from the left; .sri-bar trims the right padding
  // while there is one. Overlay scrollbars take no width, so nothing changes there.
  const scroll = () => { body.classList.toggle('sri-bar', body.offsetWidth > body.clientWidth); body.scrollTop = body.scrollHeight; };
  const moving = () => matchMedia('(prefers-reduced-motion: no-preference)').matches;
  const dock = () => document.getElementById('sri-dock');

  function open(opts) {
    if (!panel) build();
    bubble = dock() && dock().querySelector('.sri-bubble');
    if (panel.hidden) {
      panel.hidden = false;
      if (moving()) panel.classList.add('sri-opening');
      if (dock()) dock().hidden = true;
      if (bubble) bubble.setAttribute('aria-expanded', 'true');
      scroll();
    }
    if (opts && opts.focus) field.focus();
  }
  function shut(giveFocus) {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    panel.classList.remove('sri-opening');
    if (dock()) dock().hidden = false;
    if (bubble) { bubble.setAttribute('aria-expanded', 'false'); if (giveFocus) bubble.focus(); }
  }

  function userMsg(q) { body.append(el('div', { class: 'sri-msg sri-user', text: q })); scroll(); }
  function typing() {
    const t = el('div', { class: 'sri-typing' }, el('span', { class: 'visually-hidden', text: 'Sri is looking through the site…' }), el('span', { 'aria-hidden': 'true' }), el('span', { 'aria-hidden': 'true' }), el('span', { 'aria-hidden': 'true' }));
    body.append(t);
    scroll();
    return t;
  }
  function source(c) {
    if (!c || typeof c.href !== 'string' || !HREF.test(c.href)) return null;
    return el('a', { href: c.href, text: typeof c.heading === 'string' && c.heading.trim() ? c.heading.trim() : c.href });
  }
  function botMsg(d) {
    const m = el('div', { class: 'sri-msg sri-bot' });
    if (d && d.kind === 'answer' && typeof d.answer === 'string' && d.answer.trim()) {
      render(m, d.answer);
      const links = (Array.isArray(d.citations) ? d.citations : []).map(source).filter(Boolean);
      if (links.length) {
        const cite = el('p', { class: 'sri-cite' }, el('span', { class: 'sri-tick', 'aria-hidden': 'true', text: '✓' }), ` source${links.length === 1 ? '' : 's'}: `);
        links.forEach((a, i) => { if (i) cite.append(', '); cite.append(a); });
        m.append(cite);
      }
      if (d.contact === CONTACT) m.append(el('p', { class: 'sri-contact' }, el('a', { href: CONTACT, text: 'Srikanth’s contact links' })));
    } else {
      const kind = d && typeof d.kind === 'string' && d.kind !== 'answer' && Object.prototype.hasOwnProperty.call(KINDS, d.kind) ? d.kind : 'unavailable';
      const [title, fallback] = KINDS[kind];
      const text = d && typeof d.refusal === 'string' && d.refusal.trim() && d.refusal.length <= 600 ? d.refusal.trim() : fallback;
      m.classList.add('sri-note');
      m.dataset.kind = kind;
      m.append(el('p', null, el('strong', { text: title })), el('p', { text }), el('p', { class: 'sri-contact' }, el('a', { href: CONTACT, text: 'Srikanth’s contact links' })));
    }
    body.append(m);
    scroll();
  }

  async function ask(q) {
    if (busy || !q) return;
    busy = true;
    sendBtn.setAttribute('aria-disabled', 'true');
    userMsg(q);
    const t = typing();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    let data = null;
    try {
      const res = await fetch(API, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: q.slice(0, MAX_CHARS) }),
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: ctl.signal,
      });
      if (/^application\/json\b/i.test(res.headers.get('content-type') || '')) data = await res.json();
    } catch { data = null; }
    clearTimeout(timer);
    t.remove();
    botMsg(data);
    busy = false;
    sendBtn.removeAttribute('aria-disabled');
    if (!panel.hidden && panel.contains(document.activeElement)) field.focus();
  }

  window.srnAssistant = Object.freeze({ open, close: () => shut(true) });
})();
