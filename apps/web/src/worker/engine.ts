// PhenoApi over one Relate handle (plan §3.3). Synchronous: the worker wraps each call in a promise.
// Shared by the browser worker and the Node tests/parity/judge so both run the same code.
import type {
  CaseDigest,
  ConsoleResult,
  Contradiction,
  Explanation,
  GeneHit,
  OntologyInfo,
  QueryName,
  RankResult,
  RankedDisease,
  SearchHit,
  TermInfo,
  WhatIfDiscardResult,
  Witness,
} from '@contracts/worker-rpc';
import { classify, inTx, rows, type RelateHandle } from './relateClient.ts';
import { runConsole } from './console.ts';
import { byScore, fnv1a, pessimistic, plainLabel, rerankSearch, searchQuery } from './ranking.ts';

export type QueryTexts = Record<QueryName | 'flip_back' | 'penalties' | 'baseline', string>;

/** Query 2 parameters (plan §4.1); gamma = 0.8 chosen on Dev only (plan §5.8, benchmark/tuning_ours.json). */
export const PARAMS = { epsMiss: 0.01, epsExcl: 1e-5, gamma: 0.8, topGenes: 5 } as const;
/** Large enough to return every candidate, so ranks and tie groups are exact (D11). */
export const ALL = 100000;
const SHOWN = 10;
const HPO_ID = /^HP:\d{7}$/;

export interface FullRank {
  candidates: number;
  diseases: { id: string; name: string; score: number; neg: number; witnesses: Witness[] }[];
  genes: { symbol: string; score: number; via: string }[];
}

export class WhatIfAborted extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WhatIfAborted';
  }
}

type TermRow = { hpo_id: string; label: string; lay: string | null; gloss: string | null };

export class Engine {
  private readonly db: RelateHandle;
  private readonly q: QueryTexts;
  private readonly onto: OntologyInfo;
  private readonly cache = new Map<string, FullRank>();
  private tx: { caseId: string; before: CaseDigest } | null = null;

  constructor(db: RelateHandle, q: QueryTexts, onto: OntologyInfo) {
    this.db = db;
    this.q = q;
    this.onto = onto;
  }

  get inWhatIf(): boolean {
    return this.tx !== null;
  }

  /** True while a what-if transaction is open (guard() closes it on any error). */
  get whatIfOpen(): boolean {
    return this.tx !== null;
  }

  search(text: string): SearchHit[] {
    const q = searchQuery(text);
    if (!q) return [];
    return this.guard(() => this.searchRows(text, q));
  }

  private searchRows(text: string, q: string): SearchHit[] {
    const hits = rows<TermRow & { synonyms: string | null; score: number }>(this.db, this.q.search, { q }, { readOnly: true });
    return rerankSearch(text, hits).map((r) => ({
      hpo_id: r.hpo_id, label: r.label, gloss: r.gloss ?? '', score: r.score, plain: plainLabel(r),
    }));
  }

  terms(ids: string[]): TermInfo[] {
    const clean = ids.filter((id) => HPO_ID.test(id));
    return this.guard(() => rows<TermRow & { depth: number }>(
      this.db,
      `MATCH (p:Phenotype) WHERE p.hpo_id IN $ids
RETURN p.hpo_id AS hpo_id, p.label AS label, p.lay AS lay, p.gloss AS gloss, p.depth AS depth ORDER BY hpo_id`,
      { ids: clean },
      { readOnly: true },
    ).map((r) => ({ hpo_id: r.hpo_id, label: r.label, gloss: r.gloss ?? '', depth: r.depth, plain: plainLabel(r) })));
  }

  setCase(caseId: string, obs: string[], excl: string[]): void {
    if (this.tx) throw new Error('Finish the what-if first (Discard or Keep).');
    const bad = [...obs, ...excl].filter((id) => !HPO_ID.test(id));
    if (bad.length) throw new Error(`Not an HPO ID: ${bad.join(', ')}`);
    inTx(this.db, () => splitStatements(this.q.set_case).forEach((s) => rows(this.db, s, { caseId, obs, excl })), true);
    this.cache.delete(caseId);
  }

  getCase(caseId: string): { obs: string[]; excl: string[] } {
    const r = this.guard(() => rows<{ t: string; h: string }>(
      this.db,
      'MATCH (:Case {case_id: $caseId})-[r:OBSERVED|EXCLUDED]->(p:Phenotype) RETURN type(r) AS t, p.hpo_id AS h ORDER BY h',
      { caseId },
      { readOnly: true },
    ));
    return { obs: r.filter((x) => x.t === 'OBSERVED').map((x) => x.h), excl: r.filter((x) => x.t === 'EXCLUDED').map((x) => x.h) };
  }

  contradictions(caseId: string): Contradiction[] {
    return this.guard(() => rows<Contradiction>(this.db, this.q.contradictions, { caseId }, { readOnly: true }));
  }

  /** Query 2 over every candidate (exact ranks). A contradictory case is not ranked (plan §5.2). */
  fullRank(caseId: string): FullRank {
    return this.guard(() => {
      if (rows(this.db, this.q.contradictions, { caseId }, { readOnly: true }).length) {
        const empty: FullRank = { candidates: 0, diseases: [], genes: [] };
        this.cache.set(caseId, empty);
        return empty;
      }
      const raw = rows<FullRank>(this.db, this.q.rank, { ...PARAMS, caseId, topK: ALL, topGenes: ALL }, { readOnly: true })[0];
      const r: FullRank = {
        candidates: raw.candidates,
        diseases: byScore(raw.diseases, (d) => d.id),
        genes: byScore(raw.genes, (g) => g.symbol),
      };
      this.cache.set(caseId, r);
      return r;
    });
  }

  baseline(caseId: string): number {
    return this.guard(
      () => rows<{ baseline: number }>(this.db, this.q.baseline, { caseId, epsMiss: PARAMS.epsMiss }, { readOnly: true })[0].baseline,
    );
  }

  rank(caseId: string): RankResult {
    const t0 = performance.now();
    const full = this.fullRank(caseId);
    const { rank, tie } = pessimistic(full.diseases.map((d) => d.score));
    const shown = full.diseases.slice(0, SHOWN);
    const geneMap = this.diseaseGenes(shown.map((d) => d.id));
    const sMax = shown.length ? shown[0].score : 0;
    const wSum = shown.reduce((s, d) => s + Math.exp(d.score - sMax), 0);
    const diseases: RankedDisease[] = shown.map((d, i) => ({
      ...d,
      rank: rank[i],
      tieSize: tie[i],
      weight: Math.exp(d.score - sMax) / wSum,
      genes: geneMap.get(d.id) ?? [],
    }));
    const lastShownRank = shown.length ? rank[shown.length - 1] : 0;
    const g = pessimistic(full.genes.map((x) => x.score));
    const genes: GeneHit[] = full.genes.slice(0, PARAMS.topGenes).map((x, i) => ({ ...x, rank: g.rank[i], tieSize: g.tie[i] }));
    return {
      caseId,
      candidates: full.candidates,
      baseline: full.diseases.length ? this.baseline(caseId) : 0,
      diseases,
      moreTiedBeyond: Math.max(0, lastShownRank - shown.length),
      genes,
      elapsedMs: performance.now() - t0,
    };
  }

  private diseaseGenes(ids: string[]): Map<string, string[]> {
    const r = this.guard(() => rows<{ id: string; genes: string[] }>(
      this.db,
      `MATCH (d:Disease)-[:ASSOCIATED_GENE]->(g:Gene) WHERE d.canonical_id IN $ids
WITH d.canonical_id AS id, g.symbol AS s ORDER BY s RETURN id, collect(s) AS genes`,
      { ids },
      { readOnly: true },
    ));
    return new Map(r.map((x) => [x.id, x.genes]));
  }

  explain(caseId: string, diseaseId: string): Explanation {
    return this.guard(() => {
      const full = this.cache.get(caseId) ?? this.fullRank(caseId);
      const d = full.diseases.find((x) => x.id === diseaseId);
      if (!d) throw new Error(`${diseaseId} has no witness for this case`);
      const witnesses = d.witnesses.map(({ obs, matched, dir }) => ({ obs, matched, dir }));
      const paths = rows<{ obs: string; matched: string; freq: number | null; path: string[] }>(
        this.db, this.q.explain, { diseaseId, witnesses }, { readOnly: true },
      );
      const lanes = d.witnesses.map((w) => {
        const p = paths.find((x) => x.obs === w.obs && x.matched === w.matched);
        return { obs: w.obs, matched: w.matched, dir: w.dir, freq: p?.freq ?? null, path: p?.path ?? [w.obs], delta: w.delta };
      });
      const penalties = rows<{ excl: string; pen: number }>(this.db, this.q.penalties, { caseId, diseaseId }, { readOnly: true });
      const baseline = this.baseline(caseId);
      const replay = baseline + lanes.reduce((s, l) => s + l.delta, 0) + penalties.reduce((s, p) => s + p.pen, 0);
      return { diseaseId, baseline, lanes, penalties, score: d.score, replayOk: Math.abs(replay - d.score) <= 1e-9 };
    });
  }

  digest(caseId: string): CaseDigest {
    return this.guard(() => {
      const c = this.getCase(caseId);
      const full = this.fullRank(caseId);
      const text = full.diseases.map((d) => `${d.id}:${d.score.toFixed(9)}`).join('|');
      return { observed: c.obs.length, excluded: c.excl.length, rankingHash: fnv1a(text) };
    });
  }

  whatIfBegin(caseId: string): CaseDigest {
    if (this.tx) throw new Error('A what-if is already open.');
    const before = this.digest(caseId);
    this.db.begin();
    this.tx = { caseId, before };
    this.cache.delete(caseId);
    return before;
  }

  whatIfFlip(hpoId: string, to: 'observed' | 'excluded'): void {
    const tx = this.requireTx();
    if (!HPO_ID.test(hpoId)) throw new Error(`Not an HPO ID: ${hpoId}`);
    if (to !== 'observed' && to !== 'excluded') throw new Error(`Unknown flip target: ${String(to)}`);
    const c = this.getCase(tx.caseId);
    if (!(to === 'excluded' ? c.obs : c.excl).includes(hpoId)) {
      throw new Error(`${hpoId} is not ${to === 'excluded' ? 'present' : 'ruled out'} in this case`);
    }
    this.guard(() => rows(this.db, to === 'excluded' ? this.q.flip : this.q.flip_back, { caseId: tx.caseId, hpoId }));
    this.cache.delete(tx.caseId);
  }

  whatIfDiscard(): WhatIfDiscardResult {
    const tx = this.requireTx();
    this.tx = null; // leave what-if even if rollback throws (the handle then reports dead/trap)
    this.cache.delete(tx.caseId);
    this.db.rollback();
    const after = this.digest(tx.caseId);
    const identical = after.observed === tx.before.observed && after.excluded === tx.before.excluded
      && after.rankingHash === tx.before.rankingHash;
    return { before: tx.before, after, identical };
  }

  whatIfKeep(): void {
    const tx = this.requireTx();
    this.tx = null;
    this.cache.delete(tx.caseId);
    try {
      this.db.commit();
    } catch (e) {
      try {
        this.db.rollback();
      } catch {
        // already rolled back or trapped
      }
      throw new WhatIfAborted(e instanceof Error ? e.message : String(e));
    }
  }

  classify(name: string): { queryType: string } {
    const text = (this.q as Record<string, string>)[name] ?? name;
    const params = { ...PARAMS, caseId: 'x', topK: SHOWN, hpoId: 'HP:0000001', q: 'x', diseaseId: 'x', witnesses: [], obs: [], excl: [] };
    return { queryType: classify(this.db, splitStatements(text)[0], params) };
  }

  /** Graph console (console.ts). Refused while a what-if is open: the handle has one transaction slot. */
  console(cypher: string, params?: unknown): ConsoleResult {
    if (this.tx) throw new Error('Finish the what-if first (Discard or Keep): the console runs its own transaction.');
    return runConsole(this.db, cypher, params);
  }

  cypher(name: QueryName): string {
    return this.q[name];
  }

  ontology(): OntologyInfo {
    return this.onto;
  }

  private requireTx(): { caseId: string; before: CaseDigest } {
    if (!this.tx) throw new Error('No what-if is open.');
    return this.tx;
  }

  /** Any error while a what-if is open rolls it back and exits what-if (plan §3.3). */
  private guard<T>(fn: () => T): T {
    try {
      return fn();
    } catch (e) {
      if (this.tx) {
        try {
          this.db.rollback();
        } catch {
          // already rolled back or trapped
        }
        this.cache.delete(this.tx.caseId);
        this.tx = null;
        throw new WhatIfAborted(e instanceof Error ? e.message : String(e));
      }
      throw e;
    }
  }
}

/** Split a multi-statement .cypher file on ';' at line ends, dropping comment-only pieces. */
export function splitStatements(text: string): string[] {
  return text
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter((s) => /\S/.test(s.replace(/^\s*\/\/.*$/gm, '')));
}
