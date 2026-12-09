// Benchmark runner for the main system: the shipped worker code over Relate WASM (plan §6.5 "Ours").
// node scripts/bench.ts <in.jsonl> <out.jsonl> [shard] [shards]
// in: {key, observed, excluded, gold, gold_genes}; out: {key, candidates, pess, opt, gene_rank, ms}
import { readFileSync, writeFileSync } from 'node:fs';
import { bootNode } from './nodeEngine.ts';

const [input, output, shardArg = '0', shardsArg = '1'] = process.argv.slice(2);
const shard = Number(shardArg);
const shards = Number(shardsArg);
const r9 = (x: number) => Math.round(x * 1e9) / 1e9;
type In = { key: string; observed: string[]; excluded: string[]; gold: string; gold_genes: string[] };

function ranks(scores: { id: string; score: number }[], gold: string): [number | null, number | null] {
  const g = scores.find((x) => x.id === gold);
  if (!g) return [null, null];
  const s = r9(g.score);
  const higher = scores.filter((x) => r9(x.score) > s).length;
  const ties = scores.filter((x) => r9(x.score) === s).length;
  return [higher + ties, higher + 1];
}

const cases = readFileSync(input, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as In)
  .filter((_, i) => i % shards === shard);
const { engine } = await bootNode();
const out: string[] = [];
for (const c of cases) {
  const id = 'bench';
  const t0 = performance.now();
  let full;
  try {
    engine.setCase(id, c.observed, c.excluded);
    full = engine.fullRank(id);
  } catch (e) {
    // pre-registered: an engine failure on a case counts as a miss
    out.push(JSON.stringify({ key: c.key, candidates: 0, pess: null, opt: null, gene_rank: null, ms: 0,
      error: e instanceof Error ? e.message : String(e) }));
    continue;
  }
  const ms = performance.now() - t0;
  const [pess, opt] = ranks(full.diseases, c.gold);
  const geneRanks = c.gold_genes
    .map((sym) => ranks(full.genes.map((x) => ({ id: x.symbol, score: x.score })), sym)[0])
    .filter((r): r is number => r !== null);
  out.push(JSON.stringify({ key: c.key, candidates: full.candidates, pess, opt,
    gene_rank: geneRanks.length ? Math.min(...geneRanks) : null, ms: Math.round(ms * 10) / 10 }));
}
writeFileSync(output, out.join('\n') + '\n');
