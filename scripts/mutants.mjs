// mutants.mjs — mutation check for the assistant's guards (ASSISTANT.md A2). `npm run mutants`.
// Each mutant breaks one line of api/_lib/assistant.mjs the way a real bug would, writes the copy to
// .build/mutants/, and runs tests/assistant.test.mjs against it (ASSISTANT_CORE). A mutant must make
// the tests fail ("killed"); one that passes ("survived") means the tests don't guard that line,
// and this script exits 1. A find string that no longer matches the source also exits 1, so the
// mutants can't go stale silently. Zero dependencies; no network.

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CORE = join(ROOT, 'api/_lib/assistant.mjs');
const OUT = join(ROOT, '.build/mutants');
const TESTS = join(ROOT, 'tests/assistant.test.mjs');

const MUTANTS = [
  // the ceiling check
  ['ceiling: check removed', 'if (total > ceiling) {', 'if (false) {'],
  ['ceiling: > becomes >= (refuses a request that fits exactly)', 'if (total > ceiling) {', 'if (total >= ceiling) {'],
  ['ceiling: compares the total before this reservation', 'if (total > ceiling) {', 'if (total - reserve > ceiling) {'],
  ['ceiling: reserves nothing', 'const reserve = worstCaseNano(model);', 'const reserve = 0;'],
  ['ceiling: no rollback of a refused reservation', "try { int(await store.command(['DECRBY', spendKey, String(reserve)]), 'spend rollback'); }", 'try { }'],
  ['ceiling: a Redis error lets the request through', "log({ kind: 'unavailable', why: `reserve: ${e.message}` });\n      return refuse(503, 'unavailable', MESSAGES.unavailable);", "log({ kind: 'unavailable', why: `reserve: ${e.message}` });"],
  ['ceiling: a malformed total is accepted', "const total = int(r[0], 'spend total');", 'const total = Number(r[0]) || 0;'],
  // the number check
  ['numbers: check removed', 'if (bad.length) return { refuse:', 'if (false) return { refuse:'],
  ['numbers: every number allowed', 'const bad = facts ? unsupportedNumbers(kept, facts, numberChunks) : [];', 'const bad = [];'],
  ['numbers: audit-only numbers allowed without "retracted"', "const retractedOk = /\\bretract/i.test(body);", 'const retractedOk = true;'],
  ['numbers: a rounded or truncated number accepted (0.87 for 0.874)', 'return numbersIn(body).filter((n) => !allowed.has(n) &&', 'return numbersIn(body).filter((n) => ![...allowed].some((a) => a.startsWith(n)) &&'],
  ['numbers: excerpts not retrieved also count', '{ facts: index.facts, numberChunks: chunks }', '{ facts: index.facts, numberChunks: index.chunks }'],
  // neighbours, for good measure
  ['closed: any value opens it', "if (env.ASSISTANT_ENABLED !== 'true')", 'if (!env.ASSISTANT_ENABLED)'],
  ['status: any value reports open', "{ open: env.ASSISTANT_ENABLED === 'true' }", '{ open: !!env.ASSISTANT_ENABLED }'],
  ['status: not cacheable', "{ 'cache-control': STATUS_CACHE }", "{ 'cache-control': 'no-store' }"],
  ['limits: per-minute check removed', 'if (perMinute > config.rate_limit.per_ip_per_minute) {', 'if (false) {'],
  ['citations: an unretrieved citation accepted', "for (const c of cited) if (!chunksById.has(c)) return { refuse: 'a citation that was not retrieved' };", ''],
  ['mixed: a declined part loses its contact link', "...(showDecline || /contact links/i.test(body) ? { contact: CONTACT } : {})", ''],
  ['mixed: the pay check is skipped', "if (PAY.test(kept)) return { refuse: 'salary or pay' };", ''],
  ['check order: the pay check moved back before the cuts', '  const citedChunks = cited.map((id) => chunksById.get(id));\n  let cut = 0;', "  if (PAY.test(body)) return { refuse: 'salary or pay' };\n  const citedChunks = cited.map((id) => chunksById.get(id));\n  let cut = 0;"],
  ['check order: the pay check judges the uncut answer', "if (PAY.test(kept)) return { refuse: 'salary or pay' };", "if (PAY.test(body)) return { refuse: 'salary or pay' };"],
  ['pay: a figure like "$120k" not pay', "'\\\\$\\\\s?\\\\d[\\\\d,.]*\\\\s?[kKmM]\\\\b',", ''],
  ['pay: declined-topic pointer sentences kept', "if (declined && (ABSENCE_CLAIM.test(sentence) || POINTER.test(sentence)) && declineRelevant(r.declined, sentence)) { cut += 1; return false; }", ''],
  ['mixed: the location check is skipped', "if (leaks(kept, ['email', 'phone', 'location']).length)", 'if (false)'],
  ['voice: banned words allowed in answers', "if (BANNED_WORDS.some((re) => re.test(kept))) return { refuse: 'a banned word' };", ''],
  // fix round 5: the absence rule cuts sentences, matches only claims about the site's coverage, checks support per claim
  ['absence: the whole-answer drop restored (any cut sentence refuses the answer)', 'if (cut && !hasCitedFact(text, citedChunks))', 'if (cut)'],
  ['absence: coverage-verb matching removed (any negation is an absence claim)', 'export const ABSENCE_CLAIM = new RegExp([', 'export const ABSENCE_CLAIM = /\\bno\\b|\\bnot\\b|n\'t\\b|\\bnever\\b/i; void ['],
  ['absence: any verb after "the site does not"', '(?:${COVERAGE_VERBS})s?\\\\b`,', '\\\\w+\\\\b`,'],
  ['absence: the support test removed (every absence claim is cut)', 'if (ABSENCE_CLAIM.test(sentence) && !absenceSupported(sentence, citedChunks))', 'if (ABSENCE_CLAIM.test(sentence))'],
  ['absence: the rule skipped (an unsupported absence claim stands)', 'if (ABSENCE_CLAIM.test(sentence) && !absenceSupported(sentence, citedChunks))', 'if (false)'],
  ['absence: support not per claim (any cited absence wording supports any claim)', 'ABSENCE_IN_TEXT.test(cs) && [...factWords(cs)].some((t) => w.has(t))', 'ABSENCE_IN_TEXT.test(cs)'],
  ['absence: "scored by HackerRank" not a support wording', '|\\bscored by HackerRank\\b', ''],
  ['absence: no cited fact left still answers', 'if (cut && !hasCitedFact(text, citedChunks))', 'if (cut && !text)'],
  ['voice: internal-voice sentences kept', 'if (INTERNAL_VOICE.test(sentence)) { cut += 1; return false; }', ''],
  ['declined: "none" counts as a declined part', 'const declined = !/^(?:|none|null|nothing|n\\/a|no|false)\\.?$/i.test((r.declined ?? \'\').trim());', "const declined = (r.declined ?? '').trim() !== '';"],
  ['retry: no retry after a bad reply', 'while (calls < 2 && !parsed) {', 'while (calls < 1 && !parsed) {'],
  ['retry: the retry limit is removed (a third call)', 'while (calls < 2 && !parsed) {', 'while (calls < 3 && !parsed) {'],
  ['retry: the reservation covers one call only', '(model.calls_per_request ?? 1) *', '1 *'],
  ['format: a wrong key set is accepted', "if (Object.keys(o).sort().join() !== 'answer,cited,declined') return { ok: false, why: 'wrong keys' };", ''],
  ['injection: excerpt text not escaped', "${esc(c.text)}", '${c.text}'],
  // fix round 4: the language gate
  ['language: gate removed (non-English reaches the model)', 'if (lang) {', 'if (false) {'],
  ['language: the ¿/¡ rule removed', "if (/[¿¡]/.test(q)) return 'inverted question or exclamation mark';", ''],
  ['language: the non-Latin script rule removed', "if (!english && /(?=\\p{L})\\P{Script=Latin}/u.test(q)) return 'non-Latin script with no English word';", ''],
  ['language: the stopword rule removed', 'if (counted >= 3 && english / counted < 0.2)', 'if (false)'],
  ['language: 20% exactly also blocked', 'english / counted < 0.2)', 'english / counted <= 0.2)'],
  ['language: the 3-word minimum removed', 'if (counted >= 3 &&', 'if (counted >= 1 &&'],
  ['language: site words counted against English', 'EN_STOP.has(w) || !siteWords.has(w)', 'true'],
  // the NG gloss
  ['NG: gloss not added', 'const body = explainNg(checked.body);', 'const body = checked.body;'],
  ['NG: fires inside other words', '(?<![\\p{L}\\p{N}])NG(?![\\p{L}\\p{N}])', 'NG'],
  ['NG: added even when already explained', "if (/\\bno[- ]good\\b/i.test(text)) return text;", ''],
  // the decline sentence
  ['decline: shown for any declined part (B12)', 'const showDecline = checked.declined && declineRelevant(parsed.declined, question);', 'const showDecline = checked.declined;'],
  ['decline: the sensitive-topic match removed (D3 loses its pointer)', 'return DECLINE_TOPICS.some(', 'return false && DECLINE_TOPICS.some('],
  ['decline: numbers count as content words', "tokenize(s).filter((t) => /[a-z]/.test(t))", 'tokenize(s)'],
];

const src = readFileSync(CORE, 'utf8');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
// The copy lives in .build/, so its relative imports point back into the repo by absolute URL.
const rebase = (s) => s.replace(/from '\.\.\/\.\.\/scripts\//g, `from '${pathToFileURL(join(ROOT, 'scripts')).href}/`);

const run = (core) => spawnSync(process.execPath, ['--test', TESTS], { env: { ...process.env, ASSISTANT_CORE: core }, encoding: 'utf8' });
const base = join(OUT, 'unmutated.mjs');
writeFileSync(base, rebase(src));
if (run(base).status !== 0) { console.error('mutants: the tests fail on the unmutated copy; fix them first'); process.exit(1); }

let survived = 0;
let stale = 0;
MUTANTS.forEach(([name, find, replace], i) => {
  const at = src.indexOf(find);
  if (at < 0 || src.indexOf(find, at + 1) >= 0) { stale++; console.log(`  STALE     ${name} (find string ${at < 0 ? 'not found' : 'not unique'})`); return; }
  const file = join(OUT, `mutant-${String(i + 1).padStart(2, '0')}.mjs`);
  writeFileSync(file, rebase(src.slice(0, at) + replace + src.slice(at + find.length)));
  const r = run(file);
  const killed = r.status !== 0;
  if (!killed) survived++;
  const fails = (r.stdout.match(/^ℹ fail (\d+)/m) || [])[1];
  console.log(`  ${killed ? 'killed  ' : 'SURVIVED'}  ${name}${killed && fails ? `  (${fails} test${fails === '1' ? '' : 's'} failed)` : ''}`);
});
rmSync(OUT, { recursive: true, force: true });
console.log(`mutants: ${MUTANTS.length - survived - stale} of ${MUTANTS.length} killed${survived ? `, ${survived} survived` : ''}${stale ? `, ${stale} stale` : ''}`);
process.exit(survived || stale ? 1 : 0);
