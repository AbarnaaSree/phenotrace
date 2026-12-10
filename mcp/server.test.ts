// Protocol test: spawn the MCP server over stdio and drive it like a client would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const server = spawn(process.execPath, ['--experimental-strip-types', fileURLToPath(new URL('./server.ts', import.meta.url))], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: server.stdout });
const waiting = new Map<number | string | null, (v: any) => void>();
lines.on('line', (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
function raw(line: string, id: number | string | null): Promise<any> {
  server.stdin.write(`${line}\n`);
  return new Promise((r) => waiting.set(id, r));
}
let next = 1;
function call(method: string, params: object = {}): Promise<any> {
  const id = next++;
  server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  return new Promise((r) => waiting.set(id, r));
}
const tool = async (name: string, args: object) => (await call('tools/call', { name, arguments: args })).result;
const FEATURED = { observed: ['HP:0000347', 'HP:0000365', 'HP:0000377', 'HP:0000494', 'HP:0001172'], excluded: ['HP:0000175', 'HP:0000378'] };

test.after(() => server.kill());

test('initialize and list tools', async () => {
  const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  assert.equal(init.result.serverInfo.name, 'phenotrace');
  server.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  const names = (await call('tools/list')).result.tools.map((t: any) => t.name);
  assert.deepEqual(names, ['search_phenotypes', 'rank_diseases', 'explain_score', 'findings_to_check', 'what_if', 'graph_query']);
});

test('search, rank, explain with IS_A paths', async () => {
  const s = (await tool('search_phenotypes', { text: 'seizure' })).structuredContent;
  assert.equal(s.hits[0].hpo_id, 'HP:0001250');
  const r = (await tool('rank_diseases', FEATURED)).structuredContent;
  assert.ok(r.top.length === 10 && r.candidates > 10);
  const ex = (await tool('explain_score', { ...FEATURED, disease_id: 'ORPHA:245' })).structuredContent;
  assert.equal(ex.replay_ok, true);
  assert.ok(ex.lanes.some((l: any) => l.hops > 0 && l.isa_path.length === l.hops + 1));
});

test('findings_to_check and what_if roll back with identical ranking hash', async () => {
  const f = (await tool('findings_to_check', FEATURED)).structuredContent;
  assert.equal(f.leaders.length, 3);
  assert.equal(f.would_raise.length, 3);
  assert.ok(f.would_raise.filter((x: any) => x.findings.length > 0).length >= 2, 'more than one leader gets discriminators');
  const w = (await tool('what_if', { ...FEATURED, flips: [{ hpo_id: 'HP:0000347', to: 'excluded' }] })).structuredContent;
  assert.equal(w.case_identical_after_rollback, true);
  assert.equal(w.ranking_hash_before, w.ranking_hash_after_rollback);
  assert.notDeepEqual(w.before.map((d: any) => d.id), w.after.slice(0, 5).map((d: any) => d.id));
});

test('graph_query refuses writes; tool errors come back as isError results', async () => {
  const ok = (await tool('graph_query', { cypher: 'MATCH (d:Disease) RETURN count(d) AS n' })).structuredContent;
  assert.equal(ok.rows[0].n, 4355);
  const w = await tool('graph_query', { cypher: "CREATE (:Phenotype {hpo_id: 'HP:9999999'})" });
  assert.equal(w.isError, true);
  assert.match(w.content[0].text, /Only read queries/);
  const bad = await tool('rank_diseases', { observed: ['not-an-id'] });
  assert.equal(bad.isError, true);
});

test('protocol edge cases: id 0, string ids, garbage, batches, missing method', async () => {
  assert.equal((await raw('{"jsonrpc":"2.0","id":0,"method":"ping"}', 0)).result !== undefined, true);
  assert.deepEqual((await raw('{"jsonrpc":"2.0","id":"abc","method":"ping"}', 'abc')).result, {});
  assert.equal((await raw('not json', null)).error.code, -32700);
  assert.equal((await raw('[{"jsonrpc":"2.0","id":9,"method":"ping"}]', null)).error.code, -32600);
  assert.equal((await raw('{"jsonrpc":"2.0","id":77}', 77)).error.code, -32600);
  assert.equal((await call('no/such')).error.code, -32601);
});

test('work_case prompt is listed and renders the case text', async () => {
  const list = (await call('prompts/list')).result.prompts;
  assert.equal(list[0].name, 'work_case');
  const got = (await call('prompts/get', { name: 'work_case', arguments: { present: 'small jaw', ruled_out: 'cleft palate' } })).result;
  assert.match(got.messages[0].content.text, /small jaw.*Ruled out: cleft palate/);
});

test('validation: unknown HPO IDs, bad flip targets, contradiction created inside what_if', async () => {
  const unk = await tool('rank_diseases', { observed: ['HP:9999999', 'HP:0000347'] });
  assert.equal(unk.isError, true);
  assert.match(unk.content[0].text, /Unknown HPO ID\(s\): HP:9999999/);
  const badTo = await tool('what_if', { ...FEATURED, flips: [{ hpo_id: 'HP:0000347', to: 'exclude' }] });
  assert.equal(badTo.isError, true);
  // HP:0000358 IS_A HP:0000357 IS_A HP:0000377 (ear terms); ruling out the ancestor contradicts the present child.
  const c = (await tool('what_if', { observed: [...FEATURED.observed, 'HP:0000358'], excluded: [], flips: [{ hpo_id: 'HP:0000377', to: 'excluded' }] })).structuredContent;
  assert.ok(c.contradictions.length > 0);
  assert.equal(c.case_identical_after_rollback, true);
  // the server is still usable afterwards (no transaction left open)
  assert.ok((await tool('rank_diseases', FEATURED)).structuredContent.top.length > 0);
});

test('graph_query caps rows inside the engine', async () => {
  const r = (await tool('graph_query', { cypher: 'MATCH (p:Phenotype) RETURN p.hpo_id AS id' })).structuredContent;
  assert.equal(r.rows.length, 50);
  assert.equal(r.truncated, true);
});

test('every relationship type in the graph_query schema text exists in the graph', async () => {
  const list = (await call('tools/list')).result.tools;
  const desc: string = list.find((t: any) => t.name === 'graph_query').description;
  const types = [...desc.matchAll(/\[:([A-Z_]+)/g)].map((m) => m[1]);
  assert.ok(types.length >= 4);
  for (const t of types) {
    const r = (await tool('graph_query', { cypher: `MATCH ()-[r:${t}]->() RETURN count(r) AS n` })).structuredContent;
    assert.ok(r.rows[0].n > 0, `${t} has no relationships: the schema text names a type the graph does not have`);
  }
});
