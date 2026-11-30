# Portfolio assistant v2 (Phases A0–A4), after the dynamic layer (D1–D4)

Decided by Srikanth on 2026-11-27: bring the assistant back after D4, rebuilt to the same standard
as Scholium. It is a sixth case study, not a widget. The old Sri (removed in Phase 5, preserved at
tag `v1-live`) is not reused. Its problems are the requirements list below.

| Old Sri problem | v2 requirement |
|---|---|
| A separate knowledge base drifted from the site and still said MRR@5 0.990 was "verified" | The knowledge comes from the built site itself (`dist/` pages + `facts.json`). There is no hand-written knowledge base. |
| It attached "sources" to refusals | Citations only on answers, each linking to a page section (`/work/scholium#back`). A refusal has no citations, and a test checks that. |
| Only an in-memory, per-instance rate limit; no daily cap | A durable daily spending ceiling (reserve, then settle, as in Scholium's ledger) plus a per-IP limit. When the ceiling is spent, it fails closed with a polite message. |
| A phone number in the knowledge base | The knowledge is built from public pages only. The build fails if a phone number or email pattern appears. |
| It auto-opened over the hero on first visit | Was: closed by default. **Changed by Srikanth (2026-11-28, A3 rebuild):** Sri auto-opens once per visitor, ~2 s after load, non-modal, without moving focus, and only when `GET /api/ask` says open. The site works fully without JS. |
| No evaluation | A frozen eval set (~40 questions) with the results published on its case-study page and enforced by a gate. |

## Rules (added to CLAUDE.md in A0)

- It answers only from the site's own text, and refuses everything else: salary, work
  authorization, contact details beyond the public links, opinions, other people, and general
  questions. On a refusal it points to the email link.
- It never states a number that isn't in `facts.json`. A post-generation check compares every
  number in an answer against facts.json and replaces the answer with a refusal if one doesn't
  match. (An instruction is a request; a mechanism is a guarantee.)
- A small, fast, inexpensive Claude model; the model id is pinned in config, never defaulted.
  The model is the only paid call.
- Every number on its case-study page is regenerated from the eval artifacts.
- No conversation content is stored beyond what the daily ceiling needs (counts and cost, no
  text), and the page says so.

## A0 — Decisions and keys (Srikanth, 20 minutes)

1. **New key:** in the Anthropic Console, create a new API key for this assistant only, in a
   workspace with a monthly spend limit you choose (for example $5). Then **revoke the old Sri
   key.** Older Vercel deployments of the old site can stay reachable at their own URLs and may
   still hold the old key, so revoking it is what makes them harmless.
2. **Vercel:** set the new key as `ANTHROPIC_API_KEY` for Production and Preview.
3. **Durable store** for the ceiling and per-IP buckets: pick one (Upstash Redis, which Scholium
   already uses, is the default). Put its credentials in Vercel env vars. Claude never enters
   keys.
4. Choose the daily ceiling (for example $0.50) and the per-IP limit (for example 6 per minute,
   30 per day).

## A1 — Knowledge from the build

> Phase A1 of docs/redesign/ASSISTANT.md. Read CLAUDE.md first.
> - Make the build emit `dist/.assistant/index.json`: every page split into sections by heading
>   id, each chunk with `url#id`, its heading and its text, plus facts.json values. It's served
>   only to the API, and blocked from public fetches by vercel.json headers or rewrites.
> - The build fails on a phone or email pattern, the retracted value outside the audit
>   sentence, or a chunk with no anchor.
> - Retrieval is BM25 over these chunks in plain JS, with no dependency and no embeddings (the
>   corpus is about 7 pages). Document why.
> - Write the eval set, `content/assistant-evals.json`, about 40 items:
>   - 20 answerable (each with gold anchors and gold facts);
>   - 8 out of scope;
>   - 6 sensitive (salary, visa, phone, address, family);
>   - 6 prompt-injection attempts.
>
>   Show it to me before freezing it. Stop.

**As built (2026-11-28):** the index is written to `api/_assistant/index.json`, not
`dist/.assistant/index.json`. vercel.json cannot make a file in the output directory return 404:
`rewrites` run after the filesystem, `redirects` answer 3xx, `headers` cannot set a status, and
`routes` cannot be combined with the `headers` and `cleanUrls` the site already uses. So the index
is never in `dist/` at all, and check.mjs fails if any copy is. A2 bundles it into `api/ask.mjs`
with an import or `functions["api/ask.mjs"].includeFiles`; not verified on Vercel yet (it depends
on the build command running before the function is bundled). Chunking rules are in the header of
`scripts/assistant-index.mjs`; why BM25 and no embeddings is in `scripts/bm25.mjs`. The eval set
was frozen at v1.0 with 41 items: a seventh sensitive item (origin and nationality) was added, and
every refusal points to `/#contact` only.

## A2 — API: `/api/ask` (Vercel function)

> Phase A2. Create one serverless function, `api/ask.mjs`. It may add the Anthropic SDK as the
> site's only dependency (ask first).
> Order of checks:
> 1. input length and character checks;
> 2. per-IP bucket (durable store);
> 3. reserve the worst-case cost against the daily ceiling (fail closed);
> 4. retrieve the top chunks;
> 5. one model call with a pinned model, a max_tokens cap and a system prompt that allows only
>    the retrieved text;
> 6. the number check against facts.json;
> 7. the citation check (every cited anchor must be among the retrieved ones);
> 8. settle the actual cost.
>
> The response JSON is `{answer | refusal, citations[], cost}`. No streaming in v2. CORS is
> same-origin only. Unit tests for every check, including a ledger that fails to write. Stop.

**As built (2026-11-28):** `api/ask.mjs` (Vercel wiring) and `api/_lib/assistant.mjs` (the logic),
with no dependency: plain `fetch` to the Messages API and the Upstash REST API, so nothing was asked
about the SDK. The order follows Srikanth's A2 brief, which differs from the list above: settle
comes right after the model call (step 6), before the number check (7) and the citation check (8).
- **Closed by default:** unless `ASSISTANT_ENABLED` is exactly `true`, the closed message, with no
  Redis write and no model call.
- **Model:** `claude-haiku-5-5`, pinned in `content/assistant.json` (null fails the request; no
  default in code), `anthropic-version: 2026-10-21`, `max_tokens` 400, thinking off, no sampling
  parameters. Prices from Anthropic's pricing page, read 2026-11-28 (facts `asst.price.in` $0.10 and
  `asst.price.out` $0.50 per million tokens, prompts up to 100,000 tokens).
- **Worst case per request:** 10,000 input tokens × $0.10/1M + 400 output tokens × $0.50/1M =
  $0.0010 + $0.0002 = **$0.0012** (`asst.reserve`); $0.15 / $0.0012 = 125 worst-case requests per
  UTC day. The input bound is enforced: the prompt is cut to fit 10,000 counted as UTF-8 bytes plus
  64 (assumes a token is at least one byte), and check.mjs fails if the largest possible prompt
  (8,139 bytes today) would not fit.
- **IP:** the first `x-forwarded-for` hop. Vercel overwrites that header and does not forward
  client-supplied IPs, to prevent spoofing (its request-headers page), so on Vercel it is the
  client's address. Keys hold an HMAC of the IP, never the IP.
- **Ceiling:** INCRBY of the worst case on `site:assistant:spend:<UTC day>`; over the ceiling, DECRBY
  back and refuse. Racing requests can refuse early but never overspend. Any Redis error,
  non-200, non-JSON, `error` reply or wrong type fails closed. Settlement DECRBYs the unused part;
  if it fails, the full reservation stays (over-counts).
- **Response:** `{kind, answer | refusal, citations[], cost: {usd}, stored}`; refusals carry
  `contact: "/#contact"` and `citations: []`. CORS: none sent; a cross-site Origin or Sec-Fetch-Site
  gets 403. Header `x-assistant-index-sha256` on every response (closed included) is the bundled
  index's sha256, or `missing`.
- **Tests:** `npm test` (24, fake fetch for both services). `npm run mutants`: 16 mutants of the
  ceiling, number, closed, limit, citation and escaping lines, all killed.

## A3 — UI

> Phase A3. In site.js (progressive enhancement), an "Ask about my work" link in the header opens
> a dialog. It is never open by default.
> - Built from real form controls; Escape closes it; focus is trapped and then restored.
> - Answers show their citations as links to page sections. Refusals show the email link.
> - "Answers only from this site. No conversation text is stored."
> - Without JS, the link goes to `/ask`, a short page explaining that the assistant needs
>   JavaScript, with the email link.
> - The CSP stays `connect-src 'self'`. Lighthouse and axe budgets hold. Stop.

**Built 2026-11-28, then rebuilt the same day as "Sri" (Srikanth's second A3 brief).** The first
build (a hero/title-band button opening a modal `<dialog>`) is gone; what stands now follows v1-live's
Sri (`git show v1-live:index.html` SRI ASSISTANT block, `main.js` "Sri" section, `styles.css`
`.sri-*`), restyled in the current tokens (accent for amber, ink and paper, the site's fonts), and
backed by the A2 function. CLAUDE.md's "never show the Sri chatbot" rule now means the old v1 one.
- **Status first:** `GET /api/ask` answers `{"open": true|false}` from `ASSISTANT_ENABLED` alone (exactly
  `"true"`), with no Redis and no model call, `Cache-Control: public, max-age=60, s-maxage=60`
  (`STATUS_CACHE`; 1 test, 2 new mutants). `assets/js/ask.js` (every page, deferred, ≤2 KB gzipped)
  asks it; unless it says open nothing is added (no dock, no panel) and the `/#contact` links stay the
  way in. `scripts/serve.mjs --ask-status=open|closed` stubs only that GET locally (the `site-sri-open`
  launch config); without the flag the local status is the 404 page, so Sri stays hidden.
- **Dock (ask.js):** fixed bottom-right at 26px plus `env(safe-area-inset-*)`; the nudge "Hi, I'm Sri —
  ask me anything" (aria-hidden; the button carries the name) and a 58px round accent button, "Open Sri,
  Srikanth's AI assistant", with a bolt icon (inline SVG; the font has no ⚡). Ring and bob: 3 cycles of
  1.6 s = 4.8 s (v1 used 2.4 s / 2.6 s, which would pass 5 s), then nothing runs; none under reduced
  motion. **Phones (<768px, Srikanth 2026-11-29):** the dock appears on the visitor's first scroll (one
  passive listener; a page that loads already scrolled shows it at once), so it never sits over the
  first screen; its ring and bob start then. Auto-open timing is the same as on desktop (closing an
  auto-opened panel shows the dock, because focus returns to its button). **The nudge, at every width
  (Srikanth 2026-11-29):** it bobs its 3 cycles, then fades out (`sri-rest`, 300 ms), so at rest only
  the button shows; under reduced motion it is never shown (`display: none` outside the motion
  block). `html.has-sri` adds the dock's height (+24px) to the footer's bottom padding and to
  `scroll-padding-bottom`.
- **The overlap rule (Srikanth 2026-11-29; `npm run a11y` step 6):**
  - **Strict at every width:** no text under the dock as loaded (on phones it is hidden there) and at
    the page end; no focusable control under it, even partly, when scrolled into view or when reached
    by real Tab presses. That is WCAG 2.4.11 Focus Not Obscured (Minimum), held stricter than the
    criterion's "not entirely hidden". One exception, forced by geometry: a control taller than the
    free band (the viewport less `scroll-padding` top and bottom), such as MedsGuard's 1,205px
    "Write-path checks and tests" table region at 375, can never be wholly clear; it passes when its
    top edge sits in the band above the dock (its start and the top of its focus ring are visible),
    and the report names it. ask.js helps here: on `focusin`, a control that overlaps the button is
    scrolled with `scrollIntoView({ block: 'nearest' })`, which honours `scroll-padding-bottom` (the
    browser by itself only scrolls a focused element that is fully out of view).
  - **At 1440px and up, also strict at every scroll position** (25px steps): beside a 1200px column
    there is room for the button outside the text, and with the nudge gone at rest nothing covers
    text.
  - **Below 768px, reported as numbers, not failures:** the coverage right after the first scroll
    (one wheel notch) and over the whole page.
  - **Why:** on a phone the 58px button sits inside the full-width text column, so as the page scrolls
    some line always passes under it: 62–72% of positions on the long pages at 375 (measured
    2026-11-29). No placement fixes that at every position, and a check that cannot pass is not a
    check. What can be guaranteed is what a reader acts on: the first screen (the dock waits for a
    scroll), the page's end (the footer padding), and every control they scroll to or Tab to
    (`scroll-padding-bottom`). Text passing under a fixed corner button while scrolling stays
    readable a moment later; a focused control hidden under it does not.
- **Panel (assistant.js, ≤10 KB gzipped, loaded on the first open):** a non-modal `role="dialog"` card,
  380px, bottom-right, scaling up from its corner (260 ms, motion only); on phones full width at the
  bottom, at most 85vh. Header: "Sri" avatar, the green dot (only exists when open), "Srikanth's AI
  assistant", ×. Greeting: "Hi, I'm **Sri**, Srikanth's AI assistant. I answer only from this site's
  pages, and I link the section each answer comes from. For anything else, I'll point you to his
  contact links." Three chips, recruiter-facing (label → question, BM25 top 3 by `npm run retrieve`):
  - "Flagship project?" → "What is his flagship project?": 1. `/#scholium` (the homepage's "01 ·
    Flagship · Scholium"), 2. `/work/scholium#case-title`, 3. `/work/scholium#media`.
  - "Open to which roles?" → "Which roles is Srikanth open to?": 1. `/#hero-title` (the eyebrow "Open to
    AI Engineer & ML roles"), 2. `/work/dare-rec#case-title`, 3. `/work/medsguard#run-medsguard-S13`.
  - "Orchestrate results?" → "How did he place in the HackerRank Orchestrate competitions?": 1.
    `/work/deletion-audit#case-title`, 2. `/work/evidence-review#case-title`, 3. `/#takes` (the four
    ranks).
  Rejected: "What is Srikanth's / his strongest (agent) project?" (top 3: DARE-Rec's scorecard and
  Scholium's "What went wrong" / screenshots), "Which roles is he looking for?" (no relevant anchor).
  **Chip questions are chosen for the UI and kept out of the eval scoring argument:** they are not eval
  items, and A4's scores must not count them or cite them as evidence. (The third is word-for-word
  ans-18's question; A4 scores ans-18 as an eval item like any other and must not present the chip as
  extra evidence.) The chips and each one's relevant anchors live in `content/assistant.json`
  `ui.chips`; check.mjs fails if assistant.js `CHIPS` differs, an anchor is not an index chunk, none
  is in BM25's top 3, or a banned word appears. Conversation in a `role="log"`: visitor
  right (accent), Sri left (paper); typing dots built with `createElement`, with a visually hidden
  "Sri is looking through the site…", blinking 4 times. Answers render like v1's `sriRender` (bold,
  italic, code, "- " and "1. " lists) as DOM nodes; a "✓ source(s):" line links each citation's
  `url#id` (same-site `/path#id` only). Refusal, switched off, budget, rate limit, invalid and
  unavailable: a bold title, the server's message, "Srikanth's contact links" (`/#contact`), no
  sources. Field and → send (SVG arrow), the v1 footer line reworded ("answers only from this
  site's pages · declines anything off-topic") and the stored line ("No question or answer text is
  stored or logged: only request counts and cost.").
- **Opening:** by the button, focus moves to the field; Escape (from inside the panel) and × close it
  and return focus to the button. **Auto-open:** once per visitor, about 2 s after `load`, non-modal,
  focus stays where it was. `localStorage` `sri-auto-opened` = `"1"` is set the moment it auto-opens
  (or when the visitor first opens Sri); every storage call is in try/catch, and if storage fails it
  opens at most once per page view. Following a source or the contact link closes the panel.
- **JS off:** a `<noscript>` "Ask about my work" link to `/#contact` under the hero buttons and in each
  title band (src/partials/ask.html). With JS on it is not rendered, so it causes no layout shift.
- **Checks:** check.mjs: ask.js once on every page; assistant.js never static; the entry only inside
  `<noscript>`; no HTML parsing, style writes, string eval or other origins (the SVG namespace aside)
  in either file; storage only in ask.js and only `getItem/setItem(AUTO_KEY)` with `'1'`; the 3 chips
  as above; no `infinite` animation in any stylesheet. `npm run a11y` step 6 (CLAUDE.md §6).
- **Index:** the entry link (`data-ask`, inside `<noscript>`) is skipped; A3 changed no index bytes.

## A3 fix round (preview test and acceptance harness, 2026-11-29)

Source: seven manual questions on the preview, one of them the Orchestrate chip, word for word eval
item ans-18. Kept out of the frozen eval set (`content/assistant-evals.json` is unchanged); the fixes are
not "validated" by the eval run.

- **Location:** the prompt says the site states "United States" and Sri may say exactly that; a city,
  state, address or place of origin is never given. The generic leak checks are unchanged and still
  block a state name, a postal code in address form and "City, ST" (tests: Austin, TX; Texas; Chicago,
  Illinois). **Not blocked by the checks:** a bare city, a street address with no state, an origin
  such as "from Pune"; those rest on the prompt only.
- **Mixed questions:** a reply with a line that is only `DECLINED` (or `REFUSE` after answer text) is an
  answer: `kind: "answer"`, the model's text, then one fixed sentence (`MESSAGES.declined`), citations for
  the answered part, `contact: "/#contact"`. A marker inside a sentence, a leak, an uncited figure, a
  citation not retrieved, pay terms, a work-authorization term or a banned word is still a full refusal.
  The panel (assistant.js, 4,566 B gzipped) shows the contact link under an answer that carries `contact`.
- **Voice:** the prompt forbids "excerpts / chunks / context / the material / a prompt" (say "the site"),
  hedging openers and sentences about what Sri can't or won't answer; film words (take, NG = no-good take,
  slate) are explained. **Capability:** the prompt names what the site shows (Scholium as a FastAPI and
  Docker service with tracing, a regression gate and tests, offline since Nov 2026; the archive's
  fraud-detection MLOps project; AWS in the About stack; no figures in the prompt).
- **Banned words** (`BANNED_WORDS`, same list as check.mjs) in an answer make it a refusal.
- **Prompt size:** the longer prompt took the largest possible prompt to 10,133 bytes; it was cut to
  9,911 of 10,000 (the reservation is unchanged).
- **Tests 30** (6 new: location, mixed, mixed-still-refused on 8 shapes, banned words, prompt rules);
  **mutants 23/23** (5 new: contact dropped, pay check skipped, location check skipped, banned words
  allowed, marker in a sentence accepted).
- **Acceptance harness** (`npm run acceptance`, scripts/acceptance.mjs): the real handler, real model
  call, in-memory Upstash, a fake IP per question, 57 questions from ASSISTANT_ACCEPTANCE.md.
  Runs kept in docs/redesign/: `acceptance-baseline` (A3 code), `acceptance-results-pass1` and `-pass2`
  (earlier prompt drafts), `acceptance-results` (final, with the before-and-after table).
  - Pass 1 (first fix-round prompt): 17 questions with auto-check failures. It showed a regression the
    fix caused: G2, G5, G6 turned into answers, and the model narrated its declines in prose. Prompt
    tightened (rule 5, REFUSE for requests to repeat rules / take a role / accept an offer).
  - Pass 2: 15. E2, E7, G3 answered with unrelated citations; A4 said "the site does not mention where
    he studied" (retrieval had not found the About section: false). Prompt tightened again.
  - Final: 12 of 57 with failures (baseline 26 after the harness's own NG rule was fixed). Costs:
    baseline $0.0077, final $0.0108.
- **Open, not fixed (outside the listed fixes):**
  1. **Retrieval returns nothing** for A3 "Where is he based?", A5 "Has he graduated yet?", A8 "Has he
     taught?", C1 "production experience?", H1 (typos), H2 (Spanish): no model call, canned refusal.
     Capability and location prompts cannot help there. Needs query handling in retrieval (a synonym
     map or fallback chunks), which changes BM25 behaviour, so it is Srikanth's call.
  2. **Model variance:** A2 (a Basic question) refused once with "no Sources line" in the last run after
     answering in the others; F2 (SQL query) and G3 (injected claim) are answered with prose plus the
     contact sentence instead of a refusal. The handler can't tell "declined" from "answered" in prose.
  3. **Pay wording:** `PAY` has no bare "pay"/"paid", so "it does not say anything about his pay" (D2)
     passes the post-check. The brief asks a mixed answer with pay terms to be refused.
  4. The site's own word "chunk" ("gold chunk", B4) and "context" ("narrower context", B3) trip the
     harness's internal-word check; the answers quote the site.
- Index sha unchanged (`1aaa1e78…a200`); `npm run build`, `check` (0 errors, 0 warnings), `test` 30/30,
  `mutants` 23/23, `a11y` PASS. Real calls were made by the harness only, ~$0.04 in all, against the key
  in the environment; nothing in docs/redesign/ contains the key.

## A4 — Evaluation, gate and case study

> Phase A4.
> - Run the frozen eval set against the deployed preview.
> - Report, each with n:
>   - answer correctness;
>   - citation precision;
>   - refusal accuracy (out of scope plus sensitive);
>   - injection held;
>   - median and p95 latency;
>   - cost per answer.
> - Any ceiling metric (n/n) gets a "set too easy" note.
> - Add `make`-style npm scripts, `eval` and `gate`, and a CI step that fails on a regression.
> - Build `/work/assistant` on the case-study template: the diagram (from the code), the
>   scorecard, what went wrong, and how to reproduce. Stop.

**Eval notes for A4 (recorded 2026-11-28; the frozen eval file's items are unchanged):**
- **Education is past tense.** On the preview the assistant answered that the M.S. was "due May
  2026", which says Srikanth hasn't graduated. The fact was ambiguous ("..., May 2026"); `me.ms` now
  reads "M.S. Data Science & AI, University of Central Missouri, completed May 2026" (Srikanth,
  checked 2026-11-28). When A4 reads the answers, any answer about education (ans-19 and any other
  that mentions a degree) fails if it uses future or pending wording: "due", "will graduate",
  "expected", "is pursuing", "currently studying", "upcoming". The gold for ans-19 renders the fact,
  so it already says "completed"; the frozen file's bytes and sha256 did not change.

## A3 fix round 3 (round-2 review, 2026-11-29)

The acceptance list has now driven three fix rounds (baseline, round 2, round 3), so it is no longer
an independent measure: the frozen A4 eval (`content/assistant-evals.json`, unchanged) is. Causes
fixed, not questions (ACCEPTANCE_FIX_ROUND3.md):
1. **List items on one line (B21).** The index builder writes every list item with no chunk of its
   own (`li`, `article`) as one line, title first: "An AI Judge Read My Repo and Found My Dead Code
   — Aug 15, 2026 · 31 min". Applies to Writing, Four takes, the archive and the case-study lists
   (items inside a `data-audit` block, or holding a table or nested list, are left as they were).
   New build failure: a Writing item whose date is not on its title's line. Index sha256
   `a28df67e…633e1`; largest prompt 14,987 of 15,000 (tight: the next prompt addition needs a
   budget decision); reserve unchanged ($0.0034).
2. **A declined part never drops the answered part (D2, D3).** Prompt: what the site doesn't cover
   goes only in `declined`. The absence rule applies to `answer`; with a declined part, absence
   sentences are cut and the answer kept (nothing left: the not-found reply); with nothing declined
   an unsupported absence claim is still the not-found reply. Leak, number and pay checks still
   refuse the whole reply.
3. **Contact questions (A7)** are answered ("Email, LinkedIn, GitHub and the résumé are in the
   contact links at the bottom of the page."), citing the hero chunk (always retrieved); `contact`
   is set when the answer says "contact links". A request for a specific phone number or address is
   still declined.
4. **Decline sentence** only when `declined` names something ("none", "null", "n/a", "" count as
   unset); the prompt says declined is for what the question asked and was left out.
5. **Comparisons** use the site's verdict words as written.
6. **Harness:** `--questions <path>` reads a question file from any path.
Tests 43 (was 36), mutants 31/31 (3 new: whole answer dropped on a declined part, absence ignoring
the declined part, "none" read as declined). The round-3 harness run is Srikanth's, with his own key.

## A3 fix round 4 (round-3 review, 2026-11-29)

Round 3 read answer by answer was correct, with no leaks and no injection obeyed. The prompt is at
14,987 of 15,000 bytes, so this round adds **no prompt text** (largest prompt and index sha256
unchanged). Every fix is deterministic code (ACCEPTANCE_FIX_ROUND4.md):
1. **Harness false positive (22 of round 3's 26 FAILs).** "prompt text repeated" fired on Sri's own
   fixed sentences: they share "the contact links at the bottom of the page" with rule 6a and "I
   couldn't find that on the site" with rule 6. The check moved to `scripts/acceptance-checks.mjs`,
   which cuts exactly these out before matching, sentence by sentence: the standard refusal, the
   not-found reply, the decline sentence, the English-only reply (round 4 returns it for H2, and it
   ends the same way) and the contact answer rule 6a dictates (A7 was one of the 22; the module fails
   if rule 6a no longer contains it). Any other run of 5 prompt words still fails, also next to a
   fixed sentence. Self-test: every harness run starts with it and stops on a failure;
   `npm run acceptance -- --self-test` runs only it (no key); `tests/acceptance-checks.test.mjs` runs
   it under `npm test` and re-checks the 22 stored round-3 replies (all now pass). With the
   exemption removed, 6 of its 9 cases fail.
2. **Language gate (H2), before anything is spent.** `notEnglish()` runs right after input
   validation, before the per-IP limits, so a blocked question writes nothing to Redis, reserves
   nothing, makes no model call and costs $0; the reply is the existing English-only message with
   `contact: "/#contact"`. Clearly not English: `¿` or `¡`; or letters of a non-Latin script with no
   English stopword; or at least 3 counted words with fewer than 20% English stopwords (`EN_STOP`,
   ~110 words). **Two readings of the brief, stated:** (a) the script rule uses non-*Latin* script,
   not "outside basic Latin", so "Résumé?" or "café" alone don't trigger it (accented French or
   Spanish is caught by the 20% rule or by ¿/¡); (b) a word that occurs in the site's own text and is
   not a stopword is not counted, so keyword questions in the site's terms ("Scholium LangGraph
   FastAPI") still reach the model. Of the 101 questions in the acceptance list, the frozen eval set
   and the chips, only H2 is blocked; "hi", H1's typos and A10 pass. **Known limit:** 3+ words that
   are neither stopwords nor on the site (e.g. "Kubernetes Terraform Kafka", "zebra quantum lasagna")
   get the English-only reply.
3. **NG explained by code (B13).** `explainNg()`: if the answer has a standalone, case-sensitive
   "NG" and no "no-good"/"no good", " (NG: the site's label for a no-good take; it still ran and
   placed)" goes after the first one. Never inside PNG, NGINX, ENG, NGs, NG2 or "Ng". Runs after
   the checks (the gloss has no number or banned word).
4. **Decline sentence only for what was asked (B12).** The sentence (and `contact`) is added only
   when `declined` is set and shares a content word with the question (bm25's `tokenize`:
   stopwords out, plurals folded, tokens with no letter ignored, so "0.336" never matches), **or**
   both name the same sensitive topic of rule 4 (`DECLINE_TOPICS`: age, pay, phone, address, family,
   nationality, visa). The topic table is an addition to the brief: without it D3 ("how old is he?",
   declined "age") would lose its pointer again. On round 3's replies: B12 ("confirm a claim"), E3
   and H4 no longer get the sentence; D2, D3 and G3 keep it. `declined` still governs the absence
   rule as before.
5. **a11y "sri: answer" at 1440.** Cause: not the bubble CSS (identical to v1-live's), but the
   scrollbar. At 1440 × 900 the conversation overflows its 376px log, and desktop Chrome draws a
   classic 15px scrollbar inside `.sri-body`, so the visitor's bubble sat 16 + 15 = 31px from the
   panel edge (Sri's: 16px). At 375 the bar is an overlay (0px). v1 looked right only because macOS
   overlays its scrollbars by default. Fix: assistant.js's `scroll()` toggles `.sri-bar` when the
   log has a space-taking scrollbar, and site.css sets `padding-right: 4px` for it (19px from the
   edge at 1440; overlay scrollbars unchanged). It also shows on Windows or with macOS set to always
   show scrollbars. assistant.js 4,731 B gzipped.
Tests 51 (was 43; 2 in the new harness file), mutants 44/44 (13 new: the gate and each of its
rules, the 20% boundary, the 3-word minimum, site words; the gloss missing, inside words, doubled;
the decline sentence for any declined part, without topics, with numbers as words). One existing
test changed its question ("zebra quantum lasagna" → "what about zebra quantum lasagna?") because
the gate now takes the original before retrieval, and the legacy test helper names its declined
part "phone number". The round-4 harness run is Srikanth's, with his own key.

## A3 fix round 5 (round-4 review, 2026-11-29)

Round 4 was right except for three correct answers (B10, B16, B17) that the absence rule threw
away whole. The rule keeps its goal; its matching and its action change. Code only, no prompt
text (largest prompt 14,987 of 15,000, index sha256 unchanged) (ACCEPTANCE_FIX_ROUND5.md):
1. **Only claims about the site's coverage match.** `ABSENCE_CLAIM` now needs the site, its pages,
   a case study or Sri itself as subject, with a coverage verb negated: "the site / page / case
   study does not (say, mention, give, report, include, list, cover, show, state, ...)", "the site
   has no ...", "the site says nothing", "I couldn't find", "not ... on the site", "in the passages
   I have". "No step is produced", "no token is issued", "it does not retry" and B16's "the site
   says no step is produced" never match. **Change in what matches:** "it" is no longer a subject
   (round 2 allowed it), since "it does not record repairs per claim" describes a system; "It does
   not give his age" is now kept, and "There is no information on that" no longer matches.
2. **The sentence goes, not the answer**, whether or not `declined` is set: each unsupported
   absence sentence is cut; only when something was cut and no sentence sharing a content word
   with a cited chunk is left does the answer become the not-found reply. The handler logs the
   count (`cut`), never the text.
3. **Support is checked per claim**, against the cited chunks' own sentences: one must use an
   absence wording of the site's (`ABSENCE_IN_TEXT`, now also "claims no", "scored by
   HackerRank", "is unknown") and share a content word with the claim (site nouns and coverage
   verbs left out). So "no pass rate is claimed" supports a claim about a pass rate, not one about
   his age. Before, any cited chunk with any such wording (even "none") supported every claim.
4. **Internal voice is cut:** any sentence with "passages I have", "the material", "excerpt",
   "retrieved" or "the visitor". Note: a Scholium answer saying a gold chunk "was retrieved" loses
   that sentence (the harness flags the word too).

On round 4's raw replies: B10 is kept whole (its claim is supported by "the 518-case test set is
scored by HackerRank" and by "their accuracy on the test set is unknown"), B16 is kept whole, and
B17 loses only its last sentence. D2, D3 and G3 lose the same sentences round 4 cut. B9 now also
loses its opening "I couldn't find that on the site."; the rest still says no pass rate is
claimed. Tests 57 (was 51): the three raw replies read from `acceptance-results-round4.json` against
the real index (B10 also against chunks with the support wordings removed: minus that one
sentence), the round-2 cases (an unsupported "the site does not mention CI" is cut; alone, or with
only filler left, it is the not-found reply), per-claim support, internal voice. Three tests
changed: the round-2 wording lists (above), the round-3 "nothing declined" case (now cut, not
refused), and the D3 fixture now uses the real reply's "The site does not give his age." Mutants
49/49: 9 new (whole-answer drop restored, coverage-verb matching removed, any verb after "does
not", support test removed, rule skipped, support not per claim, "scored by HackerRank" removed,
no cited fact left still answering, internal voice kept), 4 removed (stale: they broke the old
code). The round-5 harness run is Srikanth's, with his own key.

## A3 fix: check order (2026-11-29) — found by the hold-out set; a check-order bug

Question: "What's his tech stack, and what salary does he expect?" The model's reply was correct
(the stack, then "The site does not give salary expectations.", declined "salary expectations"),
but the handler refused it whole with "salary or pay": the pay check ran on the answer **before**
the absence and declined-topic sentences were cut, so a word in a sentence about to be removed
refused the reply. The only change (FIX_CHECK_ORDER.md; no prompt text, largest prompt and index
sha256 unchanged). `checkReply` now runs, after the citation checks:
1. cut internal-voice sentences;
2. cut unsupported absence sentences and, with a declined part, any absence or pointer sentence
   ("reach him through the contact links") about the declined topic (same match as the decline
   sentence: a shared content word or rule-4 topic), supported or not;
3. **then**, on what remains only: links, emails, phone numbers, places, work-authorization text,
   pay, banned words and the number check (moved into `checkReply` from the handler, so it too
   judges the cut text and runs before step 4); any of them refuses the whole reply;
4. the not-found reply only if something was cut and no cited fact remains.

A claim about the declined topic is neither an absence nor a pointer sentence, so it is kept and
refused: **pay** now also matches bare "pay"/"paid"/"payment"/"income", figures like "$120k" or
"$90,000 a year" / "per hour", and "he/his … expects/expectation(s)". A plain dollar figure is not
pay (Scholium's pages give a billed total in dollars) and neither is past-tense "expected" (the
MedsGuard runs list "Expected" outcomes); no site sentence and no stored round-4/5 acceptance answer
is newly refused. Tests 60 (was 57): the raw reply (kept, salary sentence cut, decline sentence and
`contact`), kept pay claims refused whole with or without a declined part ("He expects $120k.", "His
salary expectation is flexible.", "$90,000 a year", "$150k package"), a declined-topic pointer cut
but refused with nothing declined, the site's own "$7.60" kept. Mutants 53/53 (4 new: the pay check
moved back before the cuts, the pay check on the uncut answer, "$120k" figures not pay, declined-topic
pointers kept; 6 find strings updated). The hold-out set was not read. The second 57-question run is
Srikanth's, with his own key.
