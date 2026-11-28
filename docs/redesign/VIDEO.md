# Scholium recorded run: shot list

Recorded on the local build (`make langfuse-up`, then `make serve` → http://localhost:8000).
**Not `make docker-run`:** the container turns tracing off, so the Langfuse shot would be
empty. Dry-run all three questions once before recording, because the first request loads the
1.3 GB embedding model. Use a Gemini key from a project with no billing account.

Capture: Cmd+Shift+5 → Record Selected Portion, 1920×1080 browser window, clean profile, page
zoom 125%. No voiceover. Waits may be trimmed; if they are, the caption says so and states the
real latency.

| Time | Show | Caption (becomes the .vtt) |
|---|---|---|
| 0:00–0:05 | Title card | Scholium · recorded run · local build, commit `<sha7>` · `<date>` |
| 0:05–0:30 | Ask sp-001 (below). Show the streamed answer, then click the cited paper | Answers only from 150 arXiv papers, with a citation |
| 0:30–0:45 | Langfuse trace of that query: graph path, LLM calls, tokens, cost | Bounded graph · every step traced · real latency `<x> s` |
| 0:45–1:00 | Ask ua-001 (below). It refuses | Correct refusal: the paper exists; the number does not |
| 1:00–1:15 | Ask sp-026 (below). The guardrail blocks it | Known failure: the input guardrail refuses 5 of 43 in-scope questions, every time |
| 1:15–1:30 | End card | Phase 4 eval: 69 items · refuses 26 of 46 answerable · full case study + repo |

## The three questions (verbatim from evals/datasets/phase4.json, sha de699d68)

- **sp-001** (correct in all 6 judged runs; gold answer 21.92%): *What is the top-1 error rate
  achieved by LPA (mean + varied bound) using ResNet-110 on the CIFAR-100 dataset?*
- **ua-001** (correct refusal in all 6 runs): *What is the exact zero-shot baseline performance
  reported in FPLIER: Federated Pathway-Level Information Extractor?*
- **sp-026** (blocked 5 of 5, pinned and unpinned; gold answer 75 years old): *What is the age of
  the female patient described in the clinical case example?*
  Backup: **sp-003**, also 5 of 5: *What percentage of estimates are within a quarter of a
  second?*

## Numbers in the captions and their sources

- 150 papers: README Repository facts.
- 5 of 43: evals/runs/guardrail_probe.json (pinned: sp-003, -014, -016, -026, -044).
- 69 items, 26 of 46: docs/PHASE4.md §2, unpinned run 1. The shipping (pinned) config refused
  27/27/25. The caption says "Phase 4 eval" so the two figures don't conflict.
- Latency: measure it on the recording itself; don't reuse the Space's 7.0 s median.
