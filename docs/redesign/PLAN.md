# Redesign plan: "Four Takes, flat"

Eight phases, about five working days. Claude Code does phases 1–8, one per session. You do
Phase 0, review every phase on the Vercel preview, and make every commit yourself.

**How each phase runs**

1. `git status` is clean (everything from the last phase committed).
2. Open a terminal in the repo and start Claude Code. It reads `CLAUDE.md` automatically.
3. Paste the phase's prompt.
4. When it stops: run `npm run build && npm run check && npm run serve`, then look at
   http://localhost:4173 on desktop and on your phone (same Wi-Fi, use your Mac's IP).
5. If it's right, commit with the message Claude Code gives you and push. Vercel builds a preview
   for the branch. Check the preview URL too.
6. If it's wrong, say what's wrong in the same session. Don't start the next phase until this one
   is right.

| Phase | Who | Time | Output |
|---|---|---|---|
| 0 Pre-flight | you | 30 min | clean branch, assets copied |
| 1 Scaffold | Claude Code | 2 h | build, check, fonts, tokens, empty pages |
| 2 Homepage | Claude Code | 3 h | `/` matching the mockup |
| 3 Scholium case study | Claude Code | 3 h | `/work/scholium` + the case-study template |
| 4 Four more case studies | Claude Code | 3 h | evidence-review, medsguard, deletion-audit, dare-rec |
| 5 Remove the old site | Claude Code + you | 1 h | chatbot, knowledge base and old files gone |
| 6 SEO and meta | Claude Code | 1 h | titles, OG image, JSON-LD, sitemap, llms.txt |
| 7 QA and launch | Claude Code + you | 2 h | all checks green, merged, live |
| 8 Video | Claude Code | 1 h | after the recording exists |
| 9 Off-site fixes | you (+ Claude Code per repo) | 2 h | READMEs, repo names, pins, résumé |

---

## Phase 0 — Pre-flight (you)

Run these from the repo root. Read each line before running it.

```bash
# 1. Park the work in progress on the current branch (only these paths, so the new plan files stay put)
git stash push -u -m "pre-redesign WIP" -- index.html main.js knowledge-base

# 2. Move the old experiments out of the repo (nothing here is tracked by git)
mkdir -p ~/Documents/Projects/portfolio-archive
mv portfolio-update portfolio-update.zip redesign-2026 redesign-3d files "files 2" files.zip \
   ~/Documents/Projects/portfolio-archive/ 2>/dev/null

# 3. New branch from main (the untracked plan files come with you)
git checkout main && git pull && git checkout -b redesign-flat

# 4. Copy the Scholium screenshots into the site
mkdir -p assets/img/scholium
cp ~/Documents/Projects/langgraph-research-agent/docs/img/{landing.png,langfuse-trace.png,langfuse-dashboard.png} assets/img/scholium/
```

Then:

- **Vercel:** open the project, Settings → Git, and confirm preview deployments run for
  non-production branches.
- **Fill in what you can in `content/facts.json`:** `me.workauth` and the two `mg.redteam.*`
  facts. Anything left as `todo` will block the launch in Phase 7, not before.
- Commit: `git add -A && git commit -m "redesign: plan, facts, design references"`.

---

## Phase 1 — Scaffold, build, tokens, fonts

**Paste into Claude Code:**

> Phase 1 of docs/redesign/PLAN.md. Read CLAUDE.md, content/facts.json and the three mockups in
> docs/redesign/design/ first.
>
> Build the scaffold. Do not touch the old index.html, main.js, styles.css, api/ or
> knowledge-base/ yet; Phase 5 removes them.
>
> 1. `package.json`: remove the @anthropic-ai/sdk dependency; add `"type": "module"` and scripts
>    `build` (node scripts/build.mjs), `check` (node scripts/check.mjs), `serve`
>    (node scripts/serve.mjs, port 4173). Zero dependencies.
> 2. `scripts/build.mjs`: copy `assets/`, the résumé PDF, robots.txt and the favicons from
>    images/ into `dist/`. Render every file in `src/pages/**` to `dist/` with clean URLs
>    (`work/scholium.html` → `dist/work/scholium.html`). Support `<!-- @include name -->` for
>    `src/partials/name.html` and `{{fact:id}}` from content/facts.json. Fail with a clear message
>    on an unknown fact id. Generate `dist/sitemap.xml` from the pages.
> 3. `scripts/check.mjs`, run on `dist/`. Fail on:
>    - any unresolved `{{`, or `[WORK AUTHORIZATION]`, `[N]`, `TODO`, `lorem`;
>    - any banned word from CLAUDE.md §3;
>    - any fact used by a page whose status is `todo`; print a warning for `unverified` ones;
>    - any internal link or asset that does not exist in dist/;
>    - any `<img>` without alt, any page without exactly one `<h1>`, or any page missing a
>      `<title>`, meta description or canonical link;
>    - any page heavier than 200 KB excluding images and fonts.
>
>    Print a summary.
> 4. `scripts/serve.mjs`: a zero-dependency static server for dist/ that resolves clean URLs.
> 5. Fonts: download League Gothic (400), Instrument Sans (400, 500, 600, 700) and JetBrains Mono
>    (400, 500, 700), as latin-subset woff2, into `assets/fonts/`, each with its OFL licence file.
>    Write the `@font-face` rules with `font-display: swap`. Preload only League Gothic and
>    Instrument Sans 400.
> 6. `assets/css/site.css`: the tokens from CLAUDE.md §5 as CSS custom properties, a reset, base
>    typography, `.wrap` (max-width 1200px, padding-inline 32px, 20px under 600px), buttons
>    (primary filled accent, secondary outline; min-height 48px), the clapper stripe, the table
>    style, and focus-visible styles that are clearly visible on both paper and ink.
>    `prefers-reduced-motion` turns off every transition.
> 7. Partials `head.html`, `nav.html` and `footer.html`, matching the mockups. The nav works with
>    no JS; on phones it wraps.
> 8. Stub pages that render through the pipeline: `src/pages/index.html`, `src/pages/404.html`,
>    and `src/pages/work/scholium.html`, each with an h1 only.
> 9. `vercel.json`: remove the functions block. Set `buildCommand` to `npm run build`,
>    `outputDirectory` to `dist`, `cleanUrls: true` and `trailingSlash: false`. Add long-cache
>    headers for /assets/fonts and /assets/img, and security headers: a CSP with
>    `default-src 'self'`, no inline scripts, and `img-src 'self' data:`; `Referrer-Policy`; and
>    `X-Content-Type-Options`.
> 10. `.vercelignore`: keep `docs/` and `CLAUDE.md` in it.
>
> Run build and check, and show me the output. Then update CLAUDE.md §6 and stop.

**Done when:** `npm run build && npm run check` passes, `npm run serve` shows three stub pages with
the right fonts, and the network tab shows no request to fonts.googleapis.com.

---

## Phase 2 — Homepage

**Paste:**

> Phase 2. Build `src/pages/index.html` to match docs/redesign/design/Main.dc.html (desktop) and
> Mobile.dc.html (phone). Treat the mockups as the spec for layout, type and colours; write clean
> semantic HTML and move inline styles into site.css classes. Every number comes from
> `{{fact:...}}`.
>
> Sections, in order:
> - Hero: eyebrow with location and `{{fact:me.workauth}}`; h1 "The model reads. The code
>   decides."; the one-paragraph thesis; buttons (Read the Scholium audit, Résumé PDF, GitHub,
>   Email).
> - Four Takes: four slates from the `orch.*` facts. September carries the NG mark and the line
>   about the judges.
> - 01 Flagship: Scholium, the four-step story, the scorecard table (run 1 values, with "run 1
>   of 3" and n=46 stated), the screenshot (`assets/img/scholium/landing.png`, captioned
>   "Captured 2026-10-11 from the then-live Space; demo offline since Nov 2026"), and links to
>   /work/scholium and the repo.
> - 02 Selected work: three cards (Evidence Review, MedsGuard, Deletion Audit), each with a
>   "model's job / code's job" pair and one measured line with n. Then the DARE-Rec row for ML
>   roles.
>   - Evidence Review line: shipped at `{{fact:ev.status.ours}}` claim-status accuracy against the
>     baseline's `{{fact:ev.status.base}}`, because the baseline over-flags
>     (`{{fact:ev.flags.base}}`), on `{{fact:ev.n}}` labelled claims. Under prompt injection,
>     `{{fact:ev.inj.held}}` verdicts held and `{{fact:ev.inj.leaked}}` leaked.
>   - Deletion Audit line: rank and final score only. Do not headline the 32 of 32.
> - 03 Archive: one line each for TalentFabric, Message Router, Buy or Wait, Fraud MLOps,
>   arXiv-rag, Emotion recognition, COVID forecasting and Fake news. Link each to its repo.
> - 04 Writing: a dashed "new post, draft" card linking nowhere yet (a `<p>`, not a link), plus
>   the Aug 15 and Apr 7 Medium posts. Do not include the Apr 6 RAG post: it quotes retracted
>   numbers.
> - 05 About: two sentences, plus a definition list (education, teaching, internships, stack).
> - Footer CTA: "Hiring for applied AI?", email, résumé, LinkedIn, GitHub.
>
> Requirements:
> - The heading order is h1 → h2 per section → h3 per card.
> - Nothing overflows horizontally at 320px.
> - Contrast is at least 4.5:1 for all text.
> - Every link and button has a visible focus state.
> - The selected-work links point at /work/<slug> even though those pages are stubs; create the
>   stubs so check passes.
>
> Run build and check. Then update CLAUDE.md §6 and stop.

**You check:** side by side with the canvas at 1440px and on your phone. Read every line out
loud; anything you could not defend in an interview gets cut now.

---

## Phase 3 — Case-study template + Scholium

**Paste:**

> Phase 3. Build `src/pages/work/scholium.html` to match docs/redesign/design/Case.dc.html, and
> make its structure the template for every case study (`src/partials/case-*.html` where it
> helps).
>
> Template, in order:
> 1. Breadcrumb.
> 2. Ink title band: name, one-line summary, and a meta row (role, shipped, stack, demo status).
> 3. Media: for now the landing screenshot plus the Langfuse trace screenshot, captioned with
>    capture date and source. A `<figure>` slot is reserved for the video in Phase 8.
> 4. FRONT: what was built. The request path as an ordered list styled as the flow (not an SVG),
>    labelled MODEL or CODE for each step. Then three decisions, each with what it replaced.
> 5. BACK: the scorecard and what went wrong.
>    - The full v3-vs-v2.1 table with all three runs. The caption names the eval set (69 items,
>      sha de699d68) and says the runs are the unpinned Phase 4 runs.
>    - A note under the table: the shipping configuration (pinned guardrail) refused
>      `{{fact:sch.pinned.refused}}` in its own three runs.
>    - "Read it as a trade" in one sentence.
>    - The four failure items.
>    - The attribute-refusal ceiling (11 of 11) appears only here, labelled as a ceiling metric
>      that shows the item type is too easy.
> 6. Check my work: the make commands, and links to AUDIT.md, PHASE4.md and POSTMORTEM.md on
>    GitHub.
> 7. Next case study link.
>
> The retracted 0.990 appears exactly once, in the story ("v2.1 reported MRR@5 =
> {{fact:sch.v21.retracted}} on {{fact:sch.v21.qa}} QA pairs; the benchmark could not be
> regenerated, so I retracted it"). Never in a stat, table or meta description.
>
> Also add a `<section>` at the end titled "What I'd do differently", with three bullets drawn
> from docs/POSTMORTEM.md in the Scholium repo
> (~/Documents/Projects/langgraph-research-agent/docs/POSTMORTEM.md). Quote nothing longer than
> a sentence; paraphrase. Show me the bullets before writing them into the page.
>
> Run build and check. Then update CLAUDE.md §6 and stop.

---

## Phase 4 — The other four case studies

**Paste:**

> Phase 4. Using the Phase 3 template, build `/work/evidence-review`, `/work/medsguard`,
> `/work/deletion-audit` and `/work/dare-rec`. Source material: each repo's README. The local
> clones, if present, are under ~/Documents/Projects/; otherwise ask me for them. Every number
> goes through facts.json. If a number you want is not there, list it and ask me instead of
> adding it.
>
> Per page, FRONT = request path labelled MODEL/CODE plus three decisions; BACK = scorecard with
> n, what went wrong, and how to reproduce.
>
> - **evidence-review:**
>   - Lead with the 70%-vs-75% trade-off and why.
>   - Injection results as three numbers: held 7 of 8, detected 8 of 8, leaked 0 of 8. Never the
>     words "injection-safe", "structurally impossible" or "by design".
>   - The 95% valid-image figure is body text only, with n=20.
>   - The rank links to the leaderboard.
> - **medsguard:**
>   - The write path is the story: parse → slots → clarify/policy gate → HMAC + single-use JWT
>     (300 s) → human confirm → SQLite.
>   - The red-team table uses `mg.redteam.*`. If those facts are still `todo`, build the table
>     with the facts in place and tell me; check will block launch until I fill them.
>   - Include the README's own limitation (the 300 s TTL may be too tight).
> - **deletion-audit:**
>   - Bounded Claude agent for intent and extraction; a deterministic rules engine decides.
>   - The scorecard breakdown (chat, judge, CSV, code).
>   - Field accuracy 172 of 193.
>   - 32 of 32 appears only with the footnote "public samples; the 518-case test set is scored by
>     HackerRank".
> - **dare-rec:**
>   - State the result against the published EASE^R baseline (0.3076 vs 0.336), plainly: it does
>     not beat it.
>   - The MMR relevance/diversity trade.
>   - Do not mention Netflix.
>
> Run build and check. Then update CLAUDE.md §6 and stop.

---

## Phase 5 — Remove the old site

**Paste:**

> Phase 5. Delete the old site:
> - `index.html`, `main.js` and `styles.css` at the repo root;
> - `api/` (ask.js, medium.js, README.md);
> - `knowledge-base/`;
> - `.env.example`, `package-lock.json` and `node_modules/`;
> - `og-image.png` at the root (Phase 6 makes a new one in assets/).
>
> Keep `images/` favicons (now copied by the build), the résumé PDF, robots.txt and
> SRIKANTH_REDDY_NANDIREDDY.pdf at its exact path. Then:
> - grep the whole repo for "ask", "Sri", "knowledge-base", "medium.js", "ANTHROPIC" and the old
>   hero copy, and remove any leftovers;
> - confirm `dist/` contains only what the new site needs;
> - list every file deleted.
>
> Run build and check. Then update CLAUDE.md §6 and stop.

**You do, after merging (Phase 7):** in Vercel, delete the `ANTHROPIC_API_KEY` environment
variable. In the Anthropic Console, revoke that key if nothing else uses it.

---

## Phase 6 — SEO, meta, OG image, llms.txt

**Paste:**

> Phase 6.
> - Per page: a unique `<title>` (60 characters or fewer), a meta description (155 or fewer, no
>   retracted numbers, no banned words), a canonical link, and Open Graph and Twitter tags.
> - JSON-LD `Person` on the homepage only: name, url, sameAs (GitHub, LinkedIn, Medium, Kaggle),
>   jobTitle "Applied AI Engineer", alumniOf. No email, no phone.
> - JSON-LD `CreativeWork` on each case study.
> - `assets/img/og-image.png`, 1200×630, made with a small script that renders an HTML card with
>   the site fonts (headless Chrome if available; otherwise ask me). The card has the name, "The
>   model reads. The code sets the bounds.", and the Four Takes ranks. Commit the script, not just the
>   PNG.
> - `llms.txt`: one paragraph on who I am and what I'm looking for, then a link list to each
>   case study with a one-line summary each. The same facts as the pages, no extras.
> - `robots.txt`: allow all; point to the sitemap.
> - A 404 page in the site style, linking home.
>
> Run build and check. Then update CLAUDE.md §6 and stop.

---

## Phase 7 — QA and launch

**Paste:**

> Phase 7.
> 1. Run `npm run check`; everything must pass.
> 2. Run Lighthouse via npx (no new dependency) on the homepage and /work/scholium against the
>    local server, mobile preset. Targets: Performance, Accessibility, Best Practices and SEO all
>    ≥95. Fix what's below.
> 3. Run axe via npx on every page. Fix every serious or critical issue. (Since D2:
>    `npm run a11y`, every page at 1440 and 375px.)
> 4. Check every page at 320, 375, 768, 1024, 1280 and 1440 px for horizontal overflow and
>    clipped text.
> 5. With JavaScript disabled, every page reads and every link works.
> 6. External links: request each once and list any non-200. Do not "fix" a link by pointing it
>    elsewhere; list it for me.
> 7. Print every fact used on the site with its status. Any `unverified` one goes on a list for
>    me to confirm.
>
> Report results with numbers. Then update CLAUDE.md §6 and stop.

**You do:**

1. Confirm every `unverified` fact or remove it from the page.
2. **Replace the résumé PDF first.** The current one quotes the retracted v2.1 numbers. Same
   filename.
3. Open the Vercel preview on your phone and read every page end to end.
4. Merge: `git checkout main && git merge --no-ff redesign-flat && git push`.
5. Check the production URL: home, each case study, /resume PDF, a 404, view-source shows no
   Google Fonts.
6. Delete the Anthropic key in Vercel (Phase 5 note).

---

## Phase 8 — Video (after you record)

**Paste:**

> Phase 8. The raw recording is at <path>. Using ffmpeg (ask before installing anything):
> - cut to the shot list in docs/redesign/VIDEO.md;
> - burn in nothing; make a `.vtt` caption file from the shot-list captions instead;
> - export H.264 1080p, CRF ~26, faststart, target under 20 MB, to
>   `assets/video/scholium-run.mp4`;
> - export a poster frame (`scholium-run.jpg`) from the first answer.
>
> In /work/scholium, put the video in the reserved figure: `controls`, `preload="none"`, poster,
> captions track, and no autoplay. Keep the screenshots below it, plus a text transcript of the
> three questions and outcomes. The CSP needs `media-src 'self'`.
>
> Run build and check. Then update CLAUDE.md §6 and stop.

---

## Phase 9 — Off-site fixes (do before you start applying with the new site)

The site links to these, so a recruiter who clicks through will see them.

1. **READMEs that say "production-grade":** at least HackerRank-Orchestrate-June-2026,
   Netflix-Personalized-Recommender, Real-Time-CCFDS-With-MLOPs, Multimodal-Emotion-Recognition
   and COVID. For each repo, in Claude Code: *"Remove 'production-grade' and similar claims from
   README.md; describe what was built and measured instead. Change nothing else."*
2. **Evidence Review README:** replace "injection-safe by design" and "structurally impossible"
   with the three measured numbers (held 7 of 8, detected 8 of 8, leaked 0 of 8).
3. **arXiv-Agent README:** add a banner at the top: superseded by Scholium; the v2.1 numbers
   below could not be reproduced; link to Scholium's AUDIT.md.
4. **Scholium README:** change "Live: https://godvillain-scholium.hf.space" to "Demo offline
   since Nov 2026 (HF PRO ended). Run it locally: see Setup."
5. **Renames (optional):** `Netflix-Personalized-Recommender` → `dare-rec`,
   `langgraph-research-agent` → `scholium`. GitHub redirects old URLs. If you rename, update the
   links in the site.
6. **Pins:** Scholium, Evidence Review, deletion-audit-agent, medsguard-agent, DARE-Rec,
   TalentFabric-AI.
7. **Make private:** the 12 coursework, old and duplicate repos listed in the project's
   repo-triage doc.
8. **Profile README (GodVilan/GodVilan):** same headline and Four Takes as the site, no
   retracted numbers, link to the site.
9. **DARE-Rec README:** the split is a random per-user holdout (`split_data_holdout` in
   src/data_processing.py), not temporal leave-one-out; say so. Label the A/B section as a
   simulation whose click rates are hard-coded in run_experiment.py (it tests the bandit, not the
   recommender). Also fix the hyperparameter table to match the code's defaults.
10. **Evidence Review README:** the model (the reconciliation call) sets claim status; the
    verifier checks every field against the schema and the rules between fields and repairs what
    breaks them. It does not decide the verdict.
11. **Scholium README:** the Langfuse trace screenshot is not the injection example the README
    describes; change the description to match the image (a Phase 4 evaluation query, recorded
    2026-09-22) or replace the image.
