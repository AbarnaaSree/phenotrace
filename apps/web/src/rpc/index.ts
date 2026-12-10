import type { PhenoApi, RpcRequest, RpcResponse, WorkerEvent } from '@contracts/worker-rpc';

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

export interface ApiHandle {
  api: PhenoApi;
  subscribe(fn: (e: WorkerEvent) => void): () => void;
}

export function createApi(): ApiHandle {
  const worker = new Worker(new URL('../worker/relate.worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<number, Pending>();
  const listeners = new Set<(e: WorkerEvent) => void>();
  let nextId = 1;

  worker.onmessage = (e: MessageEvent<RpcResponse | WorkerEvent>) => {
    const m = e.data;
    if ('id' in m) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (p) (m.ok ? p.resolve(m.value) : p.reject(new Error(m.error)));
      return;
    }
    listeners.forEach((fn) => fn(m));
  };
  worker.onerror = (e: ErrorEvent) => {
    const err = new Error(e.message || 'The graph engine stopped.');
    pending.forEach((p) => p.reject(err));
    pending.clear();
    listeners.forEach((fn) => fn({ type: 'dead', message: e.message }));
  };

  const call = (method: string, ...args: unknown[]): Promise<never> =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      const req: RpcRequest = { id, method, args };
      worker.postMessage(req);
    });

  const api: PhenoApi = {
    search: (q) => call('search', q),
    terms: (ids) => call('terms', ids),
    setCase: (c, o, x) => call('setCase', c, o, x),
    getCase: (c) => call('getCase', c),
    rank: (c) => call('rank', c),
    explain: (c, d) => call('explain', c, d),
    contradictions: (c) => call('contradictions', c),
    digest: (c) => call('digest', c),
    whatIf: {
      begin: (c) => call('whatIf.begin', c),
      flip: (id, to) => call('whatIf.flip', id, to),
      discard: () => call('whatIf.discard'),
      keep: () => call('whatIf.keep'),
    },
    classify: (q) => call('classify', q),
    cypher: (n) => call('cypher', n),
    ontology: () => call('ontology'),
    manifest: () => call('manifest'),
    console: (q, p) => call('console', q, p ?? null),
    agentTool: (n, i) => call('agentTool', n, i),
  };

  return {
    api,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
