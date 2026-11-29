// bm25.mjs — retrieval for the portfolio assistant (ASSISTANT.md A1). Plain JS, zero dependencies,
// importable by the A2 function and by scripts/retrieve.mjs.
//
// Why BM25 and no embeddings:
//   - The corpus is the site itself: 6 public pages, about 60 chunks. At that size an inverted
//     index is a few kilobytes and scoring every chunk takes well under a millisecond.
//   - The model is the assistant's only paid call (ASSISTANT.md rules). Embeddings would add a
//     second model to pin, pay for and call on every question, or a vector store to host.
//   - Visitors ask with the site's own words: project names (MedsGuard, DARE-Rec), metrics (MRR,
//     NDCG@10), fixture ids (S13, case_538). Exact term matching is what finds those; embeddings
//     are weakest on rare identifiers and numbers.
//   - It is deterministic and inspectable: scripts/retrieve.mjs prints why a chunk ranked, and
//     the eval set's retrieval score can be re-run offline, for free, without the model.
//   - Its weakness is paraphrase (a question with none of the page's words). The eval set
//     includes paraphrased questions so that cost is measured, not assumed.
//
// Scoring: Okapi BM25 with idf = ln(1 + (N - n + 0.5) / (n + 0.5)). A chunk's terms are its text,
// its heading repeated `heading_weight` times, and its page title once (so a project's name
// reaches every chunk of its case study). Tokens: NFKD-folded, lowercased [a-z0-9] runs, English
// stopwords dropped, plural -s/-es/-ies folded. k1, b and heading_weight come from
// content/assistant.json.

const STOP = new Set(('a an and are as at be been but by can could did do does for from had has have he her his how i if in ' +
  'into is it its me my no not of on or our she so than that the their them then there these they this to was we were what ' +
  'when where which who whom why will with would you your about does did done any all also just only very many much tell please s t').split(' '));

export function stem(w) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && /(sses|xes|ches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

export function tokenize(s) {
  return (String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((t) => !STOP.has(t)).map(stem);
}

// chunks: [{ id, title, heading, text }]. Returns { search(question, k) -> [{ id, score, terms }] }.
export function createBm25(chunks, { k1 = 1.2, b = 0.75, heading_weight = 2 } = {}) {
  const docs = chunks.map((c) => {
    const tokens = [...tokenize(c.title ?? ''), ...Array(heading_weight).fill(tokenize(c.heading ?? '')).flat(), ...tokenize(c.text)];
    const tf = new Map();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    return { id: c.id, len: tokens.length, tf };
  });
  const N = docs.length;
  const avg = docs.reduce((s, d) => s + d.len, 0) / (N || 1);
  const df = new Map();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = (t) => Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));

  function search(question, k = 3) {
    const q = [...new Set(tokenize(question))];
    const scored = docs.map((d, i) => {
      let score = 0;
      const terms = [];
      for (const t of q) {
        const f = d.tf.get(t);
        if (!f) continue;
        const s = idf(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / avg));
        score += s;
        terms.push([t, Number(s.toFixed(2))]);
      }
      return { id: d.id, score, terms, i };
    });
    // Ties break by index order (page, then position), so results are stable.
    return scored.filter((s) => s.score > 0).sort((a, b2) => b2.score - a.score || a.i - b2.i).slice(0, k)
      .map(({ id, score, terms }) => ({ id, score: Number(score.toFixed(3)), terms: terms.sort((x, y) => y[1] - x[1]) }));
  }
  return { search, size: N };
}
