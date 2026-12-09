// Phase 3 exit gate: worker unit tests in Node against the vendored WASM (same code the browser runs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootNode } from './nodeEngine.ts';
import { inTx, rows, RelateError, StatementTimeout } from '../src/worker/relateClient.ts';
import { readSeedMeta } from '../src/worker/seed.ts';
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
  assert.equal(engine.inWhatIf, false);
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
