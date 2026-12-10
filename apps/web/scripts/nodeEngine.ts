// Boot the real worker code (seed.ts + engine.ts) in Node over the vendored WASM.
// Used by parity, judge and the worker unit tests. Not shipped to the browser.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { Engine, type QueryTexts } from '../src/worker/engine.ts';
import { seedDb, type SeedJson } from '../src/worker/seed.ts';
import type { RelateHandle } from '../src/worker/relateClient.ts';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const W = join(ROOT, 'apps/web/vendor/relate-wasm/');

export function loadQueries(): QueryTexts {
  const f = (n: string) => readFileSync(join(ROOT, 'db/queries', n), 'utf8');
  return {
    contradictions: f('01_contradictions.cypher'), rank: f('02_rank.cypher'), explain: f('03_explain.cypher'),
    set_case: f('04_set_case.cypher'), flip: f('05_flip.cypher'), flip_back: f('05b_flip_back.cypher'),
    penalties: f('06_penalties.cypher'), baseline: f('07_baseline.cypher'), search: f('08_search.cypher'),
  };
}

export function seedPath(): string {
  if (process.env.PT_SEED) return resolve(ROOT, process.env.PT_SEED); // benchmark/run.py pins the pre-registered seed; relative = repo root
  for (const p of ['data/seed/seed-mode-a.json.gz', 'data/build/seed-mode-a.json.gz']) {
    try { readFileSync(join(ROOT, p), { flag: 'r' }); return join(ROOT, p); } catch { /* next */ }
  }
  throw new Error('no seed: run make seed');
}

/** A fresh, empty in-memory handle over the same WASM (for store-lifecycle tests). */
export async function newDb(): Promise<RelateHandle> {
  const m = await import(W + 'relate.js');
  m.initSync({ module: readFileSync(W + 'relate_bg.wasm') });
  return new m.RelateDb(false, 'ontology', { maxTraversalDepth: 50 }) as RelateHandle;
}

export function loadSeed(): SeedJson {
  return JSON.parse(gunzipSync(readFileSync(seedPath())).toString('utf8')) as SeedJson;
}

export async function bootNode(): Promise<{ engine: Engine; db: RelateHandle; ms: number }> {
  const m = await import(W + 'relate.js');
  m.initSync({ module: readFileSync(W + 'relate_bg.wasm') });
  const t0 = performance.now();
  const gz = readFileSync(seedPath());
  const seed = JSON.parse(gunzipSync(gz).toString('utf8')) as SeedJson;
  const db = new m.RelateDb(false, 'ontology', { maxTraversalDepth: 50 }) as RelateHandle;
  const yaml = readFileSync(join(ROOT, 'db/phenotrace.ontology.yaml'), 'utf8');
  const onto = seedDb(db, seed, { yaml, dataHash: createHash('sha256').update(gz).digest('hex') });
  db.setStatementTimeout(5000);
  const engine = new Engine(db, loadQueries(), { ...onto, yaml });
  return { engine, db, ms: performance.now() - t0 };
}
