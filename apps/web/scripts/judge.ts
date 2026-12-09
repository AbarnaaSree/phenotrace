// judge.sh steps 2-6 in Node over the vendored WASM, using the code the browser ships. Prints PASS/FAIL lines.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bootNode, ROOT } from './nodeEngine.ts';
import { pessimistic } from '../src/worker/ranking.ts';
import { rows } from '../src/worker/relateClient.ts';

type Expected = { preset_id: string; target_id: string; target_rank: number; top3_tie_groups: string[][]; candidates: number };
type Preset = { preset_id: string; observed: string[]; excluded: string[]; target_id: string };
let failed = 0;
const line = (ok: boolean, what: string) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
};

const { engine, db, ms } = await bootNode();
const n = (q: string) => rows<{ n: number }>(db, q, null, { readOnly: true })[0].n;
line(n('MATCH (d:Disease) RETURN count(d) AS n') > 4000, `2 seed Mode A in Node: ${Math.round(ms)} ms, ${n('MATCH (d:Disease) RETURN count(d) AS n')} diseases`);
const onto = engine.ontology();
line(onto.constraintsCreated > 0, `3 ontology applied: ${onto.constraintsCreated} constraints, ${onto.skipped.length} skipped (descriptive)`);

const presets = JSON.parse(readFileSync(join(ROOT, 'apps/web/src/data/presets.json'), 'utf8')) as Preset[];
const expected = JSON.parse(readFileSync(join(ROOT, 'benchmark/fixtures/presets_expected.json'), 'utf8')) as Expected[];
for (const e of expected) {
  const p = presets.find((x) => x.preset_id === e.preset_id);
  if (!p) { line(false, `4 preset ${e.preset_id} missing`); continue; }
  engine.setCase('judge-' + p.preset_id, p.observed, p.excluded);
  const full = engine.fullRank('judge-' + p.preset_id);
  const { rank } = pessimistic(full.diseases.map((d) => d.score));
  const i = full.diseases.findIndex((d) => d.id === e.target_id);
  const r9 = (x: number) => Math.round(x * 1e9) / 1e9;
  const groups: string[][] = [];
  let last: number | null = null;
  for (const d of full.diseases.slice(0, 3)) {
    if (r9(d.score) !== last) groups.push([]);
    groups[groups.length - 1].push(d.id);
    last = r9(d.score);
  }
  const same = JSON.stringify(groups.map((g) => g.sort())) === JSON.stringify(e.top3_tie_groups);
  line(i >= 0 && rank[i] === e.target_rank && same,
    `4 preset ${e.preset_id}: target ${e.target_id} pessimistic rank ${i >= 0 ? rank[i] : 'none'} (expected ${e.target_rank}), top-3 tie groups ${same ? 'match' : 'differ'}`);
}

const p1 = presets[0];
const top = engine.rank('judge-' + p1.preset_id).diseases[0];
const ex = engine.explain('judge-' + p1.preset_id, top.id);
line(ex.replayOk, `5 replay ${top.id}: baseline ${ex.baseline.toFixed(4)} + ${ex.lanes.length} lanes + ${ex.penalties.length} penalties = ${ex.score.toFixed(4)}`);

const before = engine.whatIfBegin('judge-' + p1.preset_id);
engine.whatIfFlip(p1.observed[0], 'excluded');
const inside = engine.digest('judge-' + p1.preset_id);
const r = engine.whatIfDiscard();
line(r.identical && inside.rankingHash !== before.rankingHash,
  `6 what-if flip ${p1.observed[0]} -> ruled out changed the ranking (${before.rankingHash} -> ${inside.rankingHash}); rollback digest identical: ${r.identical}`);
process.exit(failed ? 1 : 0);
