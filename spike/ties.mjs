import { readFileSync } from 'node:fs';
const H = new URL('./', import.meta.url).pathname;
const { buildSeed } = await import(H + 'build_seed.mjs');
const { SEED, Q2, SET_CASE } = await import(H + 'queries.mjs');
const W = new URL('../vendor/relate-wasm/', import.meta.url).pathname;
const { default: init, RelateDb } = await import(W + 'relate.js');
const { parseEnvelope } = await import(W + 'envelope.js');
await init({ module_or_path: readFileSync(W + 'relate_bg.wasm') });
const run = (db, q, p = null, o) => { const e = parseEnvelope(db.execute(q, p == null ? null : JSON.stringify(p), o)); if (e.error) throw new Error(e.error); return e.rows; };
const seed = buildSeed('A');
const db = new RelateDb(false, 'ontology', { maxTraversalDepth: 50 });
run(db, 'CALL db.ontology.set($d)', { d: readFileSync(H + 'phenotrace.ontology.yaml', 'utf8') }); run(db, 'CALL db.ontology.apply()');
db.begin(); for (const k of ['phenotypes','is_a','diseases','has_phenotype','excludes','genes','caused_by']) for (let i=0;i<seed[k].length;i+=5000)
  run(db, SEED[k], { rows: seed[k].slice(i,i+5000) }); run(db, "CREATE (:SeedMeta {key: 'main', complete: true})"); db.commit();
const P = { epsMiss: 0.01, epsExcl: 1e-5, gamma: 0.9, topK: 3000, topGenes: 5 };
for (const [id, obs] of [['hallmark', ['HP:0001250','HP:0001249','HP:0001263','HP:0001252']], ['vague', ['HP:0000707','HP:0000924','HP:0000478']]]) {
  for (const q of SET_CASE) run(db, q, { caseId: id, obs, excl: [] });
  const r = run(db, Q2, { ...P, caseId: id }, { readOnly: true })[0];
  const sc = r.diseases.map(d => d.score.toFixed(9));
  const c = new Map(); sc.forEach(s => c.set(s, (c.get(s) ?? 0) + 1));
  const top10 = sc.slice(0, 10); const tiedTop = new Set(top10).size;
  console.log(`${id}: candidates=${r.candidates} distinct scores in top10=${tiedTop}; largest tie group=${Math.max(...c.values())}; size of tie group containing rank 10 = ${c.get(sc[9])}`);
}
