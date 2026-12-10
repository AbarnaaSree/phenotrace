// Graph console: any Cypher the user types, run against this tab's Relate graph.
// Relate classifies the statement first. Reads run read-only. Anything else (writes, schema changes) runs inside an
// explicit transaction that is always rolled back; node and relationship counts taken before and after prove that
// nothing persisted. Shared by the browser worker and the Node worker tests.
import type { ConsoleResult, GraphCounts, GraphNode, GraphRel } from '@contracts/worker-rpc';
import { classifyEnvelope, envelope, type Envelope, type RelateHandle } from './relateClient.ts';

export const MAX_ROWS = 500;
export const MAX_NODES = 300;
const MAX_TEXT = 4000;
const KEYS = ['hpo_id', 'canonical_id', 'symbol', 'case_id'] as const;
const CAPTIONS = ['label', 'name', 'symbol', 'hpo_id', 'canonical_id', 'case_id'] as const;

interface RawNode { kind: 'node'; id: number; labels: string[]; properties: Record<string, unknown> }
interface RawRel {
  kind: 'relationship'; id: number; type: string; start_node: number; end_node: number; properties: Record<string, unknown>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNode = (v: unknown): v is RawNode => isObj(v) && v.kind === 'node';
const isRel = (v: unknown): v is RawRel => isObj(v) && v.kind === 'relationship';

/** Node, relationship, index and constraint totals, read-only: what a rolled-back statement must leave unchanged. */
export function counts(db: RelateHandle): GraphCounts {
  const one = (q: string): number => Number(envelope(db, q, null, { readOnly: true }).rows[0]?.c ?? 0);
  const all = (q: string): number => envelope(db, q, null, { readOnly: true }).rows.length;
  return {
    nodes: one('MATCH (n) RETURN count(n) AS c'),
    relationships: one('MATCH ()-[r]->() RETURN count(r) AS c'),
    indexes: all('SHOW INDEXES'),
    constraints: all('SHOW CONSTRAINTS'),
  };
}

function toNode(n: RawNode): GraphNode {
  const p = n.properties ?? {};
  const k = KEYS.find((x) => typeof p[x] === 'string');
  const c = CAPTIONS.find((x) => typeof p[x] === 'string' && p[x] !== '');
  return {
    id: Number(n.id),
    labels: n.labels ?? [],
    key: k ? { prop: k, value: p[k] as string } : null,
    caption: c ? String(p[c]) : (n.labels?.[0] ?? `node ${n.id}`),
    props: p,
  };
}

/** Every node and relationship anywhere in the rows (values, lists, paths, maps), at most MAX_NODES nodes. */
export function extractGraph(rows: Record<string, unknown>[]): ConsoleResult['graph'] {
  const nodes = new Map<number, GraphNode>();
  const rels = new Map<number, GraphRel>();
  let capped = false;
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (isNode(v)) {
      if (nodes.has(Number(v.id))) return;
      if (nodes.size >= MAX_NODES) { capped = true; return; }
      nodes.set(Number(v.id), toNode(v));
    } else if (isRel(v)) {
      rels.set(Number(v.id), {
        id: Number(v.id), type: v.type, start: Number(v.start_node), end: Number(v.end_node), props: v.properties ?? {},
      });
    } else if (isObj(v)) Object.values(v).forEach(visit);
  };
  rows.forEach((r) => Object.values(r).forEach(visit));
  // A relationship is drawn only between nodes the result returned.
  const shown = [...rels.values()].filter((r) => nodes.has(r.start) && nodes.has(r.end));
  return { nodes: [...nodes.values()], rels: shown, capped };
}

function shape(env: Envelope, queryType: string, ran: ConsoleResult['ran'], plan: unknown): ConsoleResult {
  const rows = env.rows ?? [];
  const kept = rows.slice(0, MAX_ROWS);
  return {
    queryType, ran,
    columns: env.columns ?? [], columnTypes: env.columnTypes ?? [],
    rows: kept, rowCount: rows.length, truncated: rows.length > kept.length,
    stats: env.stats ?? null, elapsedMs: env.elapsed_ms ?? 0, plan: plan ?? null,
    graph: extractGraph(kept),
  };
}

function checkParams(params: unknown): Record<string, unknown> | null {
  if (params === undefined || params === null) return null;
  if (!isObj(params)) throw new Error('Parameters must be a JSON object, for example {"id": "HP:0000175"}.');
  return params;
}

/** Classify, then run: reads read-only; everything else in a transaction that is always rolled back. */
export function runConsole(db: RelateHandle, cypher: string, rawParams?: unknown): ConsoleResult {
  const text = cypher.trim().replace(/;\s*$/, '');
  if (!text) throw new Error('Type a Cypher statement.');
  if (text.length > MAX_TEXT) throw new Error(`The statement is longer than ${MAX_TEXT} characters.`);
  const params = checkParams(rawParams);
  const cls = classifyEnvelope(db, text, params);
  const queryType = cls.queryType ?? '';
  if (queryType === 'r') return shape(envelope(db, text, params, { readOnly: true }), queryType, 'read', cls.plan);
  const before = counts(db);
  db.begin();
  let env: Envelope;
  try {
    env = envelope(db, text, params);
  } finally {
    db.rollback(); // always: the console never keeps a write
  }
  const after = counts(db);
  const identical = (Object.keys(before) as (keyof GraphCounts)[]).every((k) => before[k] === after[k]);
  return { ...shape(env, queryType, 'rolled-back', cls.plan), rollback: { before, after, identical } };
}
