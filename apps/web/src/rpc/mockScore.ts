// TEMPORARY scoring for the mock worker. A toy stand-in with the same output shapes
// as the real engine; the numbers mean nothing.
import type { ExplainLane, Explanation, RankResult, RankedDisease, GeneHit, Witness } from '@contracts/worker-rpc';
import { MOCK_DISEASES, MOCK_TERMS, hpoId, orphaId, type MockDisease } from './mockData';

export const BASELINE = -2;
const EPS_MISS = 0.02;
const HOP_DECAY = 0.85;
const EXCLUDE_DELTA = -1.5;
const round9 = (x: number): number => Math.round(x * 1e9) / 1e9;

const parentOf = new Map(MOCK_TERMS.map((t) => [t.n, t.parent]));
const termByN = new Map(MOCK_TERMS.map((t) => [t.n, t]));

export const termNumber = (id: string): number => Number(id.slice(3));
export const termLabel = (n: number): string => termByN.get(n)?.label ?? `Term ${n}`;

function ancestorsOf(n: number): number[] {
  const out = [n];
  let p = parentOf.get(n) ?? null;
  while (p !== null) {
    out.push(p);
    p = parentOf.get(p) ?? null;
  }
  return out;
}

/** Path from `from` to `to` (obs to matched), or null when neither is an ancestor-or-self of the other. */
function relate(from: number, to: number): { path: number[]; dir: 'up' | 'down' } | null {
  const up = ancestorsOf(from);
  const iu = up.indexOf(to);
  if (iu >= 0) return { path: up.slice(0, iu + 1), dir: 'up' };
  const down = ancestorsOf(to);
  const id = down.indexOf(from);
  if (id >= 0) return { path: down.slice(0, id + 1).reverse(), dir: 'down' };
  return null;
}

export function findContradictions(obs: number[], excl: number[]) {
  const rows: { observed_id: string; excluded_id: string; path: string[] }[] = [];
  for (const o of obs) {
    const chain = ancestorsOf(o);
    for (const x of excl) {
      const i = chain.indexOf(x);
      if (i >= 0) rows.push({ observed_id: hpoId(o), excluded_id: hpoId(x), path: chain.slice(0, i + 1).map(hpoId) });
    }
  }
  return rows;
}

interface Match {
  lane: ExplainLane;
  witness: Witness;
}

function bestMatch(d: MockDisease, o: number): Match | null {
  const hit = d.excludes
    .map((e) => ({ e, r: relate(o, e) }))
    .find((x) => x.r !== null);
  if (hit && hit.r) {
    const path = hit.r.path.map(hpoId);
    return {
      lane: { obs: hpoId(o), matched: hpoId(hit.e), dir: 'disease_excludes', freq: null, path, delta: EXCLUDE_DELTA },
      witness: mkWitness(o, hit.e, path.length - 1, 'disease_excludes', EPS_MISS * Math.exp(EXCLUDE_DELTA), EXCLUDE_DELTA),
    };
  }
  let best: { a: number; freq: number; q: number; r: NonNullable<ReturnType<typeof relate>> } | null = null;
  for (const [a, freq] of d.ann) {
    const r = relate(o, a);
    if (!r) continue;
    const q = freq * HOP_DECAY ** (r.path.length - 1);
    if (!best || q > best.q) best = { a, freq, q, r };
  }
  if (!best) return null;
  const path = best.r.path.map(hpoId);
  const delta = round9(Math.log(best.q / EPS_MISS));
  return {
    lane: { obs: hpoId(o), matched: hpoId(best.a), dir: best.r.dir, freq: best.freq, path, delta },
    witness: mkWitness(o, best.a, path.length - 1, best.r.dir, best.q, delta),
  };
}

function mkWitness(o: number, m: number, hops: number, dir: Witness['dir'], q: number, delta: number): Witness {
  return { obs: hpoId(o), obs_label: termLabel(o), matched: hpoId(m), matched_label: termLabel(m), hops, dir, q, delta };
}

function penaltyFor(d: MockDisease, x: number): number {
  let pen = 0;
  for (const [a, freq] of d.ann) {
    const r = relate(x, a);
    if (!r) continue;
    const p = Math.log(1 - Math.min(0.95, freq * HOP_DECAY ** (r.path.length - 1)));
    pen = Math.min(pen, p);
  }
  return round9(pen);
}

export function scoreDisease(d: MockDisease, obs: number[], excl: number[]) {
  const matches = obs.map((o) => bestMatch(d, o)).filter((m): m is Match => m !== null);
  const penalties = excl.map((x) => ({ excl: hpoId(x), pen: penaltyFor(d, x) })).filter((p) => p.pen < 0);
  const neg = round9(penalties.reduce((s, p) => s + p.pen, 0));
  const score = round9(BASELINE + matches.reduce((s, m) => s + m.lane.delta, 0) + neg);
  return { matches, penalties, neg, score };
}

export function rankCase(caseId: string, obs: number[], excl: number[]): RankResult {
  const t0 = Date.now();
  const scored = MOCK_DISEASES.map((d) => ({ d, s: scoreDisease(d, obs, excl) })).filter((x) => x.s.matches.length > 0);
  scored.sort((a, b) => b.s.score - a.s.score || orphaId(a.d.n).localeCompare(orphaId(b.d.n)));
  const rankOf = (score: number): { rank: number; tieSize: number } => {
    const tied = scored.filter((x) => x.s.score === score).length;
    return { rank: 1 + scored.filter((x) => x.s.score >= score).length - 1, tieSize: tied };
  };
  const top = scored.slice(0, 10);
  const max = top.length ? top[0].s.score : 0;
  const diseases: RankedDisease[] = top.map(({ d, s }) => ({
    id: orphaId(d.n),
    name: d.name,
    score: s.score,
    neg: s.neg,
    witnesses: s.matches.map((m) => m.witness),
    ...rankOf(s.score),
    weight: Math.exp(s.score - max),
    genes: d.genes,
  }));
  const tenth = top.length === 10 ? top[9].s.score : null;
  const moreTiedBeyond = tenth === null ? 0 : scored.slice(10).filter((x) => x.s.score === tenth).length;
  const byGene = new Map<string, GeneHit>();
  for (const { d, s } of scored) {
    for (const g of d.genes) {
      const cur = byGene.get(g);
      if (!cur || s.score > cur.score) byGene.set(g, { symbol: g, score: s.score, via: orphaId(d.n), rank: 0, tieSize: 1 });
    }
  }
  const all = [...byGene.values()].sort((a, b) => b.score - a.score || a.symbol.localeCompare(b.symbol));
  const genes = all.slice(0, 5).map((g) => ({
    ...g,
    rank: all.filter((x) => x.score >= g.score).length,
    tieSize: all.filter((x) => x.score === g.score).length,
  }));
  return { caseId, candidates: scored.length, baseline: BASELINE, diseases, moreTiedBeyond, genes, elapsedMs: Date.now() - t0 };
}

export function explainCase(diseaseId: string, obs: number[], excl: number[]): Explanation {
  const d = MOCK_DISEASES.find((x) => orphaId(x.n) === diseaseId);
  if (!d) throw new Error(`Unknown disease ${diseaseId}`);
  const s = scoreDisease(d, obs, excl);
  const sum = BASELINE + s.matches.reduce((a, m) => a + m.lane.delta, 0) + s.penalties.reduce((a, p) => a + p.pen, 0);
  return {
    diseaseId,
    baseline: BASELINE,
    lanes: s.matches.map((m) => m.lane),
    penalties: s.penalties,
    score: s.score,
    replayOk: Math.abs(sum - s.score) < 1e-8,
  };
}

/** Short deterministic digest of the full ranking, for the "identical" check. */
export function rankingHash(obs: number[], excl: number[]): string {
  const rows = MOCK_DISEASES.map((d) => `${d.n}:${scoreDisease(d, obs, excl).score}`).join('|');
  let h = 5381;
  for (let i = 0; i < rows.length; i++) h = ((h * 33) ^ rows.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}
