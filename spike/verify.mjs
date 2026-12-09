// Verifies the v3 plan's Cypher on real data in @relate/relate-wasm 1.6.0 (Node, in memory).
// Usage: node verify.mjs [A|B]
import { readFileSync } from 'node:fs';
import { buildSeed } from './build_seed.mjs';
import { SEED, Q1, Q2, Q3, SET_CASE, FLIP } from './queries.mjs';

const W = new URL('../vendor/relate-wasm/', import.meta.url).pathname;
const { default: init, RelateDb } = await import(W + 'relate.js');
const { parseEnvelope } = await import(W + 'envelope.js');
await init({ module_or_path: readFileSync(W + 'relate_bg.wasm') });

const mode = process.argv[2] ?? 'A';
const run = (db, q, p = null, opts) => {
  const env = parseEnvelope(db.execute(q, p == null ? null : JSON.stringify(p), opts));
  if (env.error) throw new Error(env.error.split('\n')[0]);
  return env.rows;
};
const ms = (f) => { const t = performance.now(); const r = f(); return [r, performance.now() - t]; };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

const [seed, tBuild] = ms(() => buildSeed(mode));
console.log(`mode ${mode}: N_D=${seed.meta.N} phenotypes=${seed.phenotypes.length}
  is_a=${seed.is_a.length} has_phenotype=${seed.has_phenotype.length} excludes=${seed.excludes.length}
  genes=${seed.genes.length} caused_by=${seed.caused_by.length} zero_rows_dropped=${seed.meta.zeroRowsDropped}
  (etl ${tBuild.toFixed(0)} ms)`);

const db = new RelateDb(false, 'ontology', { maxTraversalDepth: 50 });
run(db, 'CALL db.ontology.set($d)', { d: readFileSync(new URL('./phenotrace.ontology.yaml', import.meta.url), 'utf8') });
const ap = run(db, 'CALL db.ontology.apply() YIELD constraintsCreated, skipped RETURN constraintsCreated, skipped')[0];
console.log(`ontology apply: constraintsCreated=${ap.constraintsCreated} skipped=${ap.skipped.length}`, ap.skipped.slice(0, 3));
run(db, 'CREATE FULLTEXT INDEX pheno_text IF NOT EXISTS FOR (p:Phenotype) ON EACH [p.label, p.synonyms]');

const [, tSeed] = ms(() => {
  db.begin();
  try {
    for (const k of ['phenotypes', 'is_a', 'diseases', 'has_phenotype', 'excludes', 'genes', 'caused_by']) {
      const rows = seed[k];
      for (let i = 0; i < rows.length; i += 5000) run(db, SEED[k], { rows: rows.slice(i, i + 5000) });
    }
    run(db, "CREATE (:SeedMeta {key: 'main', complete: true})");
    db.commit();
  } catch (e) { db.rollback(); throw e; }
});
console.log(`seed (one transaction, 5000-row batches): ${tSeed.toFixed(0)} ms`);

const P = { epsMiss: 0.01, epsExcl: 0.00001, gamma: 0.9, topK: 10, topGenes: 5 };
const score = (caseId) => run(db, Q2, { ...P, caseId }, { readOnly: true })[0];
const setCase = (caseId, obs, excl) => { for (const q of SET_CASE) run(db, q, { caseId, obs, excl }); };

// classify + fulltext
console.log('classify Q2:', JSON.parse(db.classify(Q2, JSON.stringify({ ...P, caseId: 'x' }))).queryType);
const [ft, tFt] = ms(() => run(db, `CALL db.index.fulltext.queryNodes('pheno_text', $q)
    YIELD node, score RETURN node.hpo_id AS id, node.label AS label LIMIT 3`, { q: 'seiz*' }, { readOnly: true }));
console.log(`fulltext 'seiz*' (${tFt.toFixed(1)} ms):`, ft.map((r) => `${r.id} ${r.label}`).join(' | '));

// Hallmark generalist case that the v2 ic>2.5 gate returned 0 rows for
setCase('hallmark', ['HP:0001250', 'HP:0001249', 'HP:0001263', 'HP:0001252'], []);
const [h, tH] = ms(() => score('hallmark'));
console.log(`hallmark case (${tH.toFixed(0)} ms): candidates=${h.candidates} top3=`, h.diseases.slice(0, 3).map((d) => `${d.id} ${d.name} ${d.score.toFixed(2)}`));

// Synthetic profiles from real annotations: 6 terms, half generalised one hop, 2 excluded terms the disease lacks.
const byDis = new Map();
for (const [c, hpo, f] of seed.has_phenotype) (byDis.get(c) ?? byDis.set(c, []).get(c)).push([hpo, f]);
const parent = new Map(seed.is_a.map(([s, o]) => [s, o]));
const info = new Map(seed.phenotypes.map((p) => [p[0], { depth: p[6], anc: new Set(p[8]) }]));
let s = 42;
const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const cands = [...byDis.entries()].filter(([, a]) => a.length >= 12).sort((a, b) => (a[0] < b[0] ? -1 : 1));
const lat = [], ranks = [];
for (let i = 0; i < 25; i++) {
  const [dis, ann] = cands[Math.floor(rnd() * cands.length)];
  const picked = [...ann].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 6).map(([h2]) => h2);
  const obs = picked.map((h2, j) => (j % 2 && parent.has(h2) && info.get(parent.get(h2)).depth > 2 ? parent.get(h2) : h2));
  const annAnc = new Set(ann.flatMap(([h2]) => [...info.get(h2).anc]));
  const excl = seed.phenotypes.filter((p) => p[6] === 3 && !annAnc.has(p[0])).map((p) => p[0]);
  const ex = [excl[Math.floor(rnd() * excl.length)], excl[Math.floor(rnd() * excl.length)]];
  setCase(`c${i}`, obs, ex);
  const [r, t] = ms(() => score(`c${i}`));
  lat.push(t);
  const rank = r.diseases.findIndex((d) => d.id === dis);
  ranks.push(rank < 0 ? '>10' : rank + 1);
}
console.log(`Q2 latency over 25 cases: p50=${pct(lat, 0.5).toFixed(0)} ms p95=${pct(lat, 0.95).toFixed(0)} ms max=${Math.max(...lat).toFixed(0)} ms`);
console.log('target rank per case (synthetic, sanity only):', ranks.join(','));

// Witness/score consistency and Q3
const r0 = score('c0');
const top = r0.diseases[0];
const recomputed = run(db, `MATCH (:Case {case_id:$c})-[:OBSERVED]->(o) WHERE NOT EXISTS
  { MATCH (:Case {case_id:$c})-[:OBSERVED]->(o2) WHERE o2 <> o AND o.hpo_id IN o2.anc }
  RETURN sum(log($e) + o.ic) AS b, count(o) AS n`, { c: 'c0', e: P.epsMiss })[0];
const sumW = top.witnesses.reduce((a, w) => a + w.delta, 0);
console.log(`replay check: baseline ${recomputed.b.toFixed(4)} + witness deltas
${sumW.toFixed(4)} + neg ${top.neg.toFixed(4)} = ${(recomputed.b + sumW + top.neg).toFixed(4)} vs score ${top.score.toFixed(4)}`);
const [paths, tQ3] = ms(() => run(db, Q3, { diseaseId: top.id, witnesses:
  top.witnesses.map(({ obs, matched, dir }) => ({ obs, matched, dir })) }, { readOnly: true }));
console.log(`Q3 (${tQ3.toFixed(1)} ms): ${paths.length} paths, e.g.`, paths.slice(0, 2));
console.log('genes:', r0.genes);

// Contradiction (Q1)
setCase('contra', ['HP:0011153'], ['HP:0001250']);
console.log('Q1 contradiction:', run(db, Q1, { caseId: 'contra' }, { readOnly: true }));

// Load-bearing what-if: flip one OBSERVED to EXCLUDED inside a transaction, same parameters, then roll back.
const c1 = 'c1';
const before = score(c1).diseases.slice(0, 3).map((d) => d.id);
const flipTerm = run(db, 'MATCH (:Case {case_id:$c})-[:OBSERVED]->(p) RETURN p.hpo_id AS h ORDER BY p.ic DESC LIMIT 1', { c: c1 })[0].h;
const counts = () => run(db, 'MATCH (:Case {case_id:$c})-[r]->() RETURN type(r) AS t, count(*) AS n ORDER BY t', { c: c1 });
const cBefore = JSON.stringify(counts());
db.begin();
let during;
try {
  run(db, FLIP, { caseId: c1, hpoId: flipTerm });
  during = score(c1).diseases.slice(0, 3).map((d) => d.id);
  console.log('in tx counts:', JSON.stringify(counts()));
} finally { db.rollback(); }
const after = score(c1).diseases.slice(0, 3).map((d) => d.id);
console.log(`what-if flip ${flipTerm}: before ${before} | in tx ${during} | after rollback ${after} | counts restored: ${JSON.stringify(counts()) === cBefore}`);

// Poisoned-transaction guard: a failing statement inside begin() must be followed by rollback().
db.begin();
try { run(db, 'MATCH (n) RETURN n.x / 0 AS boom, nope(1)'); } catch (e) { console.log('error inside tx:', e.message.slice(0, 60)); } finally { db.rollback(); }
console.log('after rollback, db usable:', run(db, 'RETURN 1 AS ok'));
console.log('wasm memory MiB:', (db.memoryUsage?.() ?? 'n/a'));
