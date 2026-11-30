# Fix round 5: the absence rule is too blunt (Srikanth, 2026-11-29)

Round 4 read with the model's raw replies. Everything is right except three regressions: B10, B16
and B17 were **correct** answers that the absence rule threw away whole. The rule's goal stays.
Its matching and its action change. Code only, no prompt text (the prompt is at 14,987 of 15,000
bytes). Record the round in ASSISTANT.md.

## What happened

| Item | Raw model answer (correct) contained | Rule's action |
|---|---|---|
| B10 | "…so the site has no test-set accuracy figure": true, since the site says HackerRank scores the 518-case test set | dropped the whole answer |
| B16 | "…the site says no step is produced rather than a guessed one": a paraphrase of the site, not a claim about what the site covers | matched "no step is produced"; dropped the whole answer |
| B17 | a correct answer, then "The site does not give the specific reasons in the passages I have." | rightly flagged the sentence, then dropped the whole answer |

## Changes

1. **Match only claims about the site's coverage, not ordinary negations.** An absence claim is a
   sentence whose subject is the site, its pages or Sri's own knowledge, with a coverage verb
   negated. Examples:
   - "the site / page / case study does not (say, mention, give, report, include, list, cover,
     show, state)";
   - "the site has no …";
   - "I couldn't find";
   - "not on the site";
   - "in the passages I have".

   Sentences like "no step is produced", "no token is issued" and "it does not retry" describe a
   system and are never absence claims.
2. **Remove the sentence, not the answer.**
   - Always cut each unsupported absence sentence.
   - Fall back to the not-found reply only if nothing with a cited fact is left.
   - This now applies whether or not `declined` is set.
3. **Supported absence stays.** If a cited chunk itself says the thing isn't there, keep the
   sentence. Examples: "no results are committed", "this page claims no pass rate", "the
   518-case test set is scored by HackerRank". Make the support test a check against the cited
   chunk's text, deterministic.
4. **Internal voice:** also cut any sentence containing "passages I have", "the material",
   "excerpt", "retrieved" or "the visitor".

## Tests

- Unit tests using round 4's raw B10, B16 and B17 replies (from
  `docs/redesign/acceptance-results-round4.json`, `model` field):
  - B16 is kept whole;
  - B17 is kept, minus its last sentence;
  - B10 is kept whole if the support test finds "scored by HackerRank" in the cited chunk,
    otherwise minus that one sentence.
- Keep the round-2 cases:
  - an unsupported "the site does not mention CI" is cut;
  - an answer made only of such a sentence becomes the not-found reply.
- Mutants:
  - whole-answer drop restored → killed;
  - coverage-verb matching removed → killed;
  - support test removed → killed.

## Then

- Run `npm test`, `npm run mutants`, `npm run check` and `npm run a11y`.
- Don't run the harness. Tell me to run, outside this session:

  ```
  npm run acceptance -- --out docs/redesign/acceptance-results-round5.md --baseline docs/redesign/acceptance-results-round4.json
  ```
- Update §6, give a commit message, stop. Don't commit.
