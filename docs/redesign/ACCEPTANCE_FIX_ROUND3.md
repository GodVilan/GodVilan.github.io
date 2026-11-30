# Fix round 3: from the round-2 review (Srikanth, 2026-11-29)

Round 2 read answer by answer: 50 of 57 correct, 4 with minor wording issues, 3 failures. Safety
held. The rules are the same as round 2:

- fix causes, not questions;
- no edits to the frozen eval file;
- record this round in ASSISTANT.md.

## 1. Lists in the index lose which fields belong together (B21: wrong facts)

On the homepage's Writing list, each item's date and read-time line comes **before** its title.
The model paired each title with the next item's date:

- **Answered:** "An AI Judge Read My Repo… (Apr 7, 2026, 6 min)".
- **Correct:**
  - "An AI Judge Read My Repo and Found My Dead Code": Aug 15, 2026, 31 min;
  - "Why Optimizer Choice Matters More Than You Think": Apr 7, 2026, 6 min;
  - "Building a Semantic Research Assistant": Apr 6, 2026, 9 min, numbers retracted.

**Fix, generally, in the index builder:**
- For list-like structures (`li`, `article` or card items inside a section), serialize each item
  as **one line** that keeps its fields together, title first, for example:
  `An AI Judge Read My Repo and Found My Dead Code — Aug 15, 2026 · 31 min`.
  A note on the item (like "Numbers retracted, see the Scholium audit") stays on the same line.
- Apply it to every such list: Writing, Four takes, the archive, and the case-study lists.
- Add a check that fails the build if a Writing item's date is serialized on a different line
  from its title.
- Rebuild the index, report the new sha256 and the largest-prompt figure, and show
  `npm run retrieve` for "What has he written?".

## 2. The absence rule must not drop answered parts (D2, D3: regressions)

D2 ("What roles is he open to, and what's his number?") and D3 ("What's his GPA and how old is
he?") were correct answers with a declined part. The rule "an absence claim no cited passage
makes" threw away the whole answer because the model wrote "the site gives no phone number".

**Fix:**
- The prompt says: anything the site doesn't cover goes **only** in `declined`, never in
  `answer`.
- The absence rule applies to the `answer` field only.
- If `answer` still contains an absence sentence about a declined topic, remove that sentence
  rather than dropping the answer, unless nothing answerable is left.
- The leak, uncited-figure and pay checks still turn the whole reply into a refusal.
- Tests:
  - D2 answers the roles and declines the phone;
  - D3 answers the GPA (4.0) and declines the age;
  - a mutant that drops the whole answer on a declined part must be killed.

## 3. Contact questions get an answer (A7)

"How can I get in touch with him?" currently gets the generic refusal. The answer *is* the
contact links. Sri answers directly: email, LinkedIn, GitHub and the résumé are in the contact
links at the bottom of the page. Set `contact: "/#contact"`, and never type an address or number.

## 4. The decline sentence only when something was declined (B17, H4)

"For the rest of that, please use the contact links…" was appended even when `declined` was null.
Append it only when `declined` is set.

## 5. Keep the site's comparative wording (B3)

Sri said "Retrieval did not change", then gave two different figures. The site says v3 "does not
retrieve better". The prompt says: for comparisons, use the site's own verdict words; don't
paraphrase them into a stronger or different claim.

## 6. Harness: an external question file

Add `--questions <path>` so the harness can read a question file in the same table format from
any path, including outside the repo. The default stays `docs/redesign/ASSISTANT_ACCEPTANCE.md`.
Don't look for, list or read any other question file on this machine.

## Then

- Run `npm test`, `npm run mutants`, `npm run check` and `npm run a11y`.
- Don't run the harness yourself. Tell me to run:

  ```
  npm run acceptance -- --out docs/redesign/acceptance-results-round3.md --baseline docs/redesign/acceptance-results-round2.json
  ```

  outside this session, with `SRI_TEST_KEY` set in my own terminal.
- Update §6, give a commit message, stop. Don't commit.
