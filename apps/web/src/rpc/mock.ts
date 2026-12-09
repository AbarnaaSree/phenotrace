// TEMPORARY in-memory PhenoApi. Lives entirely in this file (plus mockData/mockScore)
// so replacing the worker needs no UI change.
import type {
  CaseDigest, ClassifyResult, OntologyInfo, PhenoApi, QueryName, SearchHit, SeedManifest, TermInfo,
} from '@contracts/worker-rpc';
import { MOCK_DISEASES, MOCK_TERMS, hpoId } from './mockData';
import { explainCase, findContradictions, rankCase, rankingHash, termNumber } from './mockScore';

interface CaseState {
  obs: string[];
  excl: string[];
}

const CYPHER: Record<QueryName, string> = {
  search: "CALL db.index.fulltext.queryNodes('pheno_text', $q)\nYIELD node, score\nRETURN node.id AS hpo_id, node.label AS label, score\nORDER BY score DESC LIMIT 8  // mock",
  set_case: 'MATCH (c:Case {id: $caseId})-[r:OBSERVED|EXCLUDED]->()\nDELETE r\nWITH c\nUNWIND $obs AS o MATCH (t:Phenotype {id: o}) MERGE (c)-[:OBSERVED]->(t)  // mock',
  contradictions: 'MATCH (c:Case {id: $caseId})-[:OBSERVED]->(o), (c)-[:EXCLUDED]->(x)\nMATCH p = (o)-[:IS_A*0..50]->(x)\nRETURN o.id AS observed_id, x.id AS excluded_id, [n IN nodes(p) | n.id] AS path  // mock',
  rank: 'MATCH (c:Case {id: $caseId})-[:OBSERVED]->(o)\nMATCH (o)-[:IS_A*0..50]-(m)<-[a:ANNOTATED]-(d:Disease)\n// score = baseline + sum of witness deltas + ruled-out penalties\nRETURN d.id, score ORDER BY score DESC, d.id  // mock',
  explain: 'MATCH (c:Case {id: $caseId})-[:OBSERVED]->(o)\nMATCH p = (o)-[:IS_A*0..50]-(m)<-[a:ANNOTATED]-(:Disease {id: $diseaseId})\nRETURN o.id, m.id, a.freq, [n IN nodes(p) | n.id] AS path  // mock',
  flip: 'MATCH (c:Case {id: $caseId})-[r:OBSERVED]->(t:Phenotype {id: $hpoId})\nDELETE r\nMERGE (c)-[:EXCLUDED]->(t)  // mock',
};

const MANIFEST: SeedManifest = {
  etl_version: 'mock-0',
  mode: 'A',
  seed_sha256: 'mock',
  seed_bytes: 0,
  counts: { diseases: MOCK_DISEASES.length, phenotypes: MOCK_TERMS.length },
  inputs: {},
};

const SYNONYMS = new Map(MOCK_TERMS.map((t) => [t.n, t.lay ?? '']));
const toNums = (ids: string[]): number[] => ids.map(termNumber);

export function createMockApi(): PhenoApi {
  const cases = new Map<string, CaseState>();
  let tx: { caseId: string; saved: CaseState; begun: CaseDigest } | null = null;
  const get = (id: string): CaseState => cases.get(id) ?? { obs: [], excl: [] };
  const digest = async (id: string): Promise<CaseDigest> => {
    const c = get(id);
    return { observed: c.obs.length, excluded: c.excl.length, rankingHash: rankingHash(toNums(c.obs), toNums(c.excl)) };
  };
  const live = (): CaseState & { caseId: string } => {
    if (!tx) throw new Error('No what-if transaction is open');
    return { caseId: tx.caseId, ...get(tx.caseId) };
  };

  return {
    async search(q) {
      const needle = q.trim().toLowerCase();
      if (!needle) return [];
      const hits: SearchHit[] = [];
      for (const t of MOCK_TERMS) {
        const hay = `${t.plain} ${t.label} ${SYNONYMS.get(t.n)}`.toLowerCase();
        const at = hay.indexOf(needle);
        if (at >= 0) hits.push({ hpo_id: hpoId(t.n), label: t.label, plain: t.lay ? t.lay : t.plain, gloss: t.plain, score: 10 - at / 10 });
      }
      return hits.sort((a, b) => b.score - a.score).slice(0, 8);
    },
    async terms(ids): Promise<TermInfo[]> {
      return ids.flatMap((id) => {
        const t = MOCK_TERMS.find((x) => x.n === termNumber(id));
        return t ? [{ hpo_id: id, label: t.label, plain: t.lay ?? t.plain, gloss: t.plain, depth: 0 }] : [];
      });
    },
    async setCase(caseId, obs, excl) {
      cases.set(caseId, { obs: [...obs], excl: [...excl] });
    },
    async getCase(caseId) {
      const c = get(caseId);
      return { obs: [...c.obs], excl: [...c.excl] };
    },
    async rank(caseId) {
      const c = get(caseId);
      return rankCase(caseId, toNums(c.obs), toNums(c.excl));
    },
    async explain(caseId, diseaseId) {
      const c = get(caseId);
      return explainCase(diseaseId, toNums(c.obs), toNums(c.excl));
    },
    async contradictions(caseId) {
      const c = get(caseId);
      return findContradictions(toNums(c.obs), toNums(c.excl));
    },
    digest,
    whatIf: {
      async begin(caseId) {
        if (tx) throw new Error('A what-if transaction is already open');
        const c = get(caseId);
        const begun = await digest(caseId);
        tx = { caseId, saved: { obs: [...c.obs], excl: [...c.excl] }, begun };
        return begun;
      },
      async flip(id, to) {
        const c = live();
        const without = (xs: string[]): string[] => xs.filter((x) => x !== id);
        cases.set(c.caseId, to === 'excluded'
          ? { obs: without(c.obs), excl: [...without(c.excl), id] }
          : { obs: [...without(c.obs), id], excl: without(c.excl) });
      },
      async discard() {
        const c = live();
        if (!tx) throw new Error('No what-if transaction is open');
        const before = tx.begun;
        cases.set(c.caseId, tx.saved);
        tx = null;
        const after = await digest(c.caseId);
        return { before, after, identical: JSON.stringify(before) === JSON.stringify(after) };
      },
      async keep() {
        live();
        tx = null;
      },
    },
    async classify(q): Promise<ClassifyResult> {
      return { queryType: /\b(MERGE|CREATE|DELETE|SET)\b/i.test(q) ? 'w' : 'r' };
    },
    async cypher(name) {
      return CYPHER[name];
    },
    async ontology(): Promise<OntologyInfo> {
      return {
        constraintsCreated: 3,
        skipped: [{ element: 'lay (alias)', kind: 'alias', message: 'stored, not enforced' }],
        yaml: '# mock ontology spec',
      };
    },
    async manifest() {
      return MANIFEST;
    },
  };
}
