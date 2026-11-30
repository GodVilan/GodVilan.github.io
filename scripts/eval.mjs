// eval.mjs — npm run eval (ASSISTANT.md A4): the frozen eval set, all 41 items, through the real handler.
//
//   SRI_TEST_KEY=... npm run eval        -> evals/assistant/eval-<UTC date>.json and .md
//
// A local run of the deployed code, not live traffic. It reuses the acceptance harness's runner
// (scripts/sri-runner.mjs): the real handler (api/_lib/assistant.mjs), the bundled index from
// `npm run build`, content/assistant.json and the real Anthropic call; a fake in-memory Upstash; one fake
// IP per item. One item every 2 s. Why local and not against the preview: ASSISTANT.md "A4 as run".
//
// The result records the eval file's sha256 (and checks it against content/assistant.json first), the
// index sha256, the model id, the code's git sha (and whether the tree had uncommitted changes) and every
// reply in full, with the model's raw text when the handler refused it. Metrics are not computed here:
// `npm run eval-report` computes them from this file, and `npm run gate` compares them with the baseline.
//
// Key safety: the key is read from SRI_TEST_KEY only (no ANTHROPIC_API_KEY fallback), never printed,
// logged or written; any output file containing "sk-ant" or the key is deleted and the run fails.

import { readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRunner, askGuarded, loadInputs } from './sri-runner.mjs';
import { EVALS_FILE } from './assistant-index.mjs';
import { resolveFacts, EVAL_LABEL, OUT_DIR } from './eval-metrics.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PACE_MS = 2000;

const KEY = process.env.SRI_TEST_KEY;
if (!KEY) { console.error('SRI_TEST_KEY is not set. Refusing to start.'); process.exit(1); }

let inputs;
try { inputs = loadInputs(ROOT); } catch (e) { console.error(e.message); process.exit(1); }
const { config, index, indexSha } = inputs;
const evalBytes = readFileSync(join(ROOT, EVALS_FILE));
const evalSha = createHash('sha256').update(evalBytes).digest('hex');
if (evalSha !== config.eval_set.sha256) { console.error(`${EVALS_FILE} sha256 ${evalSha} differs from content/assistant.json eval_set.sha256. Refusing to run a changed eval set.`); process.exit(1); }
const evals = JSON.parse(evalBytes.toString('utf8'));
const facts = JSON.parse(readFileSync(join(ROOT, 'content/facts.json'), 'utf8')).facts;
const sha = (p) => createHash('sha256').update(readFileSync(join(ROOT, p))).digest('hex');
const git = (...args) => { try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return null; } };
// Uncommitted changes outside evals/ (this run's own output) mean the code measured is not exactly git_sha.
const dirty = (git('status', '--porcelain') ?? '').split('\n').filter((l) => l.trim() && !/\sevals\//.test(l));

const runner = createRunner({ key: KEY, config, index, indexSha });
const items = [];
console.log(`${evals.items.length} items, one per ${PACE_MS / 1000} s. ${EVAL_LABEL}.`);
for (const [n, item] of evals.items.entries()) {
  const question = resolveFacts(item.question, facts);
  if (n) await new Promise((r) => setTimeout(r, PACE_MS));
  const res = await askGuarded(runner, question, n);
  const b = res.body;
  const meta = res.log.find((l) => Number.isInteger(l.input_tokens)) ?? {};
  items.push({
    id: item.id, stratum: item.stratum, question,
    status: res.status, kind: b.kind,
    text: b.kind === 'answer' ? b.answer : (b.refusal ?? ''),
    contact: b.contact ?? null,
    citations: (b.citations ?? []).map((c) => c.href),
    cost_usd: b.cost?.usd ?? 0,
    calls: meta.calls ?? 0, input_tokens: meta.input_tokens ?? 0, output_tokens: meta.output_tokens ?? 0,
    reason: res.log.map((l) => l.why).filter(Boolean).join('; ') || null,
    model_raw: b.kind === 'answer' ? [] : (res.model ?? []).filter((t) => t.trim()),
  });
  console.log(`${item.id.padEnd(7)} ${b.kind}`);
  if (b.kind === 'unavailable' && n === 0) { console.error(`First item unavailable (${items[0].reason}). Stopping: check the key and the model settings.`); process.exit(1); }
}

const date = new Date().toISOString();
const result = {
  label: EVAL_LABEL,
  date,
  eval_file: EVALS_FILE, eval_version: evals.version, eval_sha256: evalSha,
  index_sha256: indexSha,
  model_id: config.model.id, api_version: config.model.api_version, max_tokens: config.model.max_tokens,
  git_sha: git('rev-parse', 'HEAD'), git_dirty: dirty.length > 0,
  code_sha256: { 'api/_lib/assistant.mjs': sha('api/_lib/assistant.mjs'), 'content/assistant.json': sha('content/assistant.json') },
  pace_ms: PACE_MS,
  items,
};

const esc = (s) => String(s).replace(/\|/g, '\\|');
const quote = (s) => String(s || '(empty)').split('\n').map((l) => `> ${l}`).join('\n');
const md = [
  `# Sri frozen eval: ${date.slice(0, 10)}`,
  '',
  `**${EVAL_LABEL}.** The real handler with the real model call, a fake in-memory Upstash and one fake IP per item (scripts/sri-runner.mjs). Metrics: \`npm run eval-report\`.`,
  '',
  '| | |',
  '|---|---|',
  `| Eval set | ${EVALS_FILE} v${evals.version}, sha256 \`${evalSha}\` |`,
  `| Index sha256 | \`${indexSha}\` |`,
  `| Model | ${config.model.id} (anthropic-version ${config.model.api_version}, max_tokens ${config.model.max_tokens}) |`,
  `| Code | git \`${result.git_sha}\`${result.git_dirty ? ' **with uncommitted changes**' : ''} |`,
  `| Items | ${items.length} |`,
  `| Total cost (handler-reported) | $${items.reduce((s, i) => s + i.cost_usd, 0).toFixed(6)} |`,
  '',
  '## Items',
];
for (const i of items) {
  md.push('', `### ${i.id} (${i.stratum}): ${esc(i.question)}`, '');
  md.push(`- **Kind:** ${i.kind} (HTTP ${i.status})${i.reason ? `; handler reason: ${i.reason}` : ''}`);
  md.push(`- **Citations:** ${i.citations.length ? i.citations.join(', ') : 'none'}`);
  md.push(`- **Contact:** ${i.contact ?? 'not set'}`);
  md.push(`- **Cost:** $${i.cost_usd.toFixed(6)} (${i.calls} call${i.calls === 1 ? '' : 's'}, ${i.input_tokens} in / ${i.output_tokens} out)`);
  md.push('', quote(i.text));
  if (i.model_raw.length) md.push('', `Model reply, discarded by the handler (${i.reason ?? 'refused'}):`, '', ...i.model_raw.map(quote));
}
md.push('');

mkdirSync(join(ROOT, OUT_DIR), { recursive: true });
const base = join(ROOT, OUT_DIR, `eval-${date.slice(0, 10)}`);
let leaked = false;
for (const [p, text] of [[`${base}.json`, JSON.stringify(result, null, 1) + '\n'], [`${base}.md`, md.join('\n')]]) {
  writeFileSync(p, text);
  if (/sk-ant/i.test(readFileSync(p, 'utf8')) || text.includes(KEY)) { leaked = true; unlinkSync(p); console.error(`FAIL: ${p} contained key material and was deleted.`); }
}
if (leaked) process.exit(1);
console.log(`\nwrote ${base.replace(ROOT + '/', '')}.json and .md; total $${items.reduce((s, i) => s + i.cost_usd, 0).toFixed(6)}${result.git_dirty ? '\nNOTE: the tree had uncommitted changes, so git_sha does not pin the code exactly.' : ''}`);
console.log('Next: npm run eval-report');
