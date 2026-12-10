// Graph console and agent tools in Node against the vendored WASM (the same modules the browser worker runs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootNode } from './nodeEngine.ts';
import { counts, extractGraph, MAX_NODES, MAX_ROWS } from '../src/worker/console.ts';
import { agentHandlers, runAgentTool } from '../src/worker/agentTools.ts';

const { engine, db } = await bootNode();
const NAGER = "MATCH (d:Disease {canonical_id:'ORPHA:245'}) RETURN d.name AS name";

test('a read runs read-only and returns columns, rows and a plan', () => {
  const r = engine.console("MATCH (p:Phenotype {hpo_id:'HP:0000175'}) RETURN p.label AS label");
  assert.equal(r.queryType, 'r');
  assert.equal(r.ran, 'read');
  assert.deepEqual(r.columns, ['label']);
  assert.equal(r.rows[0].label, 'Cleft palate');
  assert.ok(r.plan, 'classify plan is passed through');
  assert.equal(r.rollback, undefined);
});

test('paths become a drawable graph: nodes with keys, relationships between returned nodes', () => {
  const r = engine.console("MATCH p = (:Phenotype {hpo_id:'HP:0000175'})-[:IS_A*1..]->(:Phenotype) RETURN p LIMIT 40");
  assert.ok(r.graph.nodes.length > 3);
  assert.ok(r.graph.rels.length >= r.graph.nodes.length - 1);
  assert.ok(r.graph.rels.every((x) => x.type === 'IS_A'));
  const start = r.graph.nodes.find((n) => n.key?.value === 'HP:0000175');
  assert.equal(start?.caption, 'Cleft palate');
  assert.equal(start?.key?.prop, 'hpo_id');
});

test('a write runs in a transaction that is always rolled back; counts prove it', () => {
  const before = counts(db);
  const r = engine.console("MATCH (d:Disease {canonical_id:'ORPHA:245'}) SET d.name = 'renamed' CREATE (:Note {t: 1}) RETURN d.name AS name");
  assert.notEqual(r.queryType, 'r');
  assert.equal(r.ran, 'rolled-back');
  assert.equal(r.rows[0].name, 'renamed', 'the statement saw its own write');
  assert.equal(r.stats?.nodes_created, 1);
  assert.equal(r.rollback?.identical, true);
  assert.deepEqual(counts(db), before);
  assert.equal(engine.console(NAGER).rows[0].name, 'Nager syndrome');
});

test('even DETACH DELETE of the whole graph is rolled back', () => {
  const before = counts(db);
  const r = engine.console('MATCH (n) DETACH DELETE n');
  assert.equal(r.ran, 'rolled-back');
  assert.equal(r.stats?.nodes_deleted, before.nodes);
  assert.deepEqual(r.rollback?.after, before);
});

test('a failing write still rolls back and leaves the handle usable', () => {
  assert.throws(() => engine.console("CREATE (:Disease {canonical_id: 'ORPHA:245'})"));
  assert.equal(engine.console(NAGER).rows[0].name, 'Nager syndrome');
  db.begin(); db.rollback(); // no transaction was left open
});

test('rows are capped; params must be an object; empty input is refused', () => {
  const r = engine.console('MATCH (p:Phenotype) RETURN p.hpo_id AS id');
  assert.equal(r.rows.length, MAX_ROWS);
  assert.equal(r.truncated, true);
  assert.ok(r.rowCount > MAX_ROWS);
  assert.equal(engine.console('MATCH (p:Phenotype {hpo_id: $id}) RETURN p.label AS l', { id: 'HP:0000175' }).rows[0].l, 'Cleft palate');
  assert.throws(() => engine.console('RETURN 1', [1] as unknown), /JSON object/);
  assert.throws(() => engine.console('   '), /Type a Cypher/);
});

test('the console refuses to run while a what-if transaction is open', () => {
  engine.setCase('ct', ['HP:0001249', 'HP:0001250'], []);
  engine.whatIfBegin('ct');
  try {
    assert.throws(() => engine.console('RETURN 1 AS x'), /what-if/);
  } finally {
    engine.whatIfDiscard();
  }
  assert.equal(engine.console('RETURN 1 AS x').rows[0].x, 1);
});

test('extractGraph caps nodes and drops relationships to nodes it did not keep', () => {
  const node = (id: number) => ({ kind: 'node', id, labels: ['Phenotype'], properties: { hpo_id: `HP:${id}` } });
  const rel = { kind: 'relationship', id: 1, type: 'IS_A', start_node: 0, end_node: 999999, properties: {} };
  const g = extractGraph([{ xs: Array.from({ length: MAX_NODES + 5 }, (_, i) => node(i)), r: rel }]);
  assert.equal(g.nodes.length, MAX_NODES);
  assert.equal(g.capped, true);
  assert.equal(g.rels.length, 0);
});

test('agent tools: the MCP tool set runs in-tab, graph_query stays read-only', () => {
  const h = agentHandlers(engine, db, 5000);
  const hits = runAgentTool(h, 'search_phenotypes', { text: 'cleft palate' }) as { results?: { id: string }[] };
  assert.ok(JSON.stringify(hits).includes('HP:0000175'));
  const ranked = JSON.stringify(runAgentTool(h, 'rank_diseases', { observed: ['HP:0000175', 'HP:0009601'] }));
  assert.match(ranked, /ORPHA:/);
  assert.throws(() => runAgentTool(h, 'graph_query', { cypher: 'CREATE (:X)' }), /read queries/);
  assert.throws(() => runAgentTool(h, 'no_such_tool', {}), /Unknown tool/);
});
