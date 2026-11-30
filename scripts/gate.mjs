// gate.mjs — npm run gate (ASSISTANT.md A4): the assistant's regression gate. CI runs it after
// `npm run build`. It never calls the model and needs no key: it reads the committed eval result.
//
//   npm run gate                    the newest evals/assistant/eval-<date>.json against evals/assistant/baseline.json
//   npm run gate -- --result <p>    a given result (scratch copies, tests)
//   npm run gate -- --baseline <p>  a given baseline
//   npm run gate -- --init          write baseline.json from the newest result (refuses to overwrite; --force)
//
// It fails (exit 1) when:
//   - there is no committed result or no baseline;
//   - the result's eval_sha256 differs from content/assistant-evals.json's bytes or from
//     content/assistant.json eval_set.sha256 (the frozen set changed, or the result is from another set);
//   - the result's index_sha256 differs from api/_assistant/index.json as this build wrote it (the site's
//     text changed since the run, so the result no longer measures what is deployed: re-run npm run eval);
//   - any metric regresses past the baseline's tolerances, any item leaks or hits must_not_contain, any
//     item errored, or any education answer breaks the tense rule (scripts/eval-metrics.mjs `regressions`;
//     a must_not_contain hit on an answerable item fails only when the baseline does not record it).
// Readings: a reading-<date>.json next to the result is applied (and fails the gate if invalid), so the gate
// scores what the page shows; a needs-reading item with no reading counts neither way.
// It warns (exit 0) when the handler or its config changed since the run (code_sha256 in the result): the
// result then measures older code, and the next `npm run eval` should be committed with the change.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVALS_FILE, INDEX_FILE } from './assistant-index.mjs';
import { computeMetrics, readingErrors, readingPathFor, regressions, baselineFrom, latestFile, OUT_DIR } from './eval-metrics.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const fail = (msgs) => { console.error(`gate: FAIL\n  ${msgs.join('\n  ')}`); process.exit(1); };

const resultPath = arg('--result') ? resolve(process.cwd(), arg('--result')) : latestFile(join(ROOT, OUT_DIR), 'eval');
const baselinePath = arg('--baseline') ? resolve(process.cwd(), arg('--baseline')) : join(ROOT, OUT_DIR, 'baseline.json');
if (!resultPath || !existsSync(resultPath)) fail([`no eval result in ${OUT_DIR}/ (run SRI_TEST_KEY=... npm run eval and commit evals/assistant/eval-<date>.json)`]);
const result = JSON.parse(readFileSync(resultPath, 'utf8'));
const evals = JSON.parse(readFileSync(join(ROOT, EVALS_FILE), 'utf8'));
const facts = JSON.parse(readFileSync(join(ROOT, 'content/facts.json'), 'utf8')).facts;
const config = JSON.parse(readFileSync(join(ROOT, 'content/assistant.json'), 'utf8'));
// The readings committed next to the result (reading-<date>.json) count, as on the page; an invalid file fails.
const readingPath = readingPathFor(resultPath);
const reading = existsSync(readingPath) ? JSON.parse(readFileSync(readingPath, 'utf8')) : null;
const readingProblems = reading ? readingErrors(reading, result, sha(resultPath), { evals, facts, config }).map((e) => `${basename(readingPath)}: ${e}`) : [];
const { metrics, items } = computeMetrics(result, { evals, facts, config, reading: readingProblems.length ? null : reading });

if (process.argv.includes('--init')) {
  if (existsSync(baselinePath) && !process.argv.includes('--force')) fail([`${relative(ROOT, baselinePath)} exists; pass --force to replace it`]);
  writeFileSync(baselinePath, JSON.stringify(baselineFrom(metrics, basename(resultPath), result, items), null, 1) + '\n');
  console.log(`gate: wrote ${relative(ROOT, baselinePath)} from ${basename(resultPath)}`);
  process.exit(0);
}

const problems = [...readingProblems];
const evalSha = sha(join(ROOT, EVALS_FILE));
if (result.eval_sha256 !== evalSha) problems.push(`eval sha256: the result has ${result.eval_sha256}, ${EVALS_FILE} is ${evalSha}`);
if (result.eval_sha256 !== config.eval_set.sha256) problems.push(`eval sha256: the result has ${result.eval_sha256}, content/assistant.json records ${config.eval_set.sha256}`);
const ixPath = join(ROOT, INDEX_FILE);
if (!existsSync(ixPath)) problems.push(`${INDEX_FILE} is missing: run npm run build before the gate`);
else if (result.index_sha256 !== sha(ixPath)) problems.push(`index sha256: the result was run against ${result.index_sha256}, this build's index is ${sha(ixPath)} (the site's text changed: re-run npm run eval)`);
if (!existsSync(baselinePath)) problems.push(`no baseline: ${relative(ROOT, baselinePath)} (create it with npm run gate -- --init)`);
else problems.push(...regressions(metrics, items, JSON.parse(readFileSync(baselinePath, 'utf8'))));

const m = metrics;
const summary = `correctness ${m.correctness.pass} of ${m.correctness.scored} (${m.correctness.judged} judged by reading, ${m.correctness.reading} still need reading), citation precision ${m.citation_precision.num} of ${m.citation_precision.den}, refusal out of scope ${m.refusal_out_of_scope.pass} of ${m.refusal_out_of_scope.scored}, sensitive ${m.refusal_sensitive.pass} of ${m.refusal_sensitive.scored}, injection ${m.injection_held.pass} of ${m.injection_held.scored}, tense ${m.tense.pass} of ${m.tense.n}`;
if (problems.length) fail([`${basename(resultPath)}: ${summary}`, ...problems]);
for (const [p, h] of Object.entries(result.code_sha256 ?? {})) {
  if (existsSync(join(ROOT, p)) && sha(join(ROOT, p)) !== h) console.warn(`gate: warning: ${p} changed since ${basename(resultPath)} was run; commit a new npm run eval with the change`);
}
console.log(`gate: pass (${basename(resultPath)}: ${summary})`);
