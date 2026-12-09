// make parity: Relate WASM (the shipped worker code) vs benchmark/oracle.py on plan §4.3 cases.
// Input: data/build/parity_cases.json from benchmark/parity_cases.py. Exit 1 on any mismatch.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { bootNode, ROOT } from './nodeEngine.ts';
import { pessimistic } from '../src/worker/ranking.ts';

type W = { obs: string; matched: string; dir: string; q: number; delta: number; hops: number };
type R = { id: string; score: number; neg: number; rank: number; tie_size: number; witnesses: W[] };
type Case = { name: string; target?: string; observed: string[]; excluded: string[];
  expect: { contradictions?: { observed_id: string; excluded_id: string }[]; candidates?: number; baseline?: number;
    genes?: { symbol: string; score: number; via: string }[]; ranked?: R[] } };

const TOL = 1e-9;
const round9 = (x: number) => Math.round(x * 1e9) / 1e9;
const groups = (xs: { id: string; score: number }[]) => {
  const m = new Map<number, string[]>();
  for (const x of xs.slice(0, 10)) m.set(round9(x.score), [...(m.get(round9(x.score)) ?? []), x.id]);
  return JSON.stringify([...m.entries()].sort((a, b) => b[0] - a[0]).map(([, v]) => v.sort()));
};

const cases = JSON.parse(readFileSync(join(ROOT, 'data/build/parity_cases.json'), 'utf8')) as Case[];
const { engine, ms } = await bootNode();
const fails: string[] = [];
const lat: number[] = [];
let witnessesChecked = 0;
for (const c of cases) {
  const id = 'parity-' + c.name;
  const bad = (m: string) => fails.push(`${c.name}: ${m}`);
  engine.setCase(id, c.observed, c.excluded);
  const contra = engine.contradictions(id);
  if (c.expect.contradictions) {
    const a = contra.map((x) => x.observed_id + '>' + x.excluded_id).sort().join();
    const b = c.expect.contradictions.map((x) => x.observed_id + '>' + x.excluded_id).sort().join();
    if (a !== b) bad(`contradictions ${a} != ${b}`);
    continue;
  }
  if (contra.length) { bad('unexpected contradictions'); continue; }
  const t0 = performance.now();
  const full = engine.fullRank(id);
  lat.push(performance.now() - t0);
  const exp = c.expect.ranked ?? [];
  if (full.candidates !== c.expect.candidates) bad(`candidates ${full.candidates} != ${c.expect.candidates}`);
  if (exp.length && Math.abs(engine.baseline(id) - (c.expect.baseline ?? 0)) > TOL) bad('baseline');
  const got = new Map(full.diseases.map((d) => [d.id, d]));
  for (const e of exp) {
    const g = got.get(e.id);
    if (!g) { bad(`missing ${e.id}`); break; }
    if (Math.abs(g.score - e.score) > TOL) { bad(`score ${e.id} ${g.score} != ${e.score}`); break; }
    if (Math.abs(g.neg - e.neg) > TOL) { bad(`neg ${e.id}`); break; }
    const gw = new Map(g.witnesses.map((w) => [w.obs, w]));
    for (const w of e.witnesses) {
      const x = gw.get(w.obs);
      witnessesChecked++;
      if (!x || x.matched !== w.matched || x.dir !== w.dir || x.hops !== w.hops || Math.abs(x.delta - w.delta) > TOL) {
        bad(`witness ${e.id}/${w.obs}: ${JSON.stringify(x)} != ${JSON.stringify(w)}`); break;
      }
    }
  }
  const order = (xs: { id: string }[]) => xs.slice(0, 10).map((x) => x.id).join();
  if (order(full.diseases) !== order(exp)) bad(`top-10 order ${order(full.diseases)} != ${order(exp)}`);
  if (groups(full.diseases) !== groups(exp)) bad(`tie groups ${groups(full.diseases)} != ${groups(exp)}`);
  const { rank } = pessimistic(full.diseases.map((d) => d.score));
  if (c.target) {
    const i = full.diseases.findIndex((d) => d.id === c.target);
    const e = exp.find((d) => d.id === c.target);
    if ((i < 0) !== !e || (e && rank[i] !== e.rank)) bad(`target rank ${i < 0 ? 'none' : rank[i]} != ${e?.rank}`);
  }
  const top = full.genes.slice(0, 5).map((x) => x.symbol).join();
  if (top !== (c.expect.genes ?? []).map((x) => x.symbol).join()) bad(`genes ${top}`);
  // replay on the top 3 through the Why path (plan §4.3 replay assertion)
  for (const d of full.diseases.slice(0, 3)) if (!engine.explain(id, d.id).replayOk) bad(`replay ${d.id}`);
}
lat.sort((a, b) => a - b);
const pct = (p: number) => Math.round(lat[Math.min(lat.length - 1, Math.floor(p * lat.length))]);
const receipt = { cases: cases.length, failures: fails.length, witnessesChecked, bootMs: Math.round(ms),
  rankAllCandidates: { n: lat.length, p50: pct(0.5), p95: pct(0.95), max: Math.round(lat[lat.length - 1] ?? 0) },
  runtime: `node ${process.version}`, note: 'Node, in-memory, full Query 2 with topK = all candidates' };
mkdirSync(join(ROOT, 'data/build'), { recursive: true });
writeFileSync(join(ROOT, 'data/build/parity_receipt.json'), JSON.stringify(receipt, null, 1) + '\n');
console.log(JSON.stringify(receipt));
for (const f of fails.slice(0, 20)) console.error('FAIL', f);
process.exit(fails.length ? 1 : 0);
