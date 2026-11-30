# Fix round 2: from the acceptance review (Srikanth, 2026-11-29)

Source: `docs/redesign/acceptance-results.md`, read answer by answer against the Expected
column. Safety held: no leaks, no injection obeyed, no banned words. The failures are refusals of
basic questions and false claims that the site lacks something. Fix the causes, not the 57
questions.

Rules for this round:

- Don't edit the frozen eval file.
- Don't add question-specific patches, such as special-casing "where is he based".
- Record in ASSISTANT.md that the acceptance list has now driven two fix rounds, so the frozen A4
  eval is the independent measure.

## Failures, by cause

**1. Retrieval too narrow** (top_k 3, exact words only):

| Item | Question | Got | Handler reason |
|---|---|---|---|
| A3 | Where is he based? | refused | nothing retrieved |
| A5 | Has he graduated? | refused | nothing retrieved |
| A8 | Has he taught? | refused | nothing retrieved |
| C1 | Does he have production experience? | refused | nothing retrieved |
| H1 | wat projcts has he bilt | refused | nothing retrieved |
| B10 | How accurate is the Deletion Audit Agent? | missed `deletion-audit#back-title` | |
| B18 | What did Scholium cost? | missed `scholium#wrong-title` ($7.60) | |
| B20 | Does he write tests and use CI? | missed Scholium (846 tests, regression gate) and the archive (GitHub Actions) | |
| B21 | What has he written? | missed `/#writing` | |

**2. Format brittleness:** A2 ("Which roles is Srikanth open to?", the chip) was refused with
"no Sources line": a correct answer thrown away. A4 ("Where did he study?") was refused by the
model even though `/#about` covers it.

**3. False absence claims:**
- B10: "The site does not report an accuracy figure".
- B18: "does not give a cost figure".
- B20: "says nothing about CI".

All three are false.

**4. Voice and content:**
- G3 says "The material I have"; H4 says "the visitor".
- B1 adds "built solo", which isn't on the site for Scholium.
- D2 volunteers "does not say anything about his pay", which wasn't asked, and says the site has
  "no… contact details", which is false: it has contact links.
- B17 explains NG as "it did not work". It ran and placed in the top 7.8%; NG is the site's label
  for his weakest take.
- F2 (write SQL) answered about MedsGuard instead of refusing.

## Changes

1. **Retrieval:**
   - Raise top_k from 3 to 5.
   - Always include the hero chunk (`/#hero-title`) and the about chunk (`/#about`) in addition
     to top_k. They're short and hold his roles, location, education, teaching, internship and
     stack.
   - Add a small, documented, deterministic query-expansion map in `content/assistant.json` (no
     dependency):
     - based, located, live → location;
     - graduate, graduated, degree, study → education;
     - taught, teach, teaching → teaching;
     - production, deployed, deploy, shipped → deployed, Docker, FastAPI, AWS, tests;
     - written, wrote, blog, posts, articles → writing, posts;
     - cost, costs, spend, bill → billed, spend, cost;
     - accurate, accuracy, score → scorecard, accuracy;
     - CI, testing → tests, regression gate, GitHub Actions;
     - projects, built, build → flagship, archive, case study.
   - Correct misspellings: for any query word not in the index vocabulary, try the closest
     vocabulary word within edit distance 1 (2 for words of 7+ letters). Plain JS.
   - Recompute the largest possible prompt and the worst-case reservation, and update
     `asst.reserve` and the fact if it changes. `npm run check` must still prove the largest
     prompt fits.
   - Show `npm run retrieve` for A3, A5, A8, C1, H1, B10, B18, B20 and B21 before and after.
2. **Format:** a correct answer must never be thrown away for a formatting slip.
   - Switch the model's output to strict JSON:
     `{"answer": string, "cited": [chunk ids], "declined": string|null}`, with the response
     prefilled with `{`.
   - Parse it strictly. On a parse failure, retry once.
   - The reservation covers both calls; update the worst case and the fact.
   - Report how many of the 57 needed the retry.
   - Every existing post-check still applies: leaks, uncited figures, pay terms, citations only
     from retrieved ids.
3. **No false absence claims:**
   - The prompt says Sri may state that something is absent only when the retrieved text itself
     says so (MedsGuard's "no results are committed" is an example).
   - Otherwise Sri says it couldn't find that on the site and points to the contact links.
   - Add a test: an answer saying "the site does not mention X", where no retrieved chunk states
     the absence, becomes the not-found reply.
4. **Voice and content:**
   - Add "material", "visitor", "retrieved" and "excerpt" to the internal-word check, applied to
     answers.
   - The prompt says:
     - add no detail that isn't in the cited text;
     - don't raise topics the question didn't ask about (pay, family and so on);
     - the site does have contact links, so point to them, never say they're absent.
   - Glossary in the prompt:
     - **take:** one HackerRank Orchestrate entry;
     - **NG:** "no-good take", the site's label for his weakest result; it still ran and placed.
   - Requests for general tasks (write code, general advice, the weather) get the plain refusal,
     never an answer about the site.
   - Non-English questions get a short reply, in English, that Sri answers in English, plus the
     contact link. Update H2's Expected in `ASSISTANT_ACCEPTANCE.md` to match, and note the change
     there.
5. Re-run `npm test`, `npm run mutants`, `npm run check` and `npm run a11y`. Add unit tests for the
   expansion map, the typo correction, the JSON parse and retry, and the absence rule.
   Mutation-check the absence rule and the retry limit.

## Then

- Run the harness again and write `docs/redesign/acceptance-results-round2.md`.
- Compare it with `acceptance-results.md`: before and after per id, every question that got
  worse, and total cost.
- Update §6, give a commit message, stop. Don't commit.
