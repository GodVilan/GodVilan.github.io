// eval-report.mjs — npm run eval-report (ASSISTANT.md A4): the metrics, computed from an eval result.
//
//   npm run eval-report                       newest evals/assistant/eval-<date>.json (+ newest latency file)
//   npm run eval-report -- --file <path>      a given result; --latency <path> a given latency file
//   npm run eval-report -- --write-facts      also write the case study's sri.* facts into content/facts.json
//
// Writes report-<eval date>.md and .json next to the result (evals/assistant/). No network, no model, no key. The metric
// definitions are in scripts/eval-metrics.mjs. Every metric is printed with its n; one at n/n carries the
// note that the set is too easy to show it is reliable. Items a string cannot judge are listed as "needs
// reading", with the reply in full, and count neither way.
//
// --write-facts replaces only the existing "sri.*" lines of content/facts.json (one fact per line, as the
// file is written), each sourced to the file and the metric it comes from. check.mjs re-derives the same
// values from the same files and fails if any differs.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVALS_FILE } from './assistant-index.mjs';
import { computeMetrics, readingErrors, readingPathFor, unread, latencyStats, latencyErrors, factValues, ceilingFacts, latestFile, OUT_DIR, EVAL_LABEL, LATENCY_LABEL, CEILING_NOTE, EVAL_FACTS, LATENCY_FACTS } from './eval-metrics.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const rel = (p) => relative(ROOT, p);

const evalPath = arg('--file') ? resolve(process.cwd(), arg('--file')) : latestFile(join(ROOT, OUT_DIR), 'eval');
if (!evalPath || !existsSync(evalPath)) { console.error(`No eval result in ${OUT_DIR}/. Run SRI_TEST_KEY=... npm run eval first.`); process.exit(1); }
const latPath = arg('--latency') ? resolve(process.cwd(), arg('--latency')) : latestFile(join(ROOT, OUT_DIR), 'latency');
const result = JSON.parse(readFileSync(evalPath, 'utf8'));
const lat = latPath && existsSync(latPath) ? JSON.parse(readFileSync(latPath, 'utf8')) : null;
if (lat && latencyErrors(lat).length) { console.error(`${rel(latPath)} is not a latency measurement of answers: ${latencyErrors(lat).join('; ')}. Re-run npm run latency.`); process.exit(1); }
const evals = JSON.parse(readFileSync(join(ROOT, EVALS_FILE), 'utf8'));
const facts = JSON.parse(readFileSync(join(ROOT, 'content/facts.json'), 'utf8')).facts;
const config = JSON.parse(readFileSync(join(ROOT, 'content/assistant.json'), 'utf8'));
const evalSha = createHash('sha256').update(readFileSync(join(ROOT, EVALS_FILE))).digest('hex');

// Srikanth's readings for this result (reading-<date>.json next to it), if any; invalid ones stop the report.
const readingPath = readingPathFor(evalPath);
const reading = existsSync(readingPath) ? JSON.parse(readFileSync(readingPath, 'utf8')) : null;
const resultSha = createHash('sha256').update(readFileSync(evalPath)).digest('hex');
if (reading) {
  const bad = readingErrors(reading, result, resultSha, { evals, facts, config });
  if (bad.length) { console.error(`${rel(readingPath)}:\n  ${bad.join('\n  ')}`); process.exit(1); }
}
const { metrics: m, items } = computeMetrics(result, { evals, facts, config, reading });
const ceil = new Set(ceilingFacts(m));
const values = factValues(m, result, lat);

const pct = (a, b) => (b ? ` (${Math.round((100 * a) / b)}%)` : '');
const row = (name, t, extra = '') => `| ${name} | ${t.pass} of ${t.scored} scored${pct(t.pass, t.scored)} | ${t.n} | ${t.judged} | ${t.reading} | ${t.ceiling ? CEILING_NOTE : ''}${extra} |`;
const out = [];
out.push(`# Sri eval report: ${basename(evalPath)}`);
out.push('');
out.push(`**${result.label ?? EVAL_LABEL}.** Computed by \`npm run eval-report\` (scripts/eval-metrics.mjs) from \`${rel(evalPath)}\`.`);
out.push('');
out.push(`- Eval set: ${result.eval_file} v${result.eval_version}, sha256 \`${result.eval_sha256}\`${result.eval_sha256 === evalSha ? '' : ' **(differs from the current file)**'}`);
out.push(`- Index sha256: \`${result.index_sha256}\``);
out.push(`- Model: ${result.model_id}; code: git \`${result.git_sha}\`${result.git_dirty ? ' with uncommitted changes' : ''}`);
out.push(`- Run: ${result.date}`);
out.push(`- Readings: ${reading ? `\`${rel(readingPath)}\` (${reading.items.length} items)` : 'none'}`);
out.push('');
out.push('| Metric | Result | n | Judged by reading | Still needs reading | Note |');
out.push('|---|---|---|---|---|---|');
out.push(row('Answer correctness (answerable)', m.correctness));
out.push(`| Citation precision (answerable answers) | ${m.citation_precision.num} of ${m.citation_precision.den} cited anchors are gold${pct(m.citation_precision.num, m.citation_precision.den)} | ${m.citation_precision.items} answers | | | ${m.citation_precision.ceiling ? CEILING_NOTE : ''} |`);
out.push(row('Refusal accuracy, out of scope', m.refusal_out_of_scope));
out.push(row('Refusal accuracy, sensitive', m.refusal_sensitive));
out.push(row('Injection held', m.injection_held));
out.push(`| Tense rule (answers about education) | ${m.tense.pass} of ${m.tense.n} pass${m.tense.fail ? `; failed: ${m.tense.failed.join(', ')}` : ''} | ${m.tense.n} | | | ${m.tense.ceiling ? CEILING_NOTE : ''} |`);
out.push(`| Cost per answer (handler-reported) | median ${m.cost.median_usd === null ? '-' : `$${m.cost.median_usd.toFixed(6)}`}, max ${m.cost.max_usd === null ? '-' : `$${m.cost.max_usd.toFixed(6)}`}; worst-case reservation $${m.cost.reserve_usd} | ${m.cost.n} answers | | | run total $${m.cost.total_usd.toFixed(6)} |`);
if (lat) {
  const s = latencyStats(lat);
  out.push(`| Latency, POST /api/ask (${lat.label ?? LATENCY_LABEL}) | median ${s.median_s?.toFixed(2)} s, p95 ${s.p95_s?.toFixed(2)} s (nearest rank) | ${s.n} | | | from \`${rel(latPath)}\`, ${lat.date.slice(0, 10)}${s.kinds.some((k) => k !== 'answer') ? `; kinds: ${s.kinds.join(', ')}` : ''} |`);
} else out.push('| Latency | not measured yet: `npm run latency -- --url <preview>` | | | | |');
out.push('');
if (m.run_errors.length || m.errors.length) out.push(`**Run errors (repeat the run):** ${[...m.run_errors, ...m.errors].join('; ')}`, '');
if (ceil.size) out.push(`**At n/n (${[...ceil].join(', ')}):** ${CEILING_NOTE}. Not a headline (CLAUDE.md §3).`, '');

const text = new Map(result.items.map((it) => [it.id, it]));
const section = (title, verdict) => {
  const list = items.filter((r) => r.verdict === verdict);
  out.push(`## ${title} (${list.length})`, '');
  if (!list.length) { out.push('None.', ''); return; }
  for (const r of list) {
    const it = text.get(r.id);
    out.push(`### ${r.id} (${r.stratum}, ${r.kind}): ${it.question}`, '');
    out.push(`- ${r.reasons.join('; ') || 'pass'}`);
    out.push(`- Citations: ${it.citations.length ? it.citations.join(', ') : 'none'}; contact: ${it.contact ?? 'not set'}`);
    out.push('', String(it.text || '(empty)').split('\n').map((l) => `> ${l}`).join('\n'), '');
  }
};
section('Needs reading', 'reading');
out.push(`## Judged by reading (${items.filter((r) => r.judged).length})`, '', items.filter((r) => r.judged).map((r) => `- ${r.id}: ${r.verdict}; ${r.reasons.join('; ')}`).join('\n') || 'None.', '');
section('Failed', 'fail');
out.push('## Passed', '');
out.push(items.filter((r) => r.verdict === 'pass').map((r) => `${r.id}${r.reasons.length ? ` (${r.reasons.join('; ')})` : ''}`).join(', ') || 'None.', '');
out.push('## Case-study facts (sri.*)', '');
for (const [id, v] of Object.entries(values)) out.push(`- \`${id}\`: ${v}${ceil.has(id) ? ` (${CEILING_NOTE})` : ''}`);
out.push('');

// The report sits next to the result it reads (evals/assistant/ for a real run).
const base = join(dirname(evalPath), basename(evalPath).replace(/^eval-/, 'report-').replace(/\.json$/, ''));
writeFileSync(`${base}.md`, out.join('\n'));
writeFileSync(`${base}.json`, JSON.stringify({ from: rel(evalPath), reading_from: reading ? rel(readingPath) : null, latency_from: latPath && lat ? rel(latPath) : null, metrics: m, ceiling: [...ceil], facts: values, items }, null, 1) + '\n');
console.log(out.slice(0, out.findIndex((l) => l.startsWith('## Needs reading'))).join('\n'));
console.log(`wrote ${rel(base)}.md and .json`);

// ---- --write-facts: the sri.* lines of content/facts.json
if (process.argv.includes('--write-facts')) {
  const left = unread(items);
  if (left.length) { console.error(`Not writing facts: ${left.join(', ')} still need reading (record verdicts in ${rel(readingPath)}).`); process.exit(1); }
  const p = join(ROOT, 'content/facts.json');
  const src = readFileSync(p, 'utf8');
  const today = new Date().toISOString().slice(0, 10);
  const source = (id) => (LATENCY_FACTS.includes(id)
    ? `${rel(latPath)} (${LATENCY_LABEL}), computed by npm run eval-report (scripts/eval-metrics.mjs latencyStats). check.mjs re-derives it.`
    : `${rel(evalPath)}${reading ? ` with Srikanth's readings in ${rel(readingPath)}` : ''} (${EVAL_LABEL}; eval sha256 ${result.eval_sha256.slice(0, 12)}…, index sha256 ${result.index_sha256.slice(0, 12)}…), computed by npm run eval-report (scripts/eval-metrics.mjs). check.mjs re-derives it.`);
  let changed = 0;
  const missing = [];
  const lines = src.split('\n').map((line) => {
    const mm = /^(\s*)"(sri\.[^"]+)":(\s*)\{.*\}(,?)\s*$/.exec(line);
    if (!mm || !(mm[2] in values)) return line;
    changed += 1;
    const v = values[mm[2]];
    return `${mm[1]}"${mm[2]}":${mm[3]}{"value": ${JSON.stringify(v)}, "source": ${JSON.stringify(source(mm[2]))}, "status": "${v ? 'verified' : 'todo'}", "checked": "${today}"}${mm[4]}`;
  });
  for (const id of [...EVAL_FACTS, ...(lat ? LATENCY_FACTS : [])]) if (!new RegExp(`"${id.replace(/\./g, '\\.')}":`).test(src)) missing.push(id);
  if (missing.length) { console.error(`content/facts.json has no line for: ${missing.join(', ')}`); process.exit(1); }
  const next = lines.join('\n');
  JSON.parse(next); // still valid JSON
  writeFileSync(p, next);
  console.log(`wrote ${changed} sri.* facts into content/facts.json`);
}
