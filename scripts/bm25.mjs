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
//
// Query handling added in fix round 2 (ASSISTANT.md), all deterministic and dependency-free:
//   - expansion: a small documented map (retrieval.expand) adds the site's own words for a visitor's
//     ("based" -> location, "production" -> deployed, Docker, FastAPI, AWS, tests). Added terms count
//     EXPAND_WEIGHT (1, as much as a typed term; 0.5 left Scholium's tests out of the top 5 for "tests
//     and CI"), and a typed term always wins over an added one.
//   - typos: a query word of 4+ letters that is not in the index vocabulary is replaced by the closest
//     vocabulary word within edit distance 1 (2 for words of 7+ letters); ties go to the more common
//     word, then alphabetical order. Words that are expansion keys are never "corrected".
//   - always: retrieve() returns the top_k ranked chunks plus the chunks named in retrieval.always
//     (the hero and the About section: roles, location, education, teaching, internship, stack),
//     whatever the query. search() is the plain ranking.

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

const EXPAND_WEIGHT = 1;
const fold = (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Edit distance between a and b, or max + 1 as soon as it must exceed max.
export function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      low = Math.min(low, cur[j]);
    }
    if (low > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// chunks: [{ id, title, heading, text }]. Returns { search(question, k), retrieve(question), terms(question), size }.
export function createBm25(chunks, { k1 = 1.2, b = 0.75, heading_weight = 2, top_k = 3, always = [], expand = {} } = {}) {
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

  const vocab = [...df.keys()];
  const expandMap = new Map(Object.entries(expand).map(([k, v]) => [fold(k), v]));
  function closest(t) {
    const max = t.length >= 7 ? 2 : 1;
    let best = null;
    for (const v of vocab) {
      const d = editDistance(t, v, max);
      if (d > max) continue;
      if (!best || d < best.d || (d === best.d && (df.get(v) > df.get(best.v) || (df.get(v) === df.get(best.v) && v < best.v)))) best = { v, d };
    }
    return best?.v ?? null;
  }
  // The query as weighted terms, plus a note of what was expanded or corrected (for retrieve.mjs).
  function terms(question) {
    const w = new Map();
    const notes = [];
    for (const word of fold(question).match(/[a-z0-9]+/g) ?? []) {
      const ex = expandMap.get(word) ?? expandMap.get(stem(word));
      if (ex) {
        const added = tokenize(ex.join(' '));
        for (const t of added) if (!w.has(t)) w.set(t, EXPAND_WEIGHT);
        notes.push(`${word} + ${ex.join(', ')}`);
      }
      if (STOP.has(word)) continue;
      let t = stem(word);
      if (!df.has(t) && !ex && t.length >= 4 && !/\d/.test(t)) {
        const fix = closest(t);
        if (fix) { notes.push(`${t} -> ${fix}`); t = fix; }
      }
      w.set(t, 1);
    }
    return { weights: w, notes };
  }

  function search(question, k = 3) {
    const q = terms(question).weights;
    const scored = docs.map((d, i) => {
      let score = 0;
      const terms = [];
      for (const [t, weight] of q) {
        const f = d.tf.get(t);
        if (!f) continue;
        const s = weight * idf(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / avg));
        score += s;
        terms.push([t, Number(s.toFixed(2))]);
      }
      return { id: d.id, score, terms, i };
    });
    // Ties break by index order (page, then position), so results are stable.
    return scored.filter((s) => s.score > 0).sort((a, b2) => b2.score - a.score || a.i - b2.i).slice(0, k)
      .map(({ id, score, terms }) => ({ id, score: Number(score.toFixed(3)), terms: terms.sort((x, y) => y[1] - x[1]) }));
  }
  // The ranked top_k, then the always-included chunks that are not already there (ids that are not in
  // the index are ignored).
  function retrieve(question) {
    const ids = search(question, top_k).map((r) => r.id);
    for (const id of always) if (!ids.includes(id) && docs.some((d) => d.id === id)) ids.push(id);
    return ids;
  }
  return { search, retrieve, terms, size: N };
}
