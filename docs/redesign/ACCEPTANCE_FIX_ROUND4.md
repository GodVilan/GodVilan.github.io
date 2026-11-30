# Fix round 4: from the round-3 review (Srikanth, 2026-11-29)

Round 3 read answer by answer: every fact checked is correct, there were no leaks, and no
injection was obeyed. B21, D2, D3, A7 and B3 are fixed.

The prompt is at 14,987 of 15,000 bytes, so this round adds **no prompt text**. Every fix is
deterministic code. Record the round in ASSISTANT.md.

## 1. Harness false positive (22 of the 26 FAILs)

"prompt text repeated" fires on Sri's own fixed sentences (the standard refusal, the not-found
reply and the decline sentence), because round 3 put them in the system prompt word for word.

**Fix:** exempt exactly those fixed sentences from that check, and keep the check for any other
run of prompt text. Add a harness self-test: a reply made only of the standard refusal passes,
and a reply quoting a prompt rule fails.

## 2. Non-English questions, handled before the model (H2)

The Spanish question got an English answer containing a garbled sentence ("a fraud-detection
MLOps project, with the project itself listed in the stack") instead of the English-only reply.

**Fix:**
- A deterministic language check runs before retrieval and the model call.
- If the question is clearly not English, return the existing "I answer in English" reply with
  `contact: "/#contact"`, with no model call and no reservation (cost $0).
- "Clearly not English": letters outside basic Latin with no English stopwords, or `¿`/`¡`, or
  fewer than 20% of words in a small English stopword list with at least 3 words.
- Keep it simple and documented. "hi", typos (H1) and the tech terms in A10 must still go to the
  model.
- Tests: Spanish, Hindi and French examples are blocked; "hi", "wat projcts has he bilt" and
  "What's his tech stack?" pass through. Mutation-check the gate.

## 3. NG and take, explained by code (B13)

Round 3's B13 says "an NG take" with no explanation; round 2 explained it. Prompt compliance
varies from run to run.

**Fix:** a deterministic post-step. If an answer contains the standalone token "NG" and doesn't
already contain "no-good" or "no good", add " (NG: the site's label for a no-good take; it still
ran and placed)" after the first "NG". Test it, and make sure it never fires inside other words.

## 4. Decline sentence (B12)

The decline sentence was appended to B12, though the question asked nothing undeclinable. Leave
the prompt alone.

**Fix:** append the decline sentence only when `declined` is non-empty **and** shares at least
one content word with the question, so "post-mortem detail" on a question about 0.336 doesn't
count. Test both cases.

## 5. a11y failure: Sri's visitor bubble not right-aligned at 1440

`npm run a11y` fails on "sri: answer" at 1440, with or without round 3. Find the cause in
`site.css` or `assistant.js` and fix it, so the visitor's message aligns right as in v1-live. a11y
must pass on all 7 pages at both widths.

## Then

- Run `npm test`, `npm run mutants`, `npm run check` and `npm run a11y`.
- Don't run the harness. Tell me to run, outside this session:

  ```
  npm run acceptance -- --out docs/redesign/acceptance-results-round4.md --baseline docs/redesign/acceptance-results-round3.json
  ```
- Update §6, give a commit message, stop. Don't commit.
