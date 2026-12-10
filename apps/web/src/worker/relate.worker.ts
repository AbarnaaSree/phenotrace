// Dedicated worker: boot (plan §3.2) and the RPC transport. All Relate work goes through engine.ts.
// Transport: requests {id, method, args} -> {id, ok, value|error}; events are bare WorkerEvents.
import type { RpcRequest, RpcResponse, SeedManifest, StoreInfo, WorkerEvent } from '@contracts/worker-rpc';
import init, { RelateDb } from '../../vendor/relate-wasm/relate.js';
import wasmUrl from '../../vendor/relate-wasm/relate_bg.wasm?url';
import { Engine, WhatIfAborted } from './engine.ts';
import { agentHandlers, runAgentTool } from './agentTools.ts';
import type { Handlers } from '../../../../mcp/tools.ts';
import { isWasmTrap, rows, StatementTimeout, type RelateHandle } from './relateClient.ts';
import { prepareStore, seedDb, type SeedJson } from './seed.ts';
import { ONTOLOGY_YAML, QUERIES } from './queries.ts';

const post = (m: RpcResponse | WorkerEvent): void => self.postMessage(m);
const OPTS = { maxTraversalDepth: 50 };
const TIMEOUT_MS = 5000;
// App root: the worker runs from assets/ (build) or src/worker/ (dev); data/ sits beside index.html.
const APP = self.location.href.split(/\/(?:assets|src\/worker)\//)[0] + '/';

let engine: Engine | null = null;
let tools: Handlers | null = null;
let manifest: SeedManifest | null = null;
let dead = false;
const waiting: { ok: () => void; fail: (e: Error) => void }[] = [];
let bootError: Error | null = null;

/** pt_<schema>_<mode>_<hash8>, sanitised (M0-1: dots are rejected). */
const storeName = (m: SeedManifest) =>
  `pt_${m.etl_version}_${m.mode}_${m.seed_sha256.slice(0, 8)}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function fetchSeed(m: SeedManifest): Promise<SeedJson> {
  post({ type: 'progress', stage: 'download', done: 0, total: m.seed_bytes });
  // Served as .bin: some static servers (vite preview/sirv) add Content-Encoding to .gz files and the browser
  // then hands over decoded bytes, which cannot be checked against the manifest's seed_sha256.
  const res = await fetch(APP + 'data/seed-mode-a.bin');
  if (!res.ok) throw new Error(`seed download failed: HTTP ${res.status}`);
  const gz = await res.arrayBuffer();
  const hash = await sha256Hex(gz);
  if (hash !== m.seed_sha256) throw new Error('seed hash does not match manifest.json; reload the page');
  post({ type: 'progress', stage: 'download', done: gz.byteLength, total: m.seed_bytes });
  // Pages serves .json.gz without Content-Encoding, so decompress here (plan §3.2 step 1a).
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
  return (await new Response(stream).json()) as SeedJson;
}

/** Hold the store lock for the worker's lifetime; null when another tab holds it (M0-7). */
function openStore(m: SeedManifest): Promise<RelateHandle | null> {
  return new Promise((resolve, reject) => {
    navigator.locks
      .request('pt-store', { mode: 'exclusive', ifAvailable: true }, async (lock) => {
        if (!lock) {
          resolve(null);
          return;
        }
        try {
          const db = (await RelateDb.open('opfs://' + storeName(m), false, 'ontology', OPTS)) as unknown as RelateHandle;
          resolve(db);
          await gcStores(storeName(m));
        } catch (e) {
          reject(e);
          return;
        }
        return new Promise<never>(() => {}); // never resolves: the lock stays held
      })
      .catch(reject);
  });
}

/** What the open store occupies in OPFS, for the boot panel (the files DevTools shows under Storage). */
async function storeInfo(name: string): Promise<StoreInfo | null> {
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await (await root.getDirectoryHandle('relate')).getDirectoryHandle(name);
    let files = 0;
    let bytes: number | null = 0;
    const walk = async (d: FileSystemDirectoryHandle): Promise<void> => {
      for await (const h of (d as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
        if (h.kind === 'directory') { await walk(h as FileSystemDirectoryHandle); continue; }
        files++;
        try { if (bytes !== null) bytes += (await (h as FileSystemFileHandle).getFile()).size; } catch { bytes = null; }
      }
    };
    await walk(dir);
    return { path: `relate/${name}`, files, bytes };
  } catch {
    return null;
  }
}

/** Delete other relate/pt_* OPFS stores; only called while holding the lock (plan §3.2 step 4). */
async function gcStores(keep: string): Promise<void> {
  try {
    const root = await navigator.storage.getDirectory();
    const base = await root.getDirectoryHandle('relate', { create: false });
    const names: string[] = [];
    for await (const name of (base as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
    for (const n of names) if (n.startsWith('pt_') && n !== keep) await base.removeEntry(n, { recursive: true });
  } catch {
    // nothing to collect
  }
}

async function boot(): Promise<void> {
  const t0 = performance.now();
  await init({ module_or_path: wasmUrl });
  const mres = await fetch(APP + 'data/manifest.json');
  if (!mres.ok) throw new Error(`manifest.json missing: HTTP ${mres.status}`);
  const m = (await mres.json()) as SeedManifest;
  let db: RelateHandle | null = null;
  let persistent = false;
  try {
    db = await openStore(m);
    persistent = db !== null;
  } catch {
    db = null; // OPFS unavailable (e.g. private mode): fall back to an in-memory copy
  }
  if (!db) {
    db = new RelateDb(false, 'ontology', OPTS) as unknown as RelateHandle;
    post({ type: 'secondaryTab' });
  }
  db.setStatementTimeout(TIMEOUT_MS);
  const { warm, meta } = prepareStore(db, m.seed_sha256);
  let onto;
  if (warm && meta) {
    post({ type: 'progress', stage: 'warm', done: 1, total: 1 });
    onto = { constraintsCreated: meta.constraintsCreated ?? 0, skipped: JSON.parse(meta.skippedJson ?? '[]') };
    post({ type: 'phase', search: true });
  } else {
    const seed = await fetchSeed(m);
    onto = seedDb(db, seed, {
      yaml: ONTOLOGY_YAML,
      dataHash: m.seed_sha256,
      onProgress: (stage, done, total) => post({ type: 'progress', stage, done, total }),
      onPhase1: () => post({ type: 'phase', search: true }),
    });
  }
  rows(db, 'RETURN 1 AS ok', null, { readOnly: true });
  engine = new Engine(db, QUERIES, { ...onto, yaml: ONTOLOGY_YAML });
  tools = agentHandlers(engine, db, TIMEOUT_MS);
  manifest = m;
  waiting.splice(0).forEach((w) => w.ok());
  const ms = Math.round(performance.now() - t0);
  post({ type: 'ready', manifest: m, warm, ms, store: persistent ? await storeInfo(storeName(m)) : null });
}

function ready(): Promise<Engine> {
  if (engine) return Promise.resolve(engine);
  if (bootError) return Promise.reject(bootError);
  return new Promise((resolve, reject) => waiting.push({ ok: () => resolve(engine as Engine), fail: reject }));
}

type Handler = (e: Engine, ...a: never[]) => unknown;
const METHODS: Record<string, Handler> = {
  search: (e, q: string) => e.search(q),
  terms: (e, ids: string[]) => e.terms(ids),
  setCase: (e, c: string, o: string[], x: string[]) => e.setCase(c, o, x),
  getCase: (e, c: string) => e.getCase(c),
  rank: (e, c: string) => e.rank(c),
  explain: (e, c: string, d: string) => e.explain(c, d),
  contradictions: (e, c: string) => e.contradictions(c),
  digest: (e, c: string) => e.digest(c),
  'whatIf.begin': (e, c: string) => e.whatIfBegin(c),
  'whatIf.flip': (e, h: string, to: 'observed' | 'excluded') => e.whatIfFlip(h, to),
  'whatIf.discard': (e) => e.whatIfDiscard(),
  'whatIf.keep': (e) => e.whatIfKeep(),
  classify: (e, q: string) => e.classify(q),
  cypher: (e, n: Parameters<Engine['cypher']>[0]) => e.cypher(n),
  ontology: (e) => e.ontology(),
  manifest: () => manifest,
  console: (e, q: string, p: unknown) => e.console(q, p),
  agentTool: (e, name: string, input: unknown) => {
    // The handle has one transaction slot: an agent tool must not run inside (or abort) the user's open what-if.
    if (e.whatIfOpen) throw new Error('The user has a what-if open in the app; ask them to Discard or Keep it first.');
    return runAgentTool(tools as Handlers, name, input);
  },
};

// Every method waits for ready. Seeding runs synchronously on this thread, so a request sent after the 'phase' event
// (which lets the UI accept search input early) is queued and answered as soon as the seed commits.
self.onmessage = async (ev: MessageEvent<RpcRequest>) => {
  const { id, method, args } = ev.data;
  const fn = Object.hasOwn(METHODS, method) ? METHODS[method] : undefined;
  if (!fn) return post({ id, ok: false, error: `Unknown method ${method}` });
  if (dead) return post({ id, ok: false, error: 'The engine stopped. Reload the page.' });
  try {
    const e = await ready();
    post({ id, ok: true, value: fn(e, ...(args as never[])) });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (isWasmTrap(err)) {
      dead = true;
      post({ type: 'dead', message });
    } else if (err instanceof WhatIfAborted) {
      post({ type: 'whatIfAborted', message });
    } else if (err instanceof StatementTimeout) {
      post({ type: 'timeout', method });
    }
    post({ id, ok: false, error: message });
  }
};

boot().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  bootError = new Error(`The engine could not start: ${message}`);
  waiting.splice(0).forEach((w) => w.fail(bootError as Error)); // queued RPCs settle instead of hanging
  if (isWasmTrap(err)) {
    dead = true;
    post({ type: 'dead', message });
  } else post({ type: 'error', message });
});
