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

**Phase 1 — complete, 2026-11-26; awaiting Srikanth's review.** `npm run build && npm run check`
pass (0 errors, 4 warnings: `/#work`, `/#takes`, `/#writing`, `/#about` have no target ids until
Phase 2). Three stub pages render through the pipeline; fonts load only from `/assets/fonts`
(checked in the browser: no external requests, CSP header applied, no overflow at 320px, focus
ring visible on paper and ink). Not verified: a Vercel deploy of this config.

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
  latin subset has no `→`, which falls back to a system font.

Left for later phases: the footer has no work-authorization line (`me.workauth` is todo, and
check would fail) and no `/llms.txt` mention (it doesn't exist until Phase 6).
`package-lock.json` was deleted in Phase 1 (zero dependencies). Cache: fonts 1 year immutable;
`/assets/img` 1 day, must-revalidate.

| Phase | State |
|---|---|
| 0 Pre-flight (Srikanth) | done (branch, screenshots, commit b5d33c0); `me.workauth`, `mg.redteam.*` still todo; Vercel preview setting not verified |
| 1 Scaffold, build, tokens, fonts | complete 2026-11-26, awaiting review |
| 2 Homepage | not started |
| 3 Case-study template + Scholium | not started |
| 4 Other four case studies | not started |
| 5 Remove the old site | not started |
| 6 SEO, meta, OG image, llms.txt | not started |
| 7 QA + launch checklist | not started |
| 8 Video (after the recording) | not started |

**Open inputs from Srikanth:** work-authorization line; MedsGuard red-team counts; updated résumé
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
