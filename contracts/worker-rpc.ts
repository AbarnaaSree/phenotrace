// PhenoTrace worker RPC contract (plan §3.3). Frozen at the end of Phase 1:
// change only by a PR that the other two owners review.
//
// The page talks to the Relate worker through `PhenoApi`. Every method returns a
// promise; the transport is postMessage({id, method, args}) -> {id, ok, value|error}.
// The worker also pushes `WorkerEvent`s (no id) for boot progress and failures.

export type HpoId = string; // "HP:0001250"
export type DiseaseId = string; // "ORPHA:558" in Mode A

/** One full-text search hit (plan Appendix A "Search", §5.2). */
export interface SearchHit {
  hpo_id: HpoId;
  label: string; // HPO label
  /** Plain-English label shown first: lay[0], else gloss, else label (plan §2.1). */
  plain: string;
  gloss: string;
  score: number;
}

/** Display info for a set of terms (chips, swimlanes). */
export interface TermInfo {
  hpo_id: HpoId;
  label: string;
  plain: string;
  gloss: string;
  depth: number;
}

export type WitnessDir = 'up' | 'down' | 'disease_excludes';

/** The argmax match for one (disease, present finding) pair (plan §5 item 4, Appendix A Query 2). */
export interface Witness {
  obs: HpoId;
  obs_label: string;
  matched: HpoId;
  matched_label: string;
  hops: number;
  dir: WitnessDir;
  q: number;
  delta: number; // ln(q / epsMiss)
}

export interface RankedDisease {
  id: DiseaseId;
  name: string;
  score: number; // S(d)
  neg: number; // sum of ruled-out penalties (<= 0)
  witnesses: Witness[];
  /** Pessimistic rank: 1 + number of other diseases with score >= this one (D11). */
  rank: number;
  /** Number of diseases sharing this score (1 = untied). Scores compared after rounding to 9 decimals. */
  tieSize: number;
  /** exp(S - S_max) normalised over the displayed list ("relative weight", §5 item 8). */
  weight: number;
  /** Associated genes of this disease (symbols), ASSOCIATED_GENE edges. */
  genes: string[];
}

export interface GeneHit {
  symbol: string;
  score: number; // max S(d) over linked ranked diseases (§5 item 7)
  via: DiseaseId; // supporting disease
  rank: number; // pessimistic rank among genes
  tieSize: number;
}

export interface RankResult {
  caseId: string;
  candidates: number; // diseases with at least one witness
  baseline: number; // C in §5 item 3
  /** Top 10 by display order (score desc, id asc), each carrying its pessimistic rank. */
  diseases: RankedDisease[];
  /** Diseases outside the shown 10 that share the 10th score ("and N more with the same score"). */
  moreTiedBeyond: number;
  genes: GeneHit[]; // top 5 associated genes, global rollup
  elapsedMs: number;
}

/** Query 1 row: a ruled-out term that is an ancestor-or-self of a present term. */
export interface Contradiction {
  observed_id: HpoId;
  excluded_id: HpoId;
  path: HpoId[];
}

/** One Why swimlane (plan §5.3, Query 3). */
export interface ExplainLane {
  obs: HpoId;
  matched: HpoId;
  dir: WitnessDir;
  freq: number | null;
  path: HpoId[];
  delta: number;
}

export interface Explanation {
  diseaseId: DiseaseId;
  baseline: number;
  lanes: ExplainLane[];
  /** Per ruled-out term penalty for this disease (0 when none). */
  penalties: { excl: HpoId; pen: number }[];
  score: number;
  /** baseline + sum(lane.delta) + sum(penalty) == score, within 1e-9 (replay). */
  replayOk: boolean;
}

/** Edge counts of the case plus a digest of the full ranking, used for the "identical" check. */
export interface CaseDigest {
  observed: number;
  excluded: number;
  rankingHash: string;
}

export interface WhatIfDiscardResult {
  before: CaseDigest;
  after: CaseDigest;
  identical: boolean;
}

export interface ClassifyResult {
  queryType: string; // 'r' | 'w' | 'rw' | 's' ...
}

export interface OntologyInfo {
  constraintsCreated: number;
  /** Descriptive parts the engine stores but does not enforce (aliases). */
  skipped: { element: string; kind: string; message: string }[];
  yaml: string;
}

export interface SeedManifest {
  etl_version: string;
  mode: 'A' | 'B';
  seed_sha256: string;
  seed_bytes: number;
  counts: Record<string, number>;
  inputs: Record<string, { sha256: string; bytes: number; version?: string }>;
}

/** A node as the Graph console draws it (from Relate's {kind: 'node'} values). */
export interface GraphNode {
  id: number;
  labels: string[];
  /** hpo_id / canonical_id / symbol / case_id: the key the console expands a node by. */
  key: { prop: string; value: string } | null;
  caption: string;
  props: Record<string, unknown>;
}

export interface GraphRel {
  id: number;
  type: string;
  start: number;
  end: number;
  props: Record<string, unknown>;
}

export interface GraphCounts {
  nodes: number;
  relationships: number;
  indexes: number;
  constraints: number;
}

/** One Graph console run: what Relate classified, returned, counted and planned (relateClient Envelope). */
export interface ConsoleResult {
  /** Relate classify: 'r' read, 'w' / 'rw' write, 's' schema. */
  queryType: string;
  /** Reads run read-only; anything else runs inside a transaction that is always rolled back. */
  ran: 'read' | 'rolled-back';
  columns: string[];
  columnTypes: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  stats: Record<string, number> | null;
  elapsedMs: number;
  plan: unknown;
  graph: { nodes: GraphNode[]; rels: GraphRel[]; capped: boolean };
  /** Writes only: node, relationship, index and constraint counts before the transaction and after its rollback. */
  rollback?: { before: GraphCounts; after: GraphCounts; identical: boolean };
}

export interface PhenoApi {
  search(q: string): Promise<SearchHit[]>;
  terms(ids: HpoId[]): Promise<TermInfo[]>;
  /** Replace the case's OBSERVED/EXCLUDED edges (committed; outside what-if). */
  setCase(caseId: string, obs: HpoId[], excl: HpoId[]): Promise<void>;
  /** Present and ruled-out terms currently stored on the case (inside what-if: the TX view). */
  getCase(caseId: string): Promise<{ obs: HpoId[]; excl: HpoId[] }>;
  rank(caseId: string): Promise<RankResult>;
  explain(caseId: string, diseaseId: DiseaseId): Promise<Explanation>;
  contradictions(caseId: string): Promise<Contradiction[]>;
  digest(caseId: string): Promise<CaseDigest>;
  whatIf: {
    begin(caseId: string): Promise<CaseDigest>;
    flip(hpoId: HpoId, to: 'observed' | 'excluded'): Promise<void>;
    discard(): Promise<WhatIfDiscardResult>;
    keep(): Promise<void>;
  };
  classify(q: string): Promise<ClassifyResult>;
  /** The Cypher text of the named query, for the drawer. */
  cypher(name: QueryName): Promise<string>;
  ontology(): Promise<OntologyInfo>;
  manifest(): Promise<SeedManifest>;
  /** Graph console: run any Cypher. Reads run read-only; writes run in a transaction that is always rolled back. */
  console(cypher: string, params?: Record<string, unknown> | null): Promise<ConsoleResult>;
  /** Agent panel: run one of the MCP server's tools (mcp/tools.ts) against this tab's graph. */
  agentTool(name: string, input: Record<string, unknown>): Promise<unknown>;
}

export type QueryName = 'contradictions' | 'rank' | 'explain' | 'set_case' | 'flip' | 'search';

/** The persistent Relate store as OPFS holds it; null when the tab runs on an in-memory copy. */
export interface StoreInfo {
  /** OPFS path, e.g. relate/pt_3_1_0_A_97157389. */
  path: string;
  files: number;
  /** Total bytes, or null if the browser would not report sizes while the store is open. */
  bytes: number | null;
}

export type BootStage = 'download' | 'ontology' | 'phenotypes' | 'diseases' | 'warm';

export type WorkerEvent =
  | { type: 'progress'; stage: BootStage; done: number; total: number }
  | { type: 'phase'; search: true }
  | { type: 'ready'; manifest: SeedManifest; warm: boolean; ms: number; store: StoreInfo | null }
  | { type: 'secondaryTab' }
  | { type: 'dead'; message: string }
  | { type: 'timeout'; method: string }
  | { type: 'whatIfAborted'; message: string }
  | { type: 'network'; count: number }
  | { type: 'error'; message: string };

export type RpcRequest = { id: number; method: string; args: unknown[] };
export type RpcResponse = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string };
