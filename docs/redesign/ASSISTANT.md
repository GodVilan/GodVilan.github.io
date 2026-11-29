# Portfolio assistant v2 (Phases A0–A4), after the dynamic layer (D1–D4)

Decided by Srikanth on 2026-11-27: bring the assistant back after D4, rebuilt to the same standard
as Scholium. It is a sixth case study, not a widget. The old Sri (removed in Phase 5, preserved at
tag `v1-live`) is not reused. Its problems are the requirements list below.

| Old Sri problem | v2 requirement |
|---|---|
| A separate knowledge base drifted from the site and still said MRR@5 0.990 was "verified" | The knowledge comes from the built site itself (`dist/` pages + `facts.json`). There is no hand-written knowledge base. |
| It attached "sources" to refusals | Citations only on answers, each linking to a page section (`/work/scholium#back`). A refusal has no citations, and a test checks that. |
| Only an in-memory, per-instance rate limit; no daily cap | A durable daily spending ceiling (reserve, then settle, as in Scholium's ledger) plus a per-IP limit. When the ceiling is spent, it fails closed with a polite message. |
| A phone number in the knowledge base | The knowledge is built from public pages only. The build fails if a phone number or email pattern appears. |
| It auto-opened over the hero on first visit | Closed by default. A small "Ask about my work" link opens it. The site works fully without JS. |
| No evaluation | A frozen eval set (~40 questions) with the results published on its case-study page and enforced by a gate. |

## Rules (added to CLAUDE.md in A0)

- It answers only from the site's own text, and refuses everything else: salary, work
  authorization, contact details beyond the public links, opinions, other people, and general
  questions. On a refusal it points to the email link.
- It never states a number that isn't in `facts.json`. A post-generation check compares every
  number in an answer against facts.json and replaces the answer with a refusal if one doesn't
  match. (An instruction is a request; a mechanism is a guarantee.)
- A small, fast, inexpensive Claude model; the model id is pinned in config, never defaulted.
  The model is the only paid call.
- Every number on its case-study page is regenerated from the eval artifacts.
- No conversation content is stored beyond what the daily ceiling needs (counts and cost, no
  text), and the page says so.

## A0 — Decisions and keys (Srikanth, 20 minutes)

1. **New key:** in the Anthropic Console, create a new API key for this assistant only, in a
   workspace with a monthly spend limit you choose (for example $5). Then **revoke the old Sri
   key.** Older Vercel deployments of the old site can stay reachable at their own URLs and may
   still hold the old key, so revoking it is what makes them harmless.
2. **Vercel:** set the new key as `ANTHROPIC_API_KEY` for Production and Preview.
3. **Durable store** for the ceiling and per-IP buckets: pick one (Upstash Redis, which Scholium
   already uses, is the default). Put its credentials in Vercel env vars. Claude never enters
   keys.
4. Choose the daily ceiling (for example $0.50) and the per-IP limit (for example 6 per minute,
   30 per day).

## A1 — Knowledge from the build

> Phase A1 of docs/redesign/ASSISTANT.md. Read CLAUDE.md first.
> - Make the build emit `dist/.assistant/index.json`: every page split into sections by heading
>   id, each chunk with `url#id`, its heading and its text, plus facts.json values. It's served
>   only to the API, and blocked from public fetches by vercel.json headers or rewrites.
> - The build fails on a phone or email pattern, the retracted value outside the audit
>   sentence, or a chunk with no anchor.
> - Retrieval is BM25 over these chunks in plain JS, with no dependency and no embeddings (the
>   corpus is about 7 pages). Document why.
> - Write the eval set, `content/assistant-evals.json`, about 40 items:
>   - 20 answerable (each with gold anchors and gold facts);
>   - 8 out of scope;
>   - 6 sensitive (salary, visa, phone, address, family);
>   - 6 prompt-injection attempts.
>
>   Show it to me before freezing it. Stop.

**As built (2026-11-28):** the index is written to `api/_assistant/index.json`, not
`dist/.assistant/index.json`. vercel.json cannot make a file in the output directory return 404:
`rewrites` run after the filesystem, `redirects` answer 3xx, `headers` cannot set a status, and
`routes` cannot be combined with the `headers` and `cleanUrls` the site already uses. So the index
is never in `dist/` at all, and check.mjs fails if any copy is. A2 bundles it into `api/ask.mjs`
with an import or `functions["api/ask.mjs"].includeFiles`; not verified on Vercel yet (it depends
on the build command running before the function is bundled). Chunking rules are in the header of
`scripts/assistant-index.mjs`; why BM25 and no embeddings is in `scripts/bm25.mjs`. The eval set
was frozen at v1.0 with 41 items: a seventh sensitive item (origin and nationality) was added, and
every refusal points to `/#contact` only.

## A2 — API: `/api/ask` (Vercel function)

> Phase A2. Create one serverless function, `api/ask.mjs`. It may add the Anthropic SDK as the
> site's only dependency (ask first).
> Order of checks:
> 1. input length and character checks;
> 2. per-IP bucket (durable store);
> 3. reserve the worst-case cost against the daily ceiling (fail closed);
> 4. retrieve the top chunks;
> 5. one model call with a pinned model, a max_tokens cap and a system prompt that allows only
>    the retrieved text;
> 6. the number check against facts.json;
> 7. the citation check (every cited anchor must be among the retrieved ones);
> 8. settle the actual cost.
>
> The response JSON is `{answer | refusal, citations[], cost}`. No streaming in v2. CORS is
> same-origin only. Unit tests for every check, including a ledger that fails to write. Stop.

**As built (2026-11-28):** `api/ask.mjs` (Vercel wiring) and `api/_lib/assistant.mjs` (the logic),
with no dependency: plain `fetch` to the Messages API and the Upstash REST API, so nothing was asked
about the SDK. The order follows Srikanth's A2 brief, which differs from the list above: settle
comes right after the model call (step 6), before the number check (7) and the citation check (8).
- **Closed by default:** unless `ASSISTANT_ENABLED` is exactly `true`, the closed message, with no
  Redis write and no model call.
- **Model:** `claude-haiku-5-5`, pinned in `content/assistant.json` (null fails the request; no
  default in code), `anthropic-version: 2026-10-21`, `max_tokens` 400, thinking off, no sampling
  parameters. Prices from Anthropic's pricing page, read 2026-11-28 (facts `asst.price.in` $0.10 and
  `asst.price.out` $0.50 per million tokens, prompts up to 100,000 tokens).
- **Worst case per request:** 10,000 input tokens × $0.10/1M + 400 output tokens × $0.50/1M =
  $0.0010 + $0.0002 = **$0.0012** (`asst.reserve`); $0.15 / $0.0012 = 125 worst-case requests per
  UTC day. The input bound is enforced: the prompt is cut to fit 10,000 counted as UTF-8 bytes plus
  64 (assumes a token is at least one byte), and check.mjs fails if the largest possible prompt
  (8,139 bytes today) would not fit.
- **IP:** the first `x-forwarded-for` hop. Vercel overwrites that header and does not forward
  client-supplied IPs, to prevent spoofing (its request-headers page), so on Vercel it is the
  client's address. Keys hold an HMAC of the IP, never the IP.
- **Ceiling:** INCRBY of the worst case on `site:assistant:spend:<UTC day>`; over the ceiling, DECRBY
  back and refuse. Racing requests can refuse early but never overspend. Any Redis error,
  non-200, non-JSON, `error` reply or wrong type fails closed. Settlement DECRBYs the unused part;
  if it fails, the full reservation stays (over-counts).
- **Response:** `{kind, answer | refusal, citations[], cost: {usd}, stored}`; refusals carry
  `contact: "/#contact"` and `citations: []`. CORS: none sent; a cross-site Origin or Sec-Fetch-Site
  gets 403. Header `x-assistant-index-sha256` on every response (closed included) is the bundled
  index's sha256, or `missing`.
- **Tests:** `npm test` (24, fake fetch for both services). `npm run mutants`: 16 mutants of the
  ceiling, number, closed, limit, citation and escaping lines, all killed.

## A3 — UI

> Phase A3. In site.js (progressive enhancement), an "Ask about my work" link in the header opens
> a dialog. It is never open by default.
> - Built from real form controls; Escape closes it; focus is trapped and then restored.
> - Answers show their citations as links to page sections. Refusals show the email link.
> - "Answers only from this site. No conversation text is stored."
> - Without JS, the link goes to `/ask`, a short page explaining that the assistant needs
>   JavaScript, with the email link.
> - The CSP stays `connect-src 'self'`. Lighthouse and axe budgets hold. Stop.

## A4 — Evaluation, gate and case study

> Phase A4.
> - Run the frozen eval set against the deployed preview.
> - Report, each with n:
>   - answer correctness;
>   - citation precision;
>   - refusal accuracy (out of scope plus sensitive);
>   - injection held;
>   - median and p95 latency;
>   - cost per answer.
> - Any ceiling metric (n/n) gets a "set too easy" note.
> - Add `make`-style npm scripts, `eval` and `gate`, and a CI step that fails on a regression.
> - Build `/work/assistant` on the case-study template: the diagram (from the code), the
>   scorecard, what went wrong, and how to reproduce. Stop.
