// Phase 3 exit gate: worker unit tests in Node against the vendored WASM (same code the browser runs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootNode, loadSeed, newDb, ROOT } from './nodeEngine.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inTx, rows, RelateError, StatementTimeout } from '../src/worker/relateClient.ts';
import { applyOntology, prepareStore, readSeedMeta, seedDb } from '../src/worker/seed.ts';
import { WhatIfAborted } from '../src/worker/engine.ts';

const { engine, db } = await bootNode();
const HALLMARK = ['HP:0001249', 'HP:0001250', 'HP:0001252', 'HP:0001263'];
const count = (q: string) => rows<{ n: number }>(db, q, null, { readOnly: true })[0].n;

test('seed: complete marker, counts and ontology applied', () => {
  const meta = readSeedMeta(db);
  assert.equal(meta?.complete, true);
  assert.match(meta?.hash ?? '', /^[0-9a-f]{64}$/);
  assert.ok(engine.ontology().constraintsCreated > 0);
  assert.ok(count('MATCH (p:Phenotype) RETURN count(p) AS n') > 19000);
  assert.ok(count('MATCH ()-[r:ASSOCIATED_GENE]->() RETURN count(r) AS n') > 5000);
});

test('search finds seizure and layperson synonyms', () => {
  assert.ok(engine.search('seiz').slice(0, 3).some((h) => h.hpo_id === 'HP:0001250'));
  // inflected words still match: "downslanting" -> Downslanted palpebral fissures, not "Red eye"
  assert.equal(engine.search('downslanting eyes')[0]?.hpo_id, 'HP:0000494');
  assert.ok(engine.search('seizures').slice(0, 3).some((h) => h.hpo_id === 'HP:0001250'));
  // plural queries still reach the exact/prefix tiers through the stemmed form
  assert.ok(engine.search('cleft palates').slice(0, 2).some((h) => h.hpo_id === 'HP:0000175'));
  assert.ok(engine.search('long fingers').slice(0, 3).some((h) => h.hpo_id === 'HP:0100807' || h.hpo_id === 'HP:0001166'));
});

test('poisoned transaction: rollback restores a usable handle (M0-6)', () => {
  assert.throws(() => inTx(db, () => rows(db, 'MATCH (n) RETURN n.missing.deep.x +')), RelateError);
  assert.equal(rows<{ ok: number }>(db, 'RETURN 1 AS ok')[0].ok, 1);
});

test('what-if: flip changes ranking, discard restores digest and edge counts (M0-5)', () => {
  engine.setCase('t1', HALLMARK, []);
  const edges = count('MATCH ()-[r]->() RETURN count(r) AS n');
  const before = engine.rank('t1').diseases.map((d) => d.id).join();
  engine.whatIfBegin('t1');
  engine.whatIfFlip('HP:0001250', 'excluded');
  assert.notEqual(engine.rank('t1').diseases.map((d) => d.id).join(), before);
  const r = engine.whatIfDiscard();
  assert.equal(r.identical, true);
  assert.equal(count('MATCH ()-[r]->() RETURN count(r) AS n'), edges);
});

test('what-if: keep commits; an error inside aborts and rolls back', () => {
  engine.setCase('t2', HALLMARK, []);
  engine.whatIfBegin('t2');
  engine.whatIfFlip('HP:0001250', 'excluded');
  engine.whatIfKeep();
  assert.deepEqual(engine.getCase('t2').excl, ['HP:0001250']);
  engine.whatIfBegin('t2');
  assert.throws(() => engine.explain('t2', 'ORPHA:does-not-exist'), WhatIfAborted);
  assert.equal(engine.whatIfOpen, false);
  assert.deepEqual(engine.getCase('t2').excl, ['HP:0001250']);
});

test('statement timeout surfaces as StatementTimeout and the handle recovers', () => {
  db.setStatementTimeout(1);
  try {
    assert.throws(
      () => rows(db, 'UNWIND range(1, 3000000) AS x WITH x WHERE x % 7 = 0 RETURN count(x) AS n'),
      StatementTimeout,
    );
  } finally {
    db.setStatementTimeout(5000);
  }
  assert.equal(rows<{ ok: number }>(db, 'RETURN 1 AS ok')[0].ok, 1);
});

test('replay: baseline + deltas + penalties equals the score', () => {
  engine.setCase('t3', HALLMARK, ['HP:0000365']);
  const top = engine.rank('t3').diseases.slice(0, 5);
  for (const d of top) assert.equal(engine.explain('t3', d.id).replayOk, true, d.id);
});

test('ties: pessimistic rank, never #1 for a tied top group', () => {
  engine.setCase('t4', HALLMARK, []);
  const r = engine.rank('t4');
  assert.equal(r.diseases[0].tieSize, 2);
  assert.equal(r.diseases[0].rank, 2);
});

test('input validation rejects non-HPO IDs', () => {
  assert.throws(() => engine.setCase('t5', ["HP:1' OR 1=1"], []), /Not an HPO ID/);
});

test('interrupted first seed (TX 1 committed, no SeedMeta) is reset and reseeded', async () => {
  const fresh = await newDb();
  const yaml = readFileSync(join(ROOT, 'db/phenotrace.ontology.yaml'), 'utf8');
  applyOntology(fresh, yaml);
  rows(fresh, "CREATE (:Phenotype {hpo_id: 'HP:0001250', label: 'Seizure', ic: toFloat(1), b: toFloat(0.1), depth: 4, n_children: 0, anc: ['HP:0001250']})");
  const p = prepareStore(fresh, 'abc');
  assert.equal(p.warm, false);
  const seed = loadSeed();
  seedDb(fresh, seed, { yaml, dataHash: 'abc' });
  assert.equal(prepareStore(fresh, 'abc').warm, true);
  assert.equal(rows<{ n: number }>(fresh, "MATCH (p:Phenotype {hpo_id: 'HP:0001250'}) RETURN count(p) AS n")[0].n, 1);
});

test('a contradictory case is not ranked (plan 5.2)', () => {
  engine.setCase('t6', ['HP:0001250'], []);
  assert.ok(engine.rank('t6').candidates > 0);
  engine.whatIfBegin('t6');
  engine.whatIfFlip('HP:0001250', 'excluded');
  engine.whatIfDiscard();
  engine.setCase('t7', ['HP:0002069'], ['HP:0001250']); // excluded seizure is an ancestor of a present seizure type
  assert.ok(engine.contradictions('t7').length > 0);
  assert.equal(engine.rank('t7').candidates, 0);
});

test('what-if flip rejects a term that is not in the source state', () => {
  engine.setCase('t8', HALLMARK, []);
  engine.whatIfBegin('t8');
  assert.throws(() => engine.whatIfFlip('HP:0000365', 'excluded'), /not present/);
  assert.equal(engine.whatIfDiscard().identical, true);
});

test('plainLabel: layperson term, then a chip-length gloss, else the label (never a paragraph)', async () => {
  const { plainLabel, MAX_GLOSS_LABEL } = await import('../src/worker/ranking.ts');
  assert.equal(plainLabel({ label: 'Seizure', lay: 'Fits|Convulsions', gloss: 'x' }), 'Fits');
  assert.equal(plainLabel({ label: 'Tremor', lay: null, gloss: 'Shaking' }), 'Shaking');
  const long = 'Characteristic neurologic anomaly resulting from degeneration of dopamine-generating cells.';
  assert.ok(long.length > MAX_GLOSS_LABEL);
  assert.equal(plainLabel({ label: 'Parkinsonism', lay: null, gloss: long }), 'Parkinsonism');
  assert.equal(plainLabel({ label: 'Ataxia', lay: '', gloss: '' }), 'Ataxia');
});

test('withDerived: a seed that already has the derived columns passes through unchanged (pre-registered benchmark seed)', async () => {
  const { withDerived } = await import('../src/worker/derive.ts');
  const seed = { phenotypes: { hpo_id: ['HP:0000001'], ic: [0] } } as unknown as Parameters<typeof withDerived>[0];
  assert.equal(withDerived(seed), seed);
});

test('withDerived: ancestors, depth, children, ic and b from IS_A and annotations', async () => {
  const { withDerived, glossOf } = await import('../src/worker/derive.ts');
  // HP:0000001 <- A <- B, and B also IS_A C (C directly under the root). D1 has B; D2 has C.
  const R = 'HP:0000001', A = 'HP:0000002', B = 'HP:0000003', C = 'HP:0000004';
  const seed = {
    phenotypes: { hpo_id: [R, A, B, C], label: ['r', 'a', 'b', 'c'], synonyms: ['', '', '', ''], lay: ['', '', '', ''],
      definition: ['', 'First sentence. Second one.', '', ''] },
    is_a: { child: [A, B, B, C], parent: [R, A, C, R] },
    diseases: { canonical_id: ['ORPHA:1', 'ORPHA:2'], name: ['d1', 'd2'] },
    has_phenotype: { disease: ['ORPHA:1', 'ORPHA:2'], hpo_id: [B, C], freq: [0.5, 0.5], freq_imputed: [false, false] },
  } as unknown as Parameters<typeof withDerived>[0];
  const ph = withDerived(seed).phenotypes;
  assert.deepEqual(ph.anc[2], [R, A, B, C]);
  assert.deepEqual(ph.depth, [0, 1, 2, 1]);
  assert.deepEqual(ph.n_children, [2, 1, 0, 1]);
  assert.deepEqual((ph.ic as number[]).map((x) => x + 0), [0, Math.log(2), Math.log(2), 0]); // |D| = 2, 1, 1, 2 of N_D = 2
  assert.deepEqual(ph.b, [0.995, 0.5, 0.5, 0.995]);
  assert.equal(ph.gloss[1], 'First sentence.');
  assert.equal(glossOf(''), '');
  assert.equal('ic' in seed.phenotypes, false, 'input seed is not mutated');
});
