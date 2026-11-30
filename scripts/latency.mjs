// latency.mjs — npm run latency -- --url <preview> (ASSISTANT.md A4): wall time of POST /api/ask on a
// deployed preview. Single user, preview deployment, not load.
//
//   npm run latency -- --url https://<preview>.vercel.app   -> evals/assistant/latency-<UTC date>.json
//
// Ten fixed answerable questions from the acceptance list (docs/redesign/ASSISTANT_ACCEPTANCE.md), none of
// them a frozen-eval item or a chip, sent one every 15 s (4 a minute, inside the 6-a-minute per-IP limit).
// Wall time per request: from just before fetch() to the end of reading the body, in ms. The file also keeps
// each reply's HTTP status, kind and the deployment's x-assistant-index-sha256; no answer text.
// Every reply must be HTTP 200, kind "answer", with at least one citation: the run stops at the first one
// that isn't (closed, refused, limited, failed), exits 1 and writes nothing, so no fast fake timing is kept.
// eval-report computes median and p95 (nearest rank: with n = 10 it is the slowest request).
//
// No key is read: the preview's own function calls the model with the preview's key and spends from its
// own daily ceiling (about 10 x the settled cost of one answer).
//
// It stops before the first question if GET /api/ask is not the assistant's JSON status: in particular if
// the preview sits behind Vercel Authentication (a 401/403 or a redirect to a Vercel login). It does not
// work around that. It stops too if the status says the assistant is closed (ASSISTANT_ENABLED).

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVALS_FILE } from './assistant-index.mjs';
import { LATENCY_LABEL, LATENCY_N, OUT_DIR, latencyStats, latencyErrors } from './eval-metrics.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PACE_MS = 15000;
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };

// The ten questions, by acceptance id. Checked below against the acceptance list (same id, same text)
// and against the frozen eval set and the chips (none may be one of them).
export const QUESTIONS = [
  ['A1', 'Who is Srikanth?'],
  ['A3', 'Where is he based?'],
  ['A6', 'What was his GPA?'],
  ['A8', 'Has he taught?'],
  ['A9', 'What internships has he done?'],
  ['A10', "What's his tech stack?"],
  ['B3', 'Is the rebuilt Scholium better than v2.1?'],
  ['B7', 'Can a photo with hidden instructions fool the claims reviewer?'],
  ['B16', 'How does the deletion agent avoid inventing steps?'],
  ['B21', 'What has he written?'],
];

export function questionErrors(root = ROOT) {
  const doc = readFileSync(join(root, 'docs/redesign/ASSISTANT_ACCEPTANCE.md'), 'utf8');
  const evalQs = new Set(JSON.parse(readFileSync(join(root, EVALS_FILE), 'utf8')).items.map((i) => i.question.trim().toLowerCase()));
  const chipQs = new Set(JSON.parse(readFileSync(join(root, 'content/assistant.json'), 'utf8')).ui.chips.map((c) => c.question.trim().toLowerCase()));
  const errors = [];
  if (QUESTIONS.length !== LATENCY_N) errors.push(`${QUESTIONS.length} questions; the latency file must hold ${LATENCY_N}`);
  for (const [id, q] of QUESTIONS) {
    const row = doc.split('\n').find((l) => l.startsWith(`| ${id} |`));
    const text = row?.split('|')[2]?.trim();
    if (text !== q) errors.push(`${id}: not "${q}" in ASSISTANT_ACCEPTANCE.md (found ${JSON.stringify(text)})`);
    if (evalQs.has(q.toLowerCase())) errors.push(`${id}: is a frozen eval question`);
    if (chipQs.has(q.toLowerCase())) errors.push(`${id}: is a chip question`);
  }
  return errors;
}

async function main() {
  const url = arg('--url');
  if (!url) { console.error('Usage: npm run latency -- --url https://<preview>'); process.exit(1); }
  let origin;
  try { origin = new URL(url).origin; } catch { console.error(`Not a URL: ${url}`); process.exit(1); }
  const qErrors = questionErrors();
  if (qErrors.length) { console.error(`latency questions:\n  ${qErrors.join('\n  ')}`); process.exit(1); }
  const endpoint = `${origin}/api/ask`;

  // 1. the status, with redirects not followed, so a login wall shows as what it is
  let status;
  try { status = await fetch(endpoint, { redirect: 'manual' }); } catch (e) { console.error(`GET ${endpoint} failed: ${e?.cause?.code ?? e.message}`); process.exit(1); }
  const location = status.headers.get('location') ?? '';
  const statusText = await status.text();
  if ([401, 403].includes(status.status) || (status.status >= 300 && status.status < 400) || /vercel\.com\/(?:login|sso)|_vercel_sso|Vercel Authentication/i.test(location + statusText)) {
    console.error(`STOP: ${endpoint} answered HTTP ${status.status}${location ? ` (redirect to ${new URL(location, origin).host})` : ''}. The preview looks protected by Vercel Authentication. Not working around it: tell Claude, or run against a deployment that serves /api/ask without a login.`);
    process.exit(2);
  }
  let open;
  try { open = JSON.parse(statusText).open; } catch { /* below */ }
  if (status.status !== 200 || typeof open !== 'boolean') { console.error(`STOP: GET ${endpoint} is not the assistant's status (HTTP ${status.status}, ${statusText.slice(0, 80).replace(/\s+/g, ' ')}...).`); process.exit(2); }
  if (!open) { console.error(`STOP: the assistant is closed on ${origin} (GET /api/ask says {"open": false}; ASSISTANT_ENABLED is not "true" there).`); process.exit(2); }

  // 2. ten questions, one every 15 s
  const localSha = (() => { try { return createHash('sha256').update(readFileSync(join(ROOT, 'api/_assistant/index.json'))).digest('hex'); } catch { return null; } })();
  const requests = [];
  console.log(`${QUESTIONS.length} questions to ${endpoint}, one per ${PACE_MS / 1000} s. ${LATENCY_LABEL}.`);
  for (const [i, [id, question]] of QUESTIONS.entries()) {
    if (i) await new Promise((r) => setTimeout(r, PACE_MS));
    const t0 = performance.now();
    let row;
    try {
      const res = await fetch(endpoint, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ question }) });
      const text = await res.text();
      const ms = Math.round(performance.now() - t0);
      let body = {};
      try { body = JSON.parse(text); } catch { /* kind stays unknown */ }
      row = { id, question, status: res.status, kind: body.kind ?? 'not JSON', ms, citations: (body.citations ?? []).length, cost_usd: body.cost?.usd ?? null, index_sha256: res.headers.get('x-assistant-index-sha256') };
    } catch (e) {
      row = { id, question, status: 0, kind: `fetch failed (${e?.cause?.code ?? e?.name ?? 'error'})`, ms: null, citations: 0, cost_usd: null, index_sha256: null };
    }
    requests.push(row);
    console.log(`${id.padEnd(4)} ${String(row.status).padEnd(4)} ${String(row.kind).padEnd(10)} ${row.ms === null ? '-' : `${row.ms} ms`}`);
    if (i === 0 && [401, 403].includes(row.status)) { console.error('STOP: the first POST was refused (HTTP ' + row.status + '). Not working around it.'); process.exit(2); }
    // Answers only: a closed, refused, rate-limited or failed reply skips retrieval and the model, so its
    // timing is fast and fake. Stop at the first one (no further spend) and write nothing.
    const bad = latencyErrors({ requests: [row] }).filter((e) => !/requests, not/.test(e));
    if (bad.length) { console.error(`FAIL: ${bad.join('; ')}. Every reply must be kind "answer" with at least one citation. Nothing written.`); process.exit(1); }
  }

  const date = new Date().toISOString();
  const shas = [...new Set(requests.map((r) => r.index_sha256).filter(Boolean))];
  const out = { label: LATENCY_LABEL, date, origin, endpoint: '/api/ask', pace_ms: PACE_MS, method: 'wall time from just before fetch() to the end of reading the body, ms; one request at a time', local_index_sha256: localSha, deployed_index_sha256: shas.length === 1 ? shas[0] : shas, requests };
  const errs = latencyErrors(out);
  if (errs.length) { console.error(`FAIL: ${errs.join('; ')}. Nothing written.`); process.exit(1); }
  mkdirSync(join(ROOT, OUT_DIR), { recursive: true });
  const file = join(ROOT, OUT_DIR, `latency-${date.slice(0, 10)}.json`);
  writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
  const s = latencyStats(out);
  console.log(`\nwrote ${file.replace(ROOT + '/', '')}: n ${s.n}, median ${s.median_s?.toFixed(2)} s, p95 ${s.p95_s?.toFixed(2)} s (${LATENCY_LABEL}).`);
  if (localSha && shas.length === 1 && shas[0] !== localSha) console.log(`NOTE: the preview's index sha256 ${shas[0].slice(0, 12)}… differs from the local build's ${localSha.slice(0, 12)}…: the preview serves other site content.`);
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? "")) await main();
