# CLAUDE.md — operating brief for srikanthreddynandireddy.me

Read this first in every session. It is the running state of the redesign: what the site is,
the rules that govern it, what is done, and what is not. Keep it dense; detail lives in
`docs/redesign/`.

---

## 1. What this is

The personal site of Srikanth Reddy Nandireddy, an applied AI engineer looking for AI Engineer,
Applied AI and ML roles in the US. The audience is recruiters and engineering hiring managers who
give the site about 30 seconds. The site exists to send them to evidence: case studies, repos,
eval numbers, and what went wrong.

- **Redesign:** "Four Takes, flat". A static, text-first site in the film-slate look (direction A).
  No 3D, no avatar, no chatbot, no splash screen.
- **Design reference:** `docs/redesign/design/*.dc.html` (desktop home, Scholium case study,
  phone home). These are mockups, not production code: match their layout, type and colours,
  but write clean semantic HTML.
- **Plan:** `docs/redesign/PLAN.md`. One phase per session.
- **Facts:** `content/facts.json`. This is the only source of numbers on the site.

## 2. Working agreement — follow exactly

- **Phase-gated.** Do one phase from PLAN.md per session. At the end, report honestly whether it
  is fully complete, list what is not verified, and **stop and wait** for approval.
- **Never commit, push, open pull requests or deploy.** Srikanth does all of that himself. When a
  phase closes, give him a one-line commit message.
- **When a phase closes, update §6 (Status) of this file** before reporting.
- Work on the branch Srikanth checked out (`redesign-flat`). Never touch `main`.

## 3. Integrity rules — non-negotiable

- **Every number comes from `content/facts.json`**, written in pages as `{{fact:id}}`. Never type a
  number into a page. A fact without a `source` is not allowed. If a number is needed and is not
  in facts.json, stop and ask; do not look it up and add it yourself.
- **Never headline a perfect or near-perfect metric** (≥0.95, or n/n). If one is needed, put it in
  the body with its n and a footnote saying the set is too easy.
- **Always state n inline** with a metric ("70% on 20 labelled claims").
- **Banned words in our prose:** production-grade, production-ready, enterprise-scale, at scale,
  high-throughput, cutting-edge, state-of-the-art, passionate, leverage, robust, seamless.
  `npm run check` enforces this.
- Say **"not verified"** rather than claiming something works.
- **No placeholders ship.** `[WORK AUTHORIZATION]`, `[N]`, `TODO`, `{{fact:` left unresolved:
  `npm run check` fails the build.
- **No live demo claims.** Scholium's Space is offline (HF PRO cancelled Nov 2026). Never write
  "live" or link the old Space URL.
- **Never show:** the retracted v2.1 MRR@5 0.990 as a current result (only inside the audit story,
  marked retracted), the phone number, the Sri chatbot, skill bars, tool-logo walls, intro-level
  certificates (Anthropic AI Fluency, Google "Data, Data, Everywhere", AWS Academy).

## 4. Stack decisions (made; do not revisit without asking)

- **Static HTML + one CSS file + a ~150-line zero-dependency Node build.** No framework, no npm
  dependencies. `scripts/build.mjs` assembles `src/pages/**` with `src/partials/*`, resolves
  `{{fact:id}}` from `content/facts.json`, and writes `dist/`. Vercel runs `npm run build` and
  serves `dist/`.
- **Fonts self-hosted** in `assets/fonts/` (woff2, latin subset, OFL licences committed): League
  Gothic (display), Instrument Sans (body), JetBrains Mono (labels and data). No Google Fonts
  request at runtime.
- **JavaScript:** none required. Every page must work with JS disabled.
- **Hosting:** Vercel (existing project). `cleanUrls: true`, `trailingSlash: false`.
- **Video (later):** self-hosted MP4 + poster + `.vtt` captions + text transcript. Until it exists,
  the case study shows the static screenshot from the Scholium repo (`docs/img/landing.png`,
  captured 2026-10-11 from the then-live Space; say so in the caption).

## 5. Design tokens (from the mockups)

| Token | Value | Use |
|---|---|---|
| `--paper` | `#F3F0E9` | page ground |
| `--ink` | `#111111` | text, slates, borders |
| `--ink-2` | `#2A2824` | body text on paper |
| `--muted` | `#5A5650` | labels on paper (≥4.5:1) |
| `--muted-dark` | `#A8A39A` | labels on ink |
| `--line` | `#D9D4C9` / `#E4DFD4` | rules |
| `--card` | `#FFFFFF` | cards, tables |
| `--slate` | `#1C1B19` | slate cards on ink |
| `--accent` | `#C8371D` | filled buttons (white text) |
| `--accent-text` | `#B3301A` | accent text on paper |
| `--accent-on-ink` | `#F08A6E` | accent text on ink |
| `--warn-bg` | `#FBEDE8` | the "refused" row |

Type: display League Gothic, uppercase, line-height 0.9–1.0; body Instrument Sans 17px/1.55;
labels JetBrains Mono 11–13px, uppercase, letter-spacing 0.04–0.06em. Max content width 1200px,
side padding 32px (20px on phones). Touch targets ≥44px. The clapper stripe is
`repeating-linear-gradient(-45deg, paper 0 14px, ink 14px 28px)`, decorative and `aria-hidden`.

## 6. Status — update at the end of every phase

**Phase 5 (remove the old site): complete 2026-11-27, awaiting Srikanth's commit.**
`rm -rf dist .build && npm run build && npm run check` pass (0 errors, 0 warnings, 90 facts, all
verified). Deleted from the working tree (not staged; `git status` shows 20 deletions):
- `index.html`, `main.js`, `styles.css` (old one-page site);
- `api/ask.js`, `api/medium.js`, `api/README.md`;
- `knowledge-base/`: `faq.md`, `journey.md`, `resume.md`, `status.md`, and `projects/`
  (`arxiv-agent`, `covid-forecasting`, `evidence-review`, `fraud-detection`, `medsguard`,
  `multimodal-emotion`, `talentfabric` `.md`);
- `.env.example`, `og-image.png` (root);
- `sitemap.xml` (root): an old-site leftover, not on the list. Hand-written for the
  one-page site, never copied by the build (which generates `dist/sitemap.xml`);
- `node_modules/` (untracked; `@anthropic-ai/sdk` and its dependencies, 1,291 files).
  `package-lock.json` was already gone (Phase 1).

Kept: `images/` favicons (the build copies them), `SRIKANTH_REDDY_NANDIREDDY.pdf` at its path,
`robots.txt`.
- **Leftover grep** ("ask", "Sri", "knowledge-base", "medium.js", "ANTHROPIC", the old hero "I build
  AI agents that reason, retrieve, and run in production"): nothing left in src/, content/,
  scripts/, assets/ or config. The remaining hits are PLAN.md and CLAUDE.md describing this phase
  or the rules, plus ordinary English "ask" in page copy, the MedsGuard diagram and VIDEO.md.
  `.env.local` (gitignored) holds only a Vercel OIDC token, no Anthropic key.
- **dist/ after a clean build:**
  - 7 pages and `assets/css/site.css`;
  - fonts (instrument-sans 5, jetbrains-mono 4, league-gothic 2 files) and `assets/img/scholium/`
    (3 screenshots);
  - 7 favicons, the résumé PDF, `robots.txt` and the generated `sitemap.xml`; about 2 MB in all.
- **Still Srikanth's (PLAN Phase 7):** delete `ANTHROPIC_API_KEY` in Vercel and revoke the key if
  nothing else uses it. Not verified: the Vercel preview after these deletions.
- `.gitignore` still lists the Phase 0 experiment paths (`files/`, `files 2/`, `files.zip`,
  `portfolio-fixes.patch`); harmless, left as is.

**Phase 4 (four case studies): complete 2026-11-27, awaiting Srikanth's review and commit.**
`npm run build && npm run check` pass (0 errors, 0 warnings, 89 facts used, all verified).
- `/work/evidence-review`, `/work/medsguard`, `/work/deletion-audit` and `/work/dare-rec` follow the
  Scholium template: band → FRONT (lede, diagram, checkpoint line, step list, three decisions) →
  BACK (tables, failures, ceiling aside) → Check my work → next. They have no media section
  (no screenshots in those repos) and no "What I'd do differently" (needs approved bullets).
  Each request path was checked against the repo's code, not its README. The diagram sources
  are listed in each `content/diagrams/<slug>.json` `_source`.
- The renderer gained two things: per-node **ports** in the top-down layout (several lane lines on
  one node side get separate y's, ordered so that stubs never cross), and `"horizontal": false`
  (top-down only at every width; the figure carries `.diagram-figure-v`). Scholium's SVG is
  byte-identical. No new crossings, so no `allowCrossings` entries.
- MedsGuard is top-down only. Its policy screen has three side lines.
- **Review fixes (Srikanth, 2026-11-27), applied:**
  - **Headline:** now "The model reads. *The code sets the bounds.*" with the new hero lede. The
    homepage meta description and PLAN Phase 6 (OG card text) match. PLAN Phase 2's pasted prompt
    keeps the old line as history.
  - **Evidence Review:** slate and card say the model sets claim status and the verifier checks and
    repairs fields (it does coerce and override; "repairs" kept). The card and the case-study lede
    state the gap via `ev.status.gap`.
  - **MedsGuard:** card and page summary say the LLM never writes; skipped and missed doses are
    written after the policy screen; a taken dose waits for a person.
  - **DARE-Rec:** the homepage row says "random per-user holdout". The simulated A/B stays off
    the site.
  - **PLAN Phase 9:** gained README fixes 9–11 (DARE-Rec split and A/B label, Evidence Review
    verifier role, Scholium screenshot description).
  - No "code decides" is left in dist/.
- **Final review fixes (Srikanth, 2026-11-27), applied:**
  - **DARE-Rec, no head-to-head:** the homepage row and the case study now say the published
    EASE^R figure (`dr.ndcg.pub`, Anelli et al. 2022) used a different evaluation protocol, so it
    is not directly comparable. It is out of the scorecard table and appears in a note. The repo
    never ran standard EASE^R on its own split. The same-split comparison it does have is the
    ensemble against TemporalEASE alone (`dr.ndcg.tease`), a tie, and that is what the pages
    report. No new fact. The holdout decision and the failures list were reworded to match.
  - **Hero h1:** `text-wrap: balance`. The accent half already starts its own line.
    - 1440: "The model reads. / The code sets / the bounds."
    - 1280 and 1024: two lines.
    - No lone last word on desktop. Phones may still end on one word.
  - **Phone header (<600px), two rows on every page:**
    - home: brand, then the links on one row; the Résumé button becomes an accent text link
      showing "Résumé", with " PDF" kept in the accessible name (`.nav-cta-ext`);
    - case studies: the breadcrumb stays on one line and the page name truncates with an
      ellipsis (it is the h1 below); All work and Résumé form the second row;
    - checked at 320/375/599 with every target 44px; desktop is unchanged (one row).
- **Navigation fixes (Srikanth, 2026-11-27), applied (no JS):**
  - **Sticky header on every page:** paper background, bottom border, z-index 5 (the skip link
    is 10 and still shows above it at top 12px). One row at every width, height `--header-h`:
    81px on desktop, the same as before; 55px below 600px.
  - **Link row:** the brand sits on the left and the links on the right. If the links do not fit
    (phones, and 600–800px on desktop), their row scrolls sideways with no scrollbar. The page
    itself never scrolls sideways. The row has 5px padding so the focus ring isn't clipped.
  - **Phones (<600px):** the SRN mark alone on the left; the name is visually hidden but stays
    its accessible name. Résumé is a text link.
  - **Case-study header:** the breadcrumb truncates the page name with an ellipsis at every
    width. Phones show SRN, All work and Résumé only; the Work crumb and the page name are
    `display: none` there, so they leave the phone tab order. Desktop focus order is unchanged
    (DOM untouched).
  - **Scroll offset:** carried on `html` only: `scroll-padding-top: calc(var(--header-h) + 16px)`.
    No scroll-margin on targets, because the two add up. The old `:target` scroll-margin is
    removed. This also keeps Tab focus out from under the header.
  - **Homepage ids:** a `<div id="work">` wraps the flagship and selected-work sections, so the
    nav's Work link still lands on the flagship. The flagship section is `#scholium`; the cards
    are `#evidence-review`, `#medsguard`, `#deletion-audit` and `#dare-rec`.
  - **Slug-driven links:** case pages carry `slug:` in front matter. The case-header "Work"
    crumb, its "All work" link and case-next's "All work" go to `/#{{page.slug}}`.
  - **check.mjs:** a `/#…` link with no target is now an error (negative-tested); other missing
    fragments stay warnings.
  - **Browser-tested at 1440/1024/375/320:**
    - the header stays at top 0, the same height, while scrolled;
    - every nav section jump puts its heading below the header;
    - "All work" from all five case studies, header and bottom link, lands on the project's
      card with its heading visible;
    - no page overflow.
- **Small-phone header (Srikanth, 2026-11-27), applied:**
  - **Below 400px:** header side padding 12px, gaps 10px.
    This goes past the 360 Srikanth named because at 360–399 the full labels overflowed
    by up to 16px.
  - **Below 360px:** "Four takes" shows as "Takes". "Four&nbsp;" is a visually hidden span
    (`.nav-xs-hide`), so the accessible name stays "Four takes". It has to be `&nbsp;`: the link
    is inline-flex, which strips a normal trailing space.
  - **Phones fit without scrolling:** homepage row 230/230px at 320, 265/265px at 360 and 375.
    Case-study rows fit at every width. Targets are 44px; no page overflow.
  - **Fallback fade:** the homepage's full-size link row only scrolls at 600–819px (desktop
    layout beside the full name). There it gets a right-edge `mask-image` fade, plus 32px end
    padding so the last link clears the fade once scrolled.
- **Before launch:** the Writing section's "new post, draft" card must be removed or replaced
  with a real post.
- Findings that contradicted existing copy (now fixed on the site; the READMEs are Phase 9):
  - MedsGuard: only a dose logged as **taken** gets the token and the confirm step. Skipped and
    missed doses are written after the policy screen. The homepage card says every write needs both.
  - DARE-Rec: the code uses a **random per-user holdout**, not temporal leave-one-out. The homepage
    row and `dr.ndcg`'s source say leave-one-out. The README's A/B numbers come from a simulation
    with hard-coded click rates. The README's hyperparameters don't match the code.
  - Evidence Review: the verifier enforces invariants; **the model sets claim_status**. The
    homepage card says the verifier sets every verdict field.
- Typed without a fact: the months in "Shipped" (from READMEs and git logs) and file and test names.
- Verified in the browser, all four pages at 320/375/768/1024/1440:
  - no page or box overflow (long commands scroll inside their `<pre>`);
  - no diagram label touches a node, another label or an edge, and none leaves the viewBox;
  - node labels: 14.3–18px at 1440 (h), 15.5px at 1024 and 768, 12.4px at 375, 10.3px at 320
    (the 14px rule is for h only);
  - links ≥44px (except the inline leaderboard link in Evidence Review's lede);
  - headings h1→h2→h3→h4;
  - every text node ≥4.5:1 contrast;
  - Tab focus shows the 3px ink outline.
- Known: the `→` in `dr.mmr.ild` falls outside the latin font subset, so it renders in a fallback
  font.

**Phase 3b (architecture diagrams) — built and revised, 2026-11-27; awaiting Srikanth's commit.**
`npm run build && npm run check` pass (0 errors, 0 warnings).
- `scripts/diagram.mjs` (zero deps, called by build.mjs) renders `content/diagrams/<slug>.json`
  wherever a page has `<!-- @diagram slug -->`, as **two SVGs from one spec**: `.diagram-h`
  (left-to-right) shown at ≥1200px, `.diagram-v` (top-down) below; the hidden one is
  `display:none`. The switch is 1200px, not 900px, by Srikanth's choice (2026-11-27): two rows
  of the Scholium graph need the full 1136px column to keep node labels ≥14px.
- Top-down: explicit col/row grid; straight to the next row; self-loop on the right; other
  same-column edges in side lanes (`side`, `lane`; back edges right, forward skips left; edges
  sharing side + lane + target share one line and label). Left-to-right: the same grid rotated
  (right lanes → top, left lanes → bottom, self-loop on top), wrapped into lines at the rows in
  the spec's `breaks`; a last-to-first edge between lines is a carriage return down the left
  margin, other cross-line edges use tracks in the channel between lines. The build fails if a
  horizontal line would put node labels under 14px in the 1136px column, or if an edge skips a line.
- `"tone": "refusal"` draws an edge in `--accent` with its label in `--accent-text` (4.59:1 line,
  5.5:1 label on paper). Presentation attributes only, no `<style>`, no animation; `role="img"`,
  `<title>`, and a `<desc>` generated from the edges so every branch is named.
- check.mjs fails any diagram SVG (both orientations) with no `role="img"`, `<title>` or `<desc>`,
  or with a node label missing from the page's own text (negative-tested on the h SVG alone).
- **Edge readability checks** (diagram.mjs, both orientations; the build fails on any of them):
  - spacing: vertical segments of two different edges must be ≥24px apart over any overlapping span;
  - crossings: a vertical and a horizontal of two different edges may cross only where one of them
    has its arrowhead within 12px of the crossing;
  - edges drawn as one shared line (same target, label and tone) count as one line;
  - a crossing the layout cannot avoid is accepted only by name in the spec's `allowCrossings`:
    `[{ "edges": ["from -> to", "from -> to"], "why": "..." }]`. Both edge names must exist and
    `why` is required; an entry whose edges no longer cross fails the build (no stale exceptions).
  - **Rule for every future diagram: each crossing is justified by name in `allowCrossings`, with
    the reason it cannot be routed away. Never add an entry to make the build pass without one.**
  - Routing that follows from these: in left-to-right, a carriage-return edge leaves its node from
    the bottom-left third and channel edges enter at the top-right third; top-lane edges into a
    node with a self-loop enter 24px right of centre.
  - Scholium has one accepted crossing (left-to-right only): the Plan → Retrieve wrap edge crosses
    the shared refused route (Input checks / Scope classifier → Finalize), listed as two
    `allowCrossings` entries because both refusal edges share that line. Accepted by Srikanth
    2026-11-27; the two drops are 60 units (53.6px at 1440) apart. Negative-tested: no
    allowance, a stale entry, and verticals 0px / 6px apart all fail the build.
- **Case-study template, request path:** diagram figure (caption + HTML key incl. "Refusal route:
  fails closed") → the checkpoint line → h4 "What each step does" → `ol.steps` rows (kind
  label, step name, one-line note). No cards, no arrows; the old `.flow` CSS is removed.
- Scholium: `content/diagrams/scholium.json` draws every edge of `graph.mmd`, keeps the
  Input checks (CODE) / Scope classifier (MODEL) split, adds the keyword fast path (Input checks
  → Plan; from validate_input.py), marks both refusals as `tone: refusal`, wraps after Plan
  (`breaks: [4]`). Node subtitles shortened to fit 13px. Terminals are Question and Response.
- Verified in the browser: 1440 (h, 1136px wide, node labels 14.3px), 1024 and 768 (v, 420px,
  15.5px), 375 (v, 335px, 12.4px; the 14px rule is for h only). At every width: no page overflow,
  and no edge label overlaps a node, another label or an edge, or leaves the viewBox.

**Phase 3 — committed (5a642fd).** `npm run build && npm run check`
pass: 0 errors, 0 warnings, 73 facts used (all verified). `/work/scholium` follows Case.dc.html
and is the case-study template:
- Partials: `case-header` (breadcrumb + All work + Résumé, replaces the main nav),
  `case-band` (ink title band), `case-next`, `arrow-back`. Front matter drives them: `name`,
  `kicker`, `summary`, `role`, `shipped`, `stack`, `demo`, `next_url`, `next_name` (values may
  contain `{{fact:id}}`).
- Page body, in order: screenshots (a comment marks the Phase 8 video `<figure>` slot) →
  FRONT (audit sentence, request path — since Phase 3b: diagram → checkpoint line → step list —
  three decisions with "Replaced") → BACK (boxed table, notes, failures,
  `.ceiling` aside) → Check my work → What I'd do differently → `case-next`.
- check.mjs now enforces the retracted rule: the value of `sch.v21.retracted` may appear at most
  once per page in prose, and never in `<head>` or a `<table>` (negative-tested).
- Verified in the browser at 320/375/768/1024/1440px: no page or box overflow, contrast ≥4.5:1,
  links ≥44px (except "EVALS.md", inline in a sentence), headings h1→h2→h3→h4.

Phase 3 notes:
- The request path splits the mockup's "Input guardrail (CODE)": `validate_input` runs code
  checks and then a **model** scope classifier (fails closed). Critique (MODEL) and Finalize
  (CODE) are added from the README's graph. Eight steps.
- Recall@5 is not bolded: PHASE4/POSTMORTEM name no winner there. MRR bolds v2.1.
- "Every figure regenerates" was narrowed: the billed $ figure comes from the provider's record,
  entered by hand (said on the page).
- Trace screenshot caption: recorded 2026-09-22 in the self-hosted Langfuse during the Phase 4
  run, committed 2026-09-23 (from the trace header and git log). Its README description (an
  injection example) does not match this image, so the caption says neither.
- Typed by instruction: sha de699d68, "Phase 4", "three runs", the capture dates.
- "What I'd do differently" bullets approved by Srikanth 2026-11-26 (POSTMORTEM §8 items 1, 4, 5).

**Phase 2 — committed (f002df0).** Homepage `src/pages/index.html`
has all seven sections, using 53 facts. Stubs added for `/work/evidence-review`, `/medsguard`,
`/deletion-audit` and `/dare-rec`. `npm run build` passes. `npm run check` **fails, by design, on
one todo fact only: `me.workauth`** (hero eyebrow, which ends in a bare "·" until it is filled);
it warns on the unverified `me.gla` and `me.gla.labs`.
Checked in the browser at 320/375/768/1024/1440px: no horizontal overflow (page or any card),
every text node ≥4.5:1 contrast, every link ≥44px tall, headings h1 → h2 → h3, keyboard focus
visible. Arrows in links are `<!-- @include arrow -->` (inline SVG, aria-hidden); check fails on a
text `→`/`←` inside `<a>` or `<button>`.

Phase 2 decisions (review round 1, 2026-11-26, applied Srikanth's answers):
- Srikanth added `orch.hours`, `tf.agents`, `bow.horizon`, `sch.retrieval.spread` and
  `post.{judge,optim}.{date,read}`; they are used in the Four Takes subtitle, the TalentFabric and
  Buy or Wait archive lines, the scorecard note and the Medium cards.
- MedsGuard card's measured line is the write path (HMAC session, single-use token, `mg.ttl`,
  human confirmation). `mg.redteam.*` stay in facts.json, unused on the homepage.
- MELD and COVID archive lines stay without numbers (no n). Internship years not shown.
- The AWS Academy virtual internship is left out (§3 bans AWS Academy as an intro-level
  certificate).
- Typed by Srikanth's instruction: "run 1 of 3", "across 3 runs", and the screenshot caption date.
- DARE-Rec repo link uses the current name `Netflix-Personalized-Recommender` (rename pending);
  Scholium uses `langgraph-research-agent`.
- On phones the homepage keeps the full four-step story and table rather than Mobile.dc.html's
  condensed version; all four slate descriptions show on phones (13px) so the NG mark is
  explained.

**Phase 1 — complete, 2026-11-26.** Scaffold, build/check/serve, fonts, tokens, partials.
Not verified: a Vercel deploy of this config.

How the pipeline works (details in the header comments of `scripts/*.mjs`):
- Pages start with front matter (`title:`, `description:` required; `sitemap: no` optional).
  Pages and partials can use `{{page.title|description|canonical|url}}`, `{{site.origin|year}}`
  and `{{fact:id}}`. An unknown id of any kind fails the build. Values are HTML-escaped.
- The build writes `.build/manifest.json` (page → facts used, gitignored); check reads it for the
  todo/unverified fact rules. `dist/` and `.build/` are gitignored.
- check also fails on `tel:` links and `hf.space`; it checks own-origin absolute URLs and CSS
  `url()`s; a missing `#fragment` target is only a warning.
- `npm run serve` (port 4173) applies vercel.json's headers, so CSP problems show up locally.
- Fonts come from Fontsource's mirror of Google Fonts (`@fontsource/*@5`, latin subset); the
  latin subset has no `→`, so arrows in links use the SVG partial `src/partials/arrow.html`.

Left for later phases: the shared footer has no work-authorization line and no `/llms.txt`
mention (it doesn't exist until Phase 6).
`package-lock.json` was deleted in Phase 1 (zero dependencies). Cache: fonts 1 year immutable;
`/assets/img` 1 day, must-revalidate.

| Phase | State |
|---|---|
| 0 Pre-flight (Srikanth) | done (branch, screenshots, commit b5d33c0); `me.workauth`, `mg.redteam.*` still todo; Vercel preview setting not verified |
| 1 Scaffold, build, tokens, fonts | complete 2026-11-26 (commit 0051f00) |
| 2 Homepage | built 2026-11-26, review fixes applied; work authorization removed from the hero by Srikanth's choice; me.gla/me.gla.labs confirmed; committed f002df0 |
| 3 Case-study template + Scholium | committed 5a642fd |
| 3b Architecture diagrams | revised 2026-11-27 (two orientations, refusal tone, step list), check passes, awaiting commit |
| 4 Other four case studies | complete 2026-11-27, check passes, verified in browser, awaiting commit |
| 5 Remove the old site | complete 2026-11-27, awaiting commit |
| 6 SEO, meta, OG image, llms.txt | not started |
| 7 QA + launch checklist | not started |
| 8 Video (after the recording) | not started |

**Decided 2026-11-26:** work authorization is NOT shown anywhere on the site (`me.workauth` must stay unused). Location is shown as **"United States" only**: never a city or state anywhere (pages, meta, JSON-LD, llms.txt, OG image). All four Orchestrate entries were solo. **Open inputs from Srikanth:** MedsGuard red-team counts (only once a real suite exists); updated résumé
PDF (the current one quotes retracted numbers); the screen recording; repo renames (yes/no).

## 7. File map (target)

```
content/facts.json        every number, with source
src/partials/             head.html, nav.html, footer.html
src/pages/                index.html, work/<slug>.html, 404.html
assets/css/site.css       the one stylesheet
assets/fonts/<family>/    woff2 + OFL.txt per family
assets/img/               og-image.png, screenshots
scripts/build.mjs         build -> dist/
scripts/check.mjs         integrity + link checks (fails the build)
scripts/serve.mjs         zero-dep local server for dist/
docs/redesign/            PLAN.md, design/*.dc.html (not deployed)
SRIKANTH_REDDY_NANDIREDDY.pdf   keep this exact path; external links point to it
```
