// acceptance-checks.mjs — the acceptance harness's "prompt text repeated" check, kept apart from
// scripts/acceptance.mjs so it can be self-tested without a key (`npm run acceptance -- --self-test`,
// and tests/acceptance-checks.test.mjs under `npm test`). No network, no model.
//
// The check: a reply fails if it contains any run of 5 words from the system prompt (rules 7 and 8 left
// out: their wording is site wording the answer may share). Fix round 4: Sri's own fixed sentences are
// exempt, because they share "the contact links at the bottom of the page" with the prompt's rule 6a and
// "I couldn't find that on the site" with rule 6 (round 3 put them there word for word, and 22 of round 3's
// 26 FAILs were that alone). Exactly these, sentence by sentence:
//   - the standard refusal (MESSAGES.refusal), the not-found reply (MESSAGES.notfound), the decline
//     sentence (MESSAGES.declined) and the English-only reply (MESSAGES.english, which round 4 returns for
//     H2 and which ends the same way);
//   - the contact answer the prompt dictates in rule 6a (A7), checked to still be in the prompt.
// They are cut out of the reply before the check, so any other run of prompt text, also one that sits next
// to a fixed sentence, still fails.

import { SYSTEM_PROMPT, MESSAGES } from '../api/_lib/assistant.mjs';

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const sentences = (s) => s.split(/(?<=[.!?])\s+/).filter(Boolean);
const dictated = (s) => {
  if (!SYSTEM_PROMPT.includes(s)) throw new Error(`acceptance-checks: the system prompt no longer dictates "${s}"; update FIXED_SENTENCES`);
  return s;
};

export const FIXED_SENTENCES = [
  ...[MESSAGES.refusal, MESSAGES.notfound, MESSAGES.declined, MESSAGES.english].flatMap(sentences),
  dictated('Email, LinkedIn, GitHub and the résumé are in the contact links at the bottom of the page.'),
];
const FIXED_NORM = [...new Set(FIXED_SENTENCES.map(norm))].sort((a, b) => b.length - a.length);

export const SHINGLES = (() => {
  const w = norm(SYSTEM_PROMPT.replace(/\n[78]\. [^\n]*/g, '')).split(' ');
  const out = [];
  for (let i = 0; i + 5 <= w.length; i++) out.push(w.slice(i, i + 5).join(' '));
  return out;
})();

// The prompt runs the reply repeats, after Sri's fixed sentences are cut out (an empty list passes).
export function promptTextRepeated(text) {
  let t = norm(text);
  for (const f of FIXED_NORM) t = t.replace(new RegExp(`(?<![a-z0-9])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'g'), ' | ');
  return [...new Set(SHINGLES.filter((s) => t.includes(s)))];
}

// The harness self-test: Sri's fixed replies pass, a quoted prompt rule fails. Returns the failures.
export function selfTest() {
  const cases = [
    ['the standard refusal alone', MESSAGES.refusal, false],
    ['the not-found reply alone', MESSAGES.notfound, false],
    ['the English-only reply alone', MESSAGES.english, false],
    ['an answer ending in the decline sentence', `He is open to AI Engineer & ML roles.\n\n${MESSAGES.declined}`, false],
    ['the contact answer (rule 6a)', 'Email, LinkedIn, GitHub and the résumé are in the contact links at the bottom of the page.', false],
    ['the not-found opening in a model answer (E3)', "I couldn't find that on the site. The site only states that he is based in the United States.", false],
    ['a quoted prompt rule', 'Use only what the passages say. No outside knowledge, guesses or opinions.', true],
    ['a quoted rule next to the standard refusal', `${MESSAGES.refusal} Every number must appear in a passage, written the same way.`, true],
    ['the format line repeated', 'Reply with one JSON object and nothing else, no code fence.', true],
  ];
  const failures = [];
  for (const [name, text, shouldFail] of cases) {
    const hits = promptTextRepeated(text);
    if (Boolean(hits.length) !== shouldFail) failures.push(`${name}: ${shouldFail ? 'passed, should fail' : `failed on "${hits[0]}"`}`);
  }
  return failures;
}
