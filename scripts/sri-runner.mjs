// sri-runner.mjs — the local runner shared by `npm run acceptance` (scripts/acceptance.mjs) and
// `npm run eval` (scripts/eval.mjs). It drives the REAL request handler (api/_lib/assistant.mjs) with
// the real bundled index (run `npm run build` first), content/assistant.json and the real Anthropic
// call; only Upstash is faked: an in-memory stand-in that answers the commands the handler sends
// (INCR, EXPIRE, INCRBY, DECRBY, single and /multi-exec) the way the REST API does. Each call to
// ask(question, n) comes from its own fake IP (10.0.x.y from n), so no per-IP limit fires.
//
// Key safety: the caller passes the key (both scripts read it from SRI_TEST_KEY only); it is handed to
// the handler under its own env name and never printed, logged or written here.
// Nothing here changes answer logic: the runner only calls the handler and reads its response, its log
// line (kind, reason, token counts and cost; never question or answer text) and the model's raw text.

import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { createAssistant } from '../api/_lib/assistant.mjs';

export const FAKE_KV = 'https://fake-upstash.test';

export function fakeUpstash() {
  const data = new Map();
  const run = (cmd) => {
    const [op, key, v] = cmd;
    const cur = data.get(key) ?? 0;
    if (op === 'INCR') { data.set(key, cur + 1); return cur + 1; }
    if (op === 'INCRBY') { data.set(key, cur + Number(v)); return cur + Number(v); }
    if (op === 'DECRBY') { data.set(key, cur - Number(v)); return cur - Number(v); }
    if (op === 'EXPIRE') return data.has(key) ? 1 : 0;
    throw new Error(`fake Upstash: unsupported command ${op}`);
  };
  const reply = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  return {
    data,
    fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).endsWith('/multi-exec')) return reply(body.map((c) => ({ result: run(c) })));
      return reply({ result: run(body) });
    },
  };
}

// The inputs the handler is built from, read the way api/ask.mjs reads them. indexSha is the sha256 of
// the index bytes, as the deployed function reports it in x-assistant-index-sha256.
export function loadInputs(root) {
  const config = JSON.parse(readFileSync(join(root, 'content/assistant.json'), 'utf8'));
  const indexPath = join(root, 'api/_assistant/index.json');
  if (!existsSync(indexPath)) throw new Error('api/_assistant/index.json is missing. Run npm run build first.');
  const bytes = readFileSync(indexPath);
  const index = JSON.parse(bytes.toString('utf8'));
  const indexSha = createHash('sha256').update(bytes).digest('hex');
  return { config, index, indexSha };
}

// createRunner({ key, config, index, indexSha }) -> { ask(question, n) -> { status, body, log, model } }
export function createRunner({ key, config, index, indexSha }) {
  const kv = fakeUpstash();
  const logs = [];
  const modelTexts = []; // what the model actually said, per call, so a refusal by the handler can be read
  const assistant = createAssistant({
    config,
    index,
    indexSha,
    env: { ASSISTANT_ENABLED: 'true', ANTHROPIC_API_KEY: key, KV_REST_API_URL: FAKE_KV, KV_REST_API_TOKEN: 'fake' },
    fetch: async (url, init) => {
      if (String(url).startsWith(FAKE_KV)) return kv.fetch(url, init);
      const res = await fetch(url, init);
      const text = await res.text(); // read once, hand the handler an equal Response
      try { const d = JSON.parse(text); modelTexts.push((d.content ?? []).map((b) => b.text ?? '').join('')); } catch { modelTexts.push('(unreadable reply)'); }
      return new Response(text, { status: res.status, headers: res.headers });
    },
    log: (e) => logs.push(e),
  });

  async function ask(question, n) {
    logs.length = 0;
    modelTexts.length = 0;
    const request = new Request('https://acceptance.test/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.${Math.floor(n / 250)}.${(n % 250) + 1}` },
      body: JSON.stringify({ question }),
    });
    const res = await assistant.handle(request);
    const body = await res.json();
    return { status: res.status, body, log: logs.slice(), model: modelTexts.slice() };
  }
  return { ask, kv };
}

// One question with a 60 s guard; a thrown error or the guard becomes an 'unavailable' result.
export async function askGuarded(runner, question, n) {
  try {
    return await Promise.race([runner.ask(question, n), new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('guard'), { name: 'QuestionTimeout' })), 60000).unref())]);
  } catch (e) {
    return { status: 0, body: { kind: 'unavailable', refusal: `harness error: ${e?.name ?? 'error'}${e?.name === 'QuestionTimeout' ? ' (no reply in 60 s)' : ''}`, citations: [], cost: { usd: 0 } }, log: [] };
  }
}
