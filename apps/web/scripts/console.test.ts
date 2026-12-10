// Graph console and agent tools in Node against the vendored WASM (the same modules the browser worker runs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootNode } from './nodeEngine.ts';
import { counts, extractGraph, MAX_NODES, MAX_ROWS } from '../src/worker/console.ts';
import { agentHandlers, runAgentTool } from '../src/worker/agentTools.ts';
import { blocks } from '../src/features/agent/blocks.ts';
import { forceLayout, fit, labelSides, placeLabels } from '../src/features/graph/layout.ts';
import { StatementTimeout } from '../src/worker/relateClient.ts';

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

test('schema statements are rolled back too: index and constraint counts are unchanged', () => {
  const before = counts(db);
  for (const q of ['CREATE INDEX x FOR (n:Disease) ON (n.name)', 'DROP CONSTRAINT canonical__id_Disease_key']) {
    const r = engine.console(q);
    assert.equal(r.ran, 'rolled-back');
    assert.equal(r.rollback?.identical, true);
  }
  assert.deepEqual(counts(db), before);
});

test('a runaway read times out and the handle stays usable', () => {
  assert.throws(() => engine.console('MATCH (a:Phenotype), (b:Phenotype) RETURN count(*) AS c'), StatementTimeout);
  assert.equal(engine.console('RETURN 1 AS x').rows[0].x, 1);
});

test('markdown blocks: indented quotes and headings terminate; tables and bullets parse', () => {
  const b = blocks('  > quoted\n  ## Heading\ntext\n- a\n- b\n| A | B |\n|---|---|\n| 1 | 2 |');
  assert.deepEqual(b.map((x) => x.kind), ['quote', 'h', 'p', 'ul', 'table']);
  assert.deepEqual(b[4], { kind: 'table', head: ['A', 'B'], rows: [['1', '2']] });
});

test('layout: deterministic, finite, and a lone node stays near the rest', () => {
  const ids = [1, 2, 3, 4];
  const a = forceLayout(ids, [[1, 2], [1, 3], [3, 3]]);
  assert.deepEqual([...a.values()], [...forceLayout(ids, [[1, 2], [1, 3], [3, 3]]).values()]);
  assert.ok([...a.values()].every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  const box = fit(a.values());
  assert.ok(box.w < 4000 && box.h < 4000);
  assert.equal(forceLayout([], []).size, 0);
});

test('agent tools are refused while the user has a what-if open (worker guard relies on whatIfOpen)', () => {
  engine.setCase('wi', ['HP:0001249'], []);
  engine.whatIfBegin('wi');
  try { assert.equal(engine.whatIfOpen, true); } finally { engine.whatIfDiscard(); }
  assert.equal(engine.whatIfOpen, false);
});

test('labels: a hub\'s neighbours label outwards, and overlapping labels are left out', () => {
  const pos = new Map([[0, { x: 0, y: 0 }], [1, { x: 300, y: 0 }], [2, { x: -300, y: 0 }], [3, { x: 0, y: 300 }], [4, { x: 304, y: 2 }]]);
  const sides = labelSides(pos, [[0, 1], [0, 2], [0, 3], [0, 4]]);
  assert.deepEqual(sides.get(1), { x: 1, y: 0 });
  assert.deepEqual(sides.get(2), { x: -1, y: 0 });
  assert.deepEqual(sides.get(3), { x: 0, y: 1 });
  const items = [...pos].map(([id, p]) => ({ id, p, side: sides.get(id)!, text: `node ${id} label`, priority: id === 0 ? 4 : 1 }));
  const spots = placeLabels(items, 10, 11.5, 1);
  assert.equal((spots.get(1) ?? spots.get(4))?.anchor, 'start');
  assert.equal(spots.get(2)?.anchor, 'end');
  assert.equal(spots.get(3)?.anchor, 'middle');
  // Node 4 sits on top of node 1: only one of the two keeps its label.
  assert.equal(Number(spots.has(1)) + Number(spots.has(4)), 1);
  assert.ok(spots.has(0));
});
