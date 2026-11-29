# Dynamic layer: interactive and animated diagrams (Phases D1–D4)

Decided by Srikanth on 2026-11-27: all four dynamic features. These rules keep them from repeating
the old site's failures (an invisible hero under reduced motion, an intro screen that delayed the
first paint, motion with no purpose).

## Rules for every D phase (add to CLAUDE.md §4 in D1)

1. **Progressive enhancement.** With JavaScript off, every page reads fully. Diagrams stay static,
   and each recorded run also appears as a text list. JS only adds behaviour; it never reveals
   content that CSS hid.
2. **Content is never hidden by default.** No `opacity: 0` or offscreen start state in CSS. An
   entrance state is set by JS, and only when motion is allowed, just before it animates.
3. **Reduced motion.** With `prefers-reduced-motion: reduce`: no entrance motion, no looping
   motion. A trace highlights its path instantly, with no drawing.
4. **Every trace is evidence.** A highlighted path comes from a recorded run or a test fixture,
   named by file and item id in `content/traces/<slug>.json`. The build fails if a trace uses a
   node or edge that isn't in that project's diagram, or has no source.
5. **One small script.** `assets/js/site.js`: zero dependencies, deferred, under 10 KB gzipped,
   loaded from 'self' (the CSP stays `script-src 'self'`). Animations live in site.css, inside
   `@media (prefers-reduced-motion: no-preference)`.
6. **Budgets.** Lighthouse mobile performance at least 95 on `/` and every case study, CLS 0,
   axe 0 violations at 1440 and 375px (`npm run a11y`), and every control reachable and usable by
   keyboard.
7. **Looping motion must be pausable** (WCAG 2.2.2). It has a visible Pause/Play button, runs only
   while on screen and while the tab is visible, and is off under reduced motion.

---

## D1 — Data: traces and step details (build-time only, no JS yet)

> Phase D1 of docs/redesign/DYNAMIC.md. Read CLAUDE.md and DYNAMIC.md first. Add the "Rules for
> every D phase" to CLAUDE.md §4.
> 1. **Step details:** add `file` and `fn` (function or section) to every node in
>    `content/diagrams/*.json`, taken from the code you read in Phase 4 (the `_source` notes).
>    The build fails on a node without them, except In/Out terminals.
> 2. **Traces:** create `content/traces/<slug>.json`. Each trace has:
>    - `id`, `label`, `source: {file, item}`, `outcome`;
>    - `steps: [{node, note}]`, where each note says what happened at that step in that run.
>
>    The build fails if a trace uses an unknown node, if consecutive steps have no edge between
>    them in the diagram, or if a trace has no `source`. Find each run in the repos before
>    writing it, and list the file and item for each before drawing:
>    - **Scholium:** sp-001 (answered), ua-001 (correct refusal by the generator) and sp-026
>      (blocked by the scope classifier), from the pinned run artifact
>      (`evals/runs/v3_de699d68_pinned.json`, or the run file that records the node path). If
>      the artifact doesn't record the node path, say so and stop; don't infer it.
>    - **Evidence Review:** one claim the verifier repaired, and one injection-twin claim whose
>      verdict held, from the eval outputs.
>    - **MedsGuard:** a "taken" dose (token + confirm), a "skipped" dose (written after the
>      policy screen) and one refused by the policy screen, from the golden dataset or tests.
>    - **Deletion Audit:** one deletion request audited end to end, and one message that is not
>      a deletion request, from the public sample cases.
>    - **DARE-Rec:** no request-path traces (it's an offline pipeline). Skip it, and say so on
>      the page.
> 3. **No-JS fallback:** under each diagram, a "Recorded runs" list: for each trace, its label,
>    source (file · item), outcome, and the steps as an ordered list.
> 4. **Data for JS later:** the build embeds each page's traces and node details in a
>    `<script type="application/json" id="diagram-data">` block (data only; CSP-safe).
> 5. check.mjs: validate everything above. Prove each new failure fires by breaking a copy.
> 6. Rebuild and check. Show me the trace list for every project (file, item, steps), then stop.

## D2 — Interactive diagrams: trace a run, step details

> Phase D2 of DYNAMIC.md. Create `assets/js/site.js` (deferred, zero dependencies, under 10 KB
> gzipped).
> 1. **Trace buttons:** above each diagram, a group of real `<button>`s, one per trace plus
>    "Clear". The buttons are created by JS, so they don't exist without JS.
>    - Selecting a trace dims every other node and edge and highlights its whole path at once
>      (no drawing in D2; the edge-by-edge draw is D3).
>    - A live region (`aria-live="polite"`) states the run: source item, label, steps, outcome.
>    - `aria-pressed` reflects the selected trace.
> 2. **Step details:** hovering a node, focusing it (nodes become focusable with tabindex 0 and an
>    accessible name), or tapping it shows a small popover: what the step does, and `file ·
>    function` (as text; pinned GitHub links are in the Backlog). Escape and an outside tap
>    close it. It never covers the node itself, and it stays inside the viewport at 320px.
> 3. Both SVG orientations work, and switching width keeps the selected trace.
> 4. Test with keyboard only, on touch emulation at 375px, with reduced motion, and with JS off.
>    Lighthouse and axe stay within the budgets. Rebuild and check, then stop.

## D3 — One-time entrance motion

> Phase D3 of DYNAMIC.md.
> 1. **Four Takes:** when the strip first enters the viewport, each slate's clapper bar snaps
>    shut (a rotate of about 12° to 0°, 180 ms), staggered 80 ms apart. Once per page load.
> 2. **Diagrams:** when a diagram first enters the viewport, its lines draw once, in flow order
>    (under 1 s total; built: 860 ms). Every label and node is visible from the start; only the
>    lines draw. A diagram already on screen when first seen keeps its lines (no draw).
> 3. **Trace draw (moved from D2):** selecting a trace draws its path edge by edge (250 ms per
>    edge, stroke-dashoffset; total = 250 ms x its distinct edges). The live region announces once
>    per trace, not per edge (Srikanth, 2026-11-28). Choosing another trace, Clear, opening a
>    popover or the 1200px layout switch cancels a draw and leaves the full path. Under reduced
>    motion there is no drawing: the whole path highlights at once, as in D2.
> 4. **Rules:** content is visible before JS runs (no hidden start state in CSS). The motion
>    plays once and never re-runs on scroll. Under reduced motion there is none. No CLS.
>    Lighthouse stays within budget.
> 5. Rebuild and check, then stop.

## D4 — Looping motion (scoped)

> Phase D4 of DYNAMIC.md. Looping motion goes in the diagrams only, never in the hero or
> behind text.
> 1. **The loop:** in each case-study diagram (not DARE-Rec), a small accent dot travels the
>    default trace (the answered or successful run) along its edges, slowly (about 6 s per loop),
>    with a 2 s pause at the end.
> 2. **Controls and stopping:** a visible Pause/Play button before the diagram in reading order
>    (WCAG 2.2.2), at least 44px, usable by keyboard. The loop runs only while the diagram is on
>    screen and the tab is visible. It stops while a trace is selected or a popover is open, and
>    resumes after Clear unless the user paused it. Under reduced motion there is no dot and no
>    control. Pause holds for the page view (Srikanth's D4 brief, 2026-11-28; no storage).
> 3. **No hero animation.** It would compete with the headline, delay the first paint and hurt
>    readability. If Srikanth wants one later, it gets its own proposal.
> 4. Lighthouse, axe and CLS budgets hold. Rebuild and check, then stop.

**As built (2026-11-28):**
- **Which run:** each `content/traces/<slug>.json` names its default run in `"loop"`; the build
  and check fail if it is missing, names no trace, or appears where there are no traces.
  Scholium sp-001 (Answered), Evidence Review case_004 (the only trace), MedsGuard S01 (taken
  dose: token, then confirm), Deletion Audit case_07 (audited end to end). DARE-Rec: none.
- **The dot:** an SVG `<circle class="dg-dot" aria-hidden="true">` in the visible layout, under
  the nodes, 5px on screen, accent with a paper ring. 6 s along the run's edges at constant speed,
  then 2 s at rest on the last node. It moves to the other layout on the 1200px switch.
- **Not a CSS animation** (an exception to rule 5): no CSS keyframe can follow a run's edges in
  both layouts, so site.js writes the circle's `cx`/`cy` attributes each frame
  (requestAnimationFrame). These are SVG geometry, not style, so the CSP is untouched. The dot is
  shown only inside `@media screen and (prefers-reduced-motion: no-preference)` in site.css.
- **Control:** a `div.loop-bar` between the trace buttons and the figure: a `<button>` whose text
  changes, "Pause motion" / "Play motion" (no aria-pressed: the label carries the state), and a
  note naming the run ("The moving dot follows recorded run sp-001, Answered."). Hidden under
  reduced motion, and not printed.
- **When it shows:** motion allowed, no trace selected, no popover open, no entrance or trace
  draw playing. It **runs** when also unpaused, on screen (IntersectionObserver) and the tab is
  visible. A trace or popover removes the dot; after Clear or close it starts again from the
  first node.
- **`npm run a11y` step 5** covers each of these at 1440 and 375, and every page now fails on any
  console error or uncaught exception.

**Follow-up (Srikanth, 2026-11-28): MedsGuard left to right at >= 1200px.** MedsGuard was the
one top-down-only diagram (`"horizontal": false`): Policy screen's lines could not be separated
left to right. It now has `"breaks": [3, 6]`, three rows (Statement, Parse, Check and slot /
Referee, Question, Policy screen / Sign token ... Response). Policy screen sends "taken" as the
carriage return to Sign token (bottom-left third, as every wrap), and its two drops into the last
row leave from their own **channel ports** (new in diagram.mjs): the nearer target (SQLite write,
skipped / missed) at the node's centre on the lower track, the farther one (Response, refused)
28px right on the upper track, so neither crosses the other. No allowCrossings entry; the spacing
and crossing checks are unchanged. Every other diagram's SVG is byte-identical, and so is
MedsGuard's top-down SVG. The traces, their draw and the D4 dot use whichever layout is shown
(`npm run a11y` runs them at 1440 on the new layout).

---

## Backlog

- **Pinned file links in step popovers** (from D2.2, deferred 2026-11-27). Show `file · fn` as a
  link to the file (or the line) on GitHub at a pinned 40-hex commit sha, for public repos only.
  Needs a sourced `url` on each non-io node in `content/diagrams/*.json`, validated like trace
  source URLs (`PINNED_RE` in scripts/traces.mjs: pinned sha, ends in the node's `file`; a `#L`
  anchor only from the file at that sha), carried in the diagram-data block, rendered by site.js.
  Not started.
