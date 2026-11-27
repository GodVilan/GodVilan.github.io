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

**Phase 3 — built, 2026-11-26; awaiting Srikanth's review.** `npm run build && npm run check`
pass: 0 errors, 0 warnings, 73 facts used (all verified). `/work/scholium` follows Case.dc.html
and is the case-study template:
- Partials: `case-header` (breadcrumb + All work + Résumé, replaces the main nav),
  `case-band` (ink title band), `case-next`, `arrow-back`. Front matter drives them: `name`,
  `kicker`, `summary`, `role`, `shipped`, `stack`, `demo`, `next_url`, `next_name` (values may
  contain `{{fact:id}}`).
- Page body, in order: screenshots (a comment marks the Phase 8 video `<figure>` slot) →
  FRONT (audit sentence, request path as `ol.flow` with `flow-code`/`flow-model`/`flow-in` steps
  and CSS chevrons, three decisions with "Replaced") → BACK (boxed table, notes, failures,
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
| 3 Case-study template + Scholium | built 2026-11-26, check passes, awaiting review |
| 4 Other four case studies | not started |
| 5 Remove the old site | not started |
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
