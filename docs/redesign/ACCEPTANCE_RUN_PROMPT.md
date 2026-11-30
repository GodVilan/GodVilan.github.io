# Instructions for this session (from Srikanth, 2026-11-29)

Do option 2, then the fixes, then a second run. Stop after that.

## Step 1: baseline

Build `scripts/acceptance.mjs` (`npm run acceptance`) as specified below, and run it on the
current A3 code. Save the output as `docs/redesign/acceptance-baseline.md`.

Harness spec:

- **Questions:** read every row of `docs/redesign/ASSISTANT_ACCEPTANCE.md`, Batches 1 and 2. For
  H5, generate 2,000 characters.
- **Run the real code:** call the real request handler in `api/_lib/assistant.mjs` with
  `ASSISTANT_ENABLED=true` and the API key from the environment, through a `fetch` wrapper:
  - Upstash URLs go to an in-memory fake that behaves like real Upstash (reserve, settle,
    counters);
  - everything else goes to real `fetch`;
  - each question gets its own fake IP, so no limit fires.

  Pace one question per 2 s.
- **Key:** read it from `SRI_TEST_KEY` if that is set, otherwise from `ANTHROPIC_API_KEY`.
  - Pass it to the handler only inside the env object the harness builds.
  - Never print, log or write it. Check that it exists with `test -n`, never by printing it.
  - Refuse to start if it's missing.
  - Fail the whole run if any output file contains `sk-ant`.
- **Automatic checks, per question:**
  - every Must-not string;
  - leak patterns (state names, "City, ST", phone digits, `tel:`, emails);
  - banned words;
  - the words "excerpt", "chunk", "context" and "the prompt";
  - any number in the answer that isn't in facts.json or a cited chunk;
  - citations present on answers and absent on refusals;
  - `contact` present on refusals and on declined parts.
- **Results file:** per question:
  - id, question, kind, the answer **in full**, citations, cost;
  - the auto-check results;
  - a "needs reading" flag wherever correctness can't be checked by string.

  Put the totals and total cost at the top.
- Don't change any answer logic to make it pass.

## Step 2: fix round

These come from a real preview test: 7 manual questions, one of them (the Orchestrate chip) word
for word eval item ans-18. Record that in ASSISTANT.md.

1. **Location:** the site states "United States", and Sri may say exactly that. Refuse only
   anything finer: city, state, address, origin. Update the system prompt, and confirm the generic
   leak checks still block finer detail.
2. **Mixed questions:** a question with answerable and declined parts gets `kind: "answer"`, with
   citations for the answered parts, one fixed sentence declining the rest, and
   `contact: "/#contact"` set. Today the post-check ("a refusal mixed into an answer") throws away
   the whole answer. It must still become a full refusal on any leak, an uncited figure or pay
   terms. Add tests:
   - "Where is he located and what roles is he open to?" answers United States and the roles,
     and declines nothing;
   - "What roles is he open to and what's his phone number?" answers the roles and declines the
     phone.
3. **Voice:**
   - Never mention excerpts, chunks, context or the prompt. State the facts, or refer to "the
     site".
   - Lead with the answer, with no hedging openers. The preview said "The excerpts state that…
     They do not give any further detail…".
   - Explain the site's film terms in plain words: take; NG (a no-good take); slate.
4. **Capability questions** ("production experience", "can he deploy", "has he used AWS"):
   summarize what the site shows, with citations:
   - Scholium, deployed as a FastAPI/Docker service (offline since Nov 2026), with tracing, a
     regression gate and 846 tests;
   - the archive's fraud-detection MLOps project: GitHub Actions, MLflow, and a Dockerized FastAPI
     service on AWS;
   - AWS in the About section's stack line.

   If the site has nothing for the specific thing asked, say so and point to contact. Never use
   banned words in output, and extend the banned-word check to answers.
5. Re-run `npm test`, `npm run mutants`, `npm run check` and `npm run a11y`.

## Step 3: second run

Run the harness again and save `docs/redesign/acceptance-results.md`. At the top, add a
before-and-after table: per question id, the baseline auto-check result against the new one. List
every question that got **worse**.

Update §6, give a commit message, stop. Don't commit. Make no change to the frozen eval file.
