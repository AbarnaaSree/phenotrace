// MCP tool definitions and handlers over the PhenoTrace Engine (the same code the browser worker runs).
import type { Engine } from '../apps/web/src/worker/engine.ts';
import type { RankResult } from '../contracts/worker-rpc.ts';

type Json = Record<string, unknown>;
export type Handlers = Record<string, (args: Json) => Json>;
export type ReadCypher = (q: string, p: object | null, o?: { limitRows?: number }) => Json[];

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
    description: 'For each leading disease, the annotated findings not yet in the case that are most frequent in that '
      + 'disease and least frequent in the others: findings that would change the order if present (a heuristic, not a score).',
    inputSchema: {
      type: 'object',
      properties: { ...caseProps, disease_ids: { type: 'array', items: { type: 'string', pattern: '^ORPHA:\\d+$' }, minItems: 2, maxItems: 5, description: 'Defaults to the top 3.' } },
      required: ['observed'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'what_if',
    description: 'Flip findings that are already in the case between present and ruled out, inside a Relate write '
      + 'transaction that is always rolled back (nothing is stored, hence read-only overall); '
      + 're-rank; then roll back. To test a finding that is not in the case yet, put it in observed or '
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
      + '(:Disease {canonical_id,name})-[:HAS_PHENOTYPE {freq}]->(:Phenotype); (:Disease)-[:EXCLUDES_PHENOTYPE]->(:Phenotype); '
      + '(:Disease)-[:ASSOCIATED_GENE {assoc_type}]->(:Gene {symbol}). At most 50 rows and a 1.5 s time limit: '
      + 'add your own LIMIT and filter early.',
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

function text(v: unknown, field: string, max: number): string {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${field} must be a non-empty string`);
  if (v.length > max) throw new Error(`${field} is longer than ${max} characters`);
  return v;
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
    // The set-case query matches existing terms only: refuse unknown IDs instead of ranking on fewer findings.
    const known = new Set(engine.terms([...obs, ...excl]).map((t) => t.hpo_id));
    const unknown = [...obs, ...excl].filter((id) => !known.has(id));
    if (unknown.length) throw new Error(`Unknown HPO ID(s): ${unknown.join(', ')}. Use search_phenotypes to find valid IDs.`);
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
    let leaders: string[];
    if (a.disease_ids === undefined) {
      leaders = engine.rank(CASE).diseases.slice(0, 3).map((d) => d.id);
    } else {
      if (!Array.isArray(a.disease_ids)) throw new Error('disease_ids must be an array of 2 to 5 Orphanet IDs');
      leaders = [...new Set((a.disease_ids as unknown[]).map(orpha))];
      if (leaders.length < 2 || leaders.length > 5) throw new Error('disease_ids needs 2 to 5 distinct Orphanet IDs');
    }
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
    // Per leader: findings most frequent in it and least frequent in the others (margin over the best other),
    // so every leader gets its own discriminators instead of one disease taking every slot.
    const perLeader = leaders.map((d) => {
      const picks = [...byTerm.entries()].map(([id, m]) => {
        const mine = m.get(d) ?? 0;
        const others = Math.max(0, ...leaders.filter((o) => o !== d).map((o) => m.get(o) ?? 0));
        return { id, margin: mine - others, freqs: leaders.map((o) => m.get(o) ?? 0) };
      }).filter((x) => x.margin > 0).sort((x, y) => y.margin - x.margin || x.id.localeCompare(y.id)).slice(0, 3);
      return { d, picks };
    });
    const names = label(perLeader.flatMap((x) => x.picks.map((p) => p.id)));
    const dname = new Map(annotated.map((r) => [r.d, r.name]));
    return {
      leaders: leaders.map((d) => ({ id: d, name: dname.get(d) ?? d })),
      would_raise: perLeader.map(({ d, picks }) => ({
        disease: dname.get(d) ?? d,
        findings: picks.map((p) => ({
          hpo_id: p.id, finding: names.get(p.id) ?? p.id, margin: Number(p.margin.toFixed(3)),
          frequency_by_disease: Object.fromEntries(leaders.map((o, i) => [o, p.freqs[i]])),
        })),
      })),
      note: 'Annotation frequencies from Orphanet profiles; 0 means not annotated. A heuristic for which finding would '
        + 'change the order if checked, not a score. Test one with what_if.',
    };
  };

  const whatIf = (a: Json): Json => {
    load(a);
    const bad = contradictions();
    if (bad) return bad;
    if (!Array.isArray(a.flips) || a.flips.length === 0 || a.flips.length > 10) throw new Error('flips needs 1 to 10 {hpo_id, to} items');
    const flips = (a.flips as unknown[]).map((f, i) => {
      const o = (f ?? {}) as Json;
      if (typeof o.hpo_id !== 'string' || !HPO.test(o.hpo_id)) throw new Error(`flips[${i}].hpo_id must be an HPO ID`);
      if (o.to !== 'observed' && o.to !== 'excluded') throw new Error(`flips[${i}].to must be "observed" or "excluded"`);
      return { hpo_id: o.hpo_id, to: o.to as 'observed' | 'excluded' };
    });
    const before = engine.rank(CASE);
    engine.whatIfBegin(CASE);
    let after: RankResult | null = null;
    let inside: Json | null = null;
    try {
      for (const f of flips) engine.whatIfFlip(f.hpo_id, f.to);
      inside = contradictions(); // a flip can make a ruled-out term an ancestor of a present one
      if (!inside) after = engine.rank(CASE);
    } catch (e) {
      // Engine.guard has usually rolled back already; close the transaction only if it is still open.
      if (engine.whatIfOpen) {
        try { engine.whatIfDiscard(); } catch { /* the original error is the useful one */ }
      }
      throw e;
    }
    const proof = engine.whatIfDiscard();
    if (inside) return { ...inside, rolled_back: true, case_identical_after_rollback: proof.identical };
    const was = new Map(before.diseases.map((d) => [d.id, d.tieSize > 1 ? `=${d.rank}` : String(d.rank)]));
    return {
      before: summarize(before, 5),
      after: summarize(after as RankResult, 10).map((d) => ({ ...d, was: was.get(String(d.id)) ?? 'not in top 10' })),
      rolled_back: true, case_identical_after_rollback: proof.identical,
      ranking_hash_before: proof.before.rankingHash, ranking_hash_after_rollback: proof.after.rankingHash,
    };
  };

  return {
    search_phenotypes: (a) => ({
      hits: engine.search(text(a.text, 'text', 80)).slice(0, 10).map((h) => ({ hpo_id: h.hpo_id, label: h.label, plain: h.plain })),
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
      const q = text(a.cypher, 'cypher', 2000);
      if (a.params !== undefined && (a.params === null || typeof a.params !== 'object' || Array.isArray(a.params))) {
        throw new Error('params must be an object');
      }
      const out = read(q, (a.params as object | undefined) ?? null, { limitRows: 51 });
      const rows = out.slice(0, 50);
      // Keep the reply small for the agent's context: drop rows past ~32 KB of JSON.
      let size = 0;
      const kept = rows.filter((r) => (size += JSON.stringify(r).length) <= 32_000);
      return { rows: kept, truncated: out.length > 50 || kept.length < rows.length };
    },
  };
}
