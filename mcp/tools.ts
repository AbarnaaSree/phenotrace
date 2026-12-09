// MCP tool definitions and handlers over the PhenoTrace Engine (the same code the browser worker runs).
import type { Engine } from '../apps/web/src/worker/engine.ts';
import type { RankResult } from '../contracts/worker-rpc.ts';

type Json = Record<string, unknown>;
export type Handlers = Record<string, (args: Json) => Json>;
export type ReadCypher = (q: string, p: object | null) => Json[];

const CASE = 'mcp';
const HPO = /^HP:\d{7}$/;
const ORPHA = /^ORPHA:\d+$/;
const MAX_TERMS = 40;
const RUO = 'Research use only, not for diagnosis.';

const ids = { type: 'array', items: { type: 'string', pattern: '^HP:\\d{7}$' }, maxItems: MAX_TERMS };
const caseProps = {
  observed: { ...ids, description: 'HPO IDs of findings that are present.' },
  excluded: { ...ids, description: 'HPO IDs of findings that were looked for and ruled out (may be empty).' },
};

export const TOOLS = [
  {
    name: 'search_phenotypes',
    description: 'Map plain words to HPO phenotype terms (full-text index over labels, synonyms and layperson terms).',
    inputSchema: { type: 'object', properties: { text: { type: 'string', minLength: 2, maxLength: 80 } }, required: ['text'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'rank_diseases',
    description: 'Rank Orphanet rare diseases for a case. Ranks are pessimistic: tied diseases share the lower rank ("=4"). '
      + 'Returns contradictions instead of a ranking when a ruled-out finding is an ancestor of a present one.',
    inputSchema: { type: 'object', properties: caseProps, required: ['observed'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'explain_score',
    description: 'Explain one disease score: each finding\'s IS_A path through HPO to the disease annotation it matched, '
      + 'its contribution, ruled-out penalties, and a replay check that the parts add up to the score.',
    inputSchema: { type: 'object', properties: { ...caseProps, disease_id: { type: 'string', pattern: '^ORPHA:\\d+$' } }, required: ['observed', 'disease_id'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'findings_to_check',
    description: 'Suggest findings that would best separate the leading diseases: annotated phenotypes not yet in the case '
      + 'whose frequency differs most between them (a heuristic for the next question to ask, not a score).',
    inputSchema: {
      type: 'object',
      properties: { ...caseProps, disease_ids: { type: 'array', items: { type: 'string' }, maxItems: 5, description: 'Defaults to the top 3.' } },
      required: ['observed'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'what_if',
    description: 'Flip findings that are already in the case between present and ruled out, inside a Relate write '
      + 'transaction; re-rank; then roll back. To test a finding that is not in the case yet, put it in observed or '
      + 'excluded and flip it to the other side. Returns before/after rankings and ranking hashes proving the stored '
      + 'case is identical after the rollback.',
    inputSchema: {
      type: 'object',
      properties: {
        ...caseProps,
        flips: {
          type: 'array', minItems: 1, maxItems: 10,
          items: { type: 'object', properties: { hpo_id: { type: 'string' }, to: { enum: ['observed', 'excluded'] } }, required: ['hpo_id', 'to'] },
        },
      },
      required: ['observed', 'flips'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'graph_query',
    description: 'Run a read-only Cypher query on the graph (Relate classify must report a read; writes are refused). '
      + 'Schema: (:Phenotype {hpo_id,label,lay,ic,depth})-[:IS_A]->(:Phenotype); '
      + '(:Disease {canonical_id,name})-[:HAS_PHENOTYPE {freq}]->(:Phenotype); (:Disease)-[:EXCLUDES]->(:Phenotype); '
      + '(:Disease)-[:ASSOCIATED_GENE {assoc_type}]->(:Gene {symbol}). Results are capped at 50 rows.',
    inputSchema: { type: 'object', properties: { cypher: { type: 'string', maxLength: 2000 }, params: { type: 'object' } }, required: ['cypher'] },
    annotations: { readOnlyHint: true },
  },
];

function hpoList(v: unknown, field: string): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_TERMS) throw new Error(`${field} must be an array of at most ${MAX_TERMS} HPO IDs`);
  const bad = v.find((x) => typeof x !== 'string' || !HPO.test(x));
  if (bad !== undefined) throw new Error(`${field}: not an HPO ID: ${String(bad)}`);
  return [...new Set(v as string[])];
}

function orpha(v: unknown): string {
  if (typeof v !== 'string' || !ORPHA.test(v)) throw new Error(`Not an Orphanet ID (ORPHA:<digits>): ${String(v)}`);
  return v;
}

function summarize(r: RankResult, n = 10): Json[] {
  return r.diseases.slice(0, n).map((d) => ({
    rank: d.tieSize > 1 ? `=${d.rank}` : String(d.rank),
    id: d.id, name: d.name, score: Number(d.score.toFixed(3)),
    matched: d.witnesses.filter((w) => w.dir !== 'disease_excludes').length,
    tied_with: d.tieSize - 1, genes: d.genes,
  }));
}

export function makeHandlers(engine: Engine, read: ReadCypher): Handlers {
  const label = (list: string[]): Map<string, string> =>
    new Map(engine.terms(list).map((t) => [t.hpo_id, t.plain === t.label ? t.label : `${t.plain} (${t.label})`]));

  const load = (a: Json): { obs: string[]; excl: string[] } => {
    const obs = hpoList(a.observed, 'observed');
    const excl = hpoList(a.excluded, 'excluded');
    if (obs.length === 0) throw new Error('observed needs at least one HPO ID');
    engine.setCase(CASE, obs, excl);
    return { obs, excl };
  };

  const contradictions = (): Json | null => {
    const c = engine.contradictions(CASE);
    if (!c.length) return null;
    const names = label(c.flatMap((x) => x.path));
    return {
      contradictions: c.map((x) => ({ observed: names.get(x.observed_id), excluded: names.get(x.excluded_id), path: x.path.map((p) => names.get(p) ?? p) })),
      note: 'A ruled-out finding is an ancestor of (or equal to) a present one, so the case is not ranked. Remove one side.',
    };
  };

  const findingsToCheck = (a: Json): Json => {
    const { obs, excl } = load(a);
    const bad = contradictions();
    if (bad) return bad;
    const given = Array.isArray(a.disease_ids) ? (a.disease_ids as unknown[]).slice(0, 5).map(orpha) : null;
    const leaders = given ?? engine.rank(CASE).diseases.slice(0, 3).map((d) => d.id);
    const annotated = read(
      `MATCH (d:Disease)-[h:HAS_PHENOTYPE]->(p:Phenotype) WHERE d.canonical_id IN $ids
       RETURN d.canonical_id AS d, d.name AS name, p.hpo_id AS id, h.freq AS freq`,
      { ids: leaders },
    ) as { d: string; name: string; id: string; freq: number }[];
    const inCase = new Set([...obs, ...excl]);
    const byTerm = new Map<string, Map<string, number>>();
    for (const r of annotated) {
      if (inCase.has(r.id)) continue;
      const m = byTerm.get(r.id) ?? new Map<string, number>();
      m.set(r.d, Math.max(m.get(r.d) ?? 0, r.freq));
      byTerm.set(r.id, m);
    }
    const scored = [...byTerm.entries()].map(([id, m]) => {
      const f = leaders.map((d) => m.get(d) ?? 0);
      const hi = Math.max(...f);
      return { id, spread: hi - Math.min(...f), favours: leaders[f.indexOf(hi)], freqs: f };
    }).sort((x, y) => y.spread - x.spread || x.id.localeCompare(y.id)).slice(0, 8);
    const names = label(scored.map((s) => s.id));
    const dname = new Map(annotated.map((r) => [r.d, r.name]));
    return {
      leaders: leaders.map((d) => ({ id: d, name: dname.get(d) ?? d })),
      suggestions: scored.map((s) => ({
        hpo_id: s.id, finding: names.get(s.id) ?? s.id, favours: dname.get(s.favours) ?? s.favours,
        frequency_by_disease: Object.fromEntries(leaders.map((d, i) => [d, s.freqs[i]])),
      })),
      note: 'Annotation frequencies from Orphanet profiles; 0 means not annotated. A heuristic for what to check next.',
    };
  };

  const whatIf = (a: Json): Json => {
    load(a);
    const bad = contradictions();
    if (bad) return bad;
    const flips = Array.isArray(a.flips) ? (a.flips as Json[]).slice(0, 10) : [];
    if (!flips.length) throw new Error('flips needs at least one {hpo_id, to}');
    const before = engine.rank(CASE);
    engine.whatIfBegin(CASE);
    let after: RankResult;
    try {
      for (const f of flips) engine.whatIfFlip(String(f.hpo_id), f.to === 'excluded' ? 'excluded' : 'observed');
      after = engine.rank(CASE);
    } catch (e) {
      engine.whatIfDiscard();
      throw e;
    }
    const proof = engine.whatIfDiscard();
    const was = new Map(before.diseases.map((d) => [d.id, d.rank]));
    return {
      before: summarize(before, 5),
      after: summarize(after, 10).map((d) => ({ ...d, was: was.get(String(d.id)) ?? '>10' })),
      rolled_back: true, case_identical_after_rollback: proof.identical,
      ranking_hash_before: proof.before.rankingHash, ranking_hash_after: proof.after.rankingHash,
    };
  };

  return {
    search_phenotypes: (a) => ({
      hits: engine.search(String(a.text ?? '').slice(0, 80)).slice(0, 10).map((h) => ({ hpo_id: h.hpo_id, label: h.label, plain: h.plain })),
    }),
    rank_diseases: (a) => {
      load(a);
      const bad = contradictions();
      if (bad) return bad;
      const r = engine.rank(CASE);
      return {
        candidates: r.candidates, top: summarize(r), more_tied_beyond: r.moreTiedBeyond,
        associated_genes: r.genes.map((g) => g.symbol), elapsed_ms: Math.round(r.elapsedMs), notice: RUO,
      };
    },
    explain_score: (a) => {
      load(a);
      const bad = contradictions();
      if (bad) return bad;
      const ex = engine.explain(CASE, orpha(a.disease_id));
      const names = label([...ex.lanes.flatMap((l) => l.path), ...ex.penalties.map((p) => p.excl)]);
      const n = (id: string): string => names.get(id) ?? id;
      return {
        disease_id: ex.diseaseId, score: ex.score, baseline: ex.baseline, replay_ok: ex.replayOk,
        lanes: ex.lanes.map((l) => ({
          finding: n(l.obs), matched_annotation: n(l.matched), direction: l.dir, hops: l.path.length - 1,
          isa_path: l.path.map(n), frequency: l.freq, contribution: Number(l.delta.toFixed(4)),
        })),
        penalties: ex.penalties.map((p) => ({ ruled_out: n(p.excl), penalty: Number(p.pen.toFixed(4)) })),
      };
    },
    findings_to_check: findingsToCheck,
    what_if: whatIf,
    graph_query: (a) => {
      const q = String(a.cypher ?? '');
      if (!q.trim()) throw new Error('cypher is required');
      const p = a.params && typeof a.params === 'object' ? (a.params as object) : null;
      const out = read(q, p);
      return { rows: out.slice(0, 50), truncated: out.length > 50 };
    },
  };
}
