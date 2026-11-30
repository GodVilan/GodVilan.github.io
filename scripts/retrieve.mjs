// retrieve.mjs — check the assistant's retrieval without the model (ASSISTANT.md A1).
//
//   npm run retrieve -- "How many tests does Scholium have?"   top 3 anchors, scores, matched terms
//   npm run retrieve -- --evals                                 every answerable eval item: is a gold
//                                                               anchor in the top 3? prints "x of n"
//   K=5 npm run retrieve -- ...                                 another cut-off
//
// Reads api/_assistant/index.json (run `npm run build` first) and the BM25 settings in
// content/assistant.json. No network, no model, no cost.

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBm25 } from './bm25.mjs';
import { INDEX_FILE, EVALS_FILE, evalErrors } from './assistant-index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const K = Number(process.env.K) || 3; // the eval and chip checks use 3; the assistant uses retrieval.top_k plus retrieval.always (npm run retrieve -- --assistant "...")
if (!existsSync(join(ROOT, INDEX_FILE))) { console.error(`retrieve: ${INDEX_FILE} not found. Run \`npm run build\` first.`); process.exit(1); }
const index = JSON.parse(readFileSync(join(ROOT, INDEX_FILE), 'utf8'));
const config = JSON.parse(readFileSync(join(ROOT, 'content', 'assistant.json'), 'utf8')).retrieval;
const bm25 = createBm25(index.chunks, config);
const heading = Object.fromEntries(index.chunks.map((c) => [c.id, c.heading]));

const args = process.argv.slice(2);
if (args[0] === '--evals') {
  const facts = JSON.parse(readFileSync(join(ROOT, 'content', 'facts.json'), 'utf8')).facts;
  const evals = JSON.parse(readFileSync(join(ROOT, EVALS_FILE), 'utf8'));
  const bad = evalErrors(evals, index, facts);
  if (bad.length) { console.error(`retrieve: ${EVALS_FILE} is invalid:`); for (const e of bad) console.error(`  ✗ ${e}`); process.exit(1); }
  const items = evals.items.filter((it) => it.stratum === 'answerable');
  // Scored twice: against the hand-picked anchors alone, and against the full gold (hand + derived).
  let hand = 0;
  let full = 0;
  for (const it of items) {
    const top = bm25.search(it.question, K).map((r) => r.id);
    const rank = top.findIndex((id) => it.gold.anchors.includes(id));
    const rankHand = top.findIndex((id) => (it.gold.anchors_hand ?? it.gold.anchors).includes(id));
    if (rank >= 0) full++;
    if (rankHand >= 0) hand++;
    const tag = rank < 0 ? 'miss ' : rankHand < 0 ? `hit@${rank + 1} (derived only)` : `hit@${rank + 1}`;
    console.log(`${tag}  ${it.id}  ${it.question}`);
    if (rank < 0) console.log(`        gold ${it.gold.anchors.join(', ')}\n        got  ${top.join(', ') || '(nothing)'}`);
  }
  console.log(`\nretrieval (BM25, ${bm25.size} chunks, top ${K}): ${hand} of ${items.length} with hand-picked gold; ${full} of ${items.length} with derived gold`);
} else if (args.length) {
  const assistant = args[0] === '--assistant';
  const q = args.slice(assistant ? 1 : 0).join(' ');
  const cut = assistant ? config.top_k : K;
  const res = bm25.search(q, cut);
  const { notes } = bm25.terms(q);
  console.log(`"${q}"  (top ${cut} of ${bm25.size} chunks)${notes.length ? `  [${notes.join('; ')}]` : ''}`);
  if (assistant) {
    const sent = bm25.retrieve(q);
    console.log(`  sent to the model (${sent.length}): ${sent.join(', ')}`);
  }
  if (!res.length) console.log('  no chunk shares a term with the question');
  res.forEach((r, i) => console.log(`  ${i + 1}. ${r.id.padEnd(50)} ${r.score.toFixed(2).padStart(6)}  ${heading[r.id]}\n     ${r.terms.map(([t, s]) => `${t} ${s}`).join(', ')}`));
} else {
  console.error('usage: npm run retrieve -- "a question"   |   npm run retrieve -- --evals');
  process.exit(1);
}
