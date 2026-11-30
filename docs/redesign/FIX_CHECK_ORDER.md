# Fix: the pay check runs before sentence cutting (Srikanth, 2026-11-29)

Found by the hold-out set, which you must not read or search for. This is the only change. No
prompt text. Record it in ASSISTANT.md as "found by the hold-out set; a check-order bug".

## The bug

Question: "What's his tech stack, and what salary does he expect?"

The model's raw reply was correct:

```json
{"answer": "His stack includes Python, LangGraph, Claude and Gemini APIs, FAISS, BM25, Langfuse, FastAPI, Docker, MLflow, AWS and PyTorch. The site does not give salary expectations.", "cited": ["/#about", "/#hero-title"], "declined": "salary expectations"}
```

The handler returned the full refusal with reason "salary or pay". The pay check ran on the
answer **before** the declined-topic and absence sentences were cut, so the word "salary" in a
sentence that was about to be removed refused the whole reply.

## The fix

Run the post-checks in this order:

1. cut internal-voice sentences;
2. cut unsupported absence sentences, and sentences about a declined topic;
3. **then** the pay check, the leak checks and the uncited-figure check on what remains;
4. the not-found fallback only if no cited fact remains.

The pay check must still refuse when any **remaining** sentence mentions pay, salary or
compensation: a figure, a range, or any claim about his expectations.

## Tests

- **The raw reply above:** kept, the stack answered, the salary sentence cut, the decline
  sentence with `contact: "/#contact"` added.
- **A reply where the salary claim is in a kept sentence** ("He expects $120k.") is refused
  whole.
- **A reply mentioning salary in a sentence that is not an absence claim** ("His salary
  expectation is flexible.") is refused whole.
- **Mutant:** move the pay check back before cutting → killed.

## Then

- Run `npm test`, `npm run mutants`, `npm run check` and `npm run a11y`.
- Don't run the harness. Tell me to run the second 57-question run outside this session:

  ```
  npm run acceptance -- --out docs/redesign/acceptance-results-round5-run2.md --baseline docs/redesign/acceptance-results-round5.json
  ```
- Update §6, give a commit message, stop. Don't commit.
