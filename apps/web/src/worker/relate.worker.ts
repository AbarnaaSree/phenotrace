// TEMPORARY mock worker. The engine owner replaces this whole folder.
// Transport: requests {id, method, args} -> {id, ok, value|error}; events are bare WorkerEvents.
import type { RpcRequest, RpcResponse, WorkerEvent } from '@contracts/worker-rpc';
import { createMockApi } from '../rpc/mock';

const api = createMockApi();
const post = (m: RpcResponse | WorkerEvent): void => self.postMessage(m);

function resolve(method: string): (...args: unknown[]) => Promise<unknown> {
  const [head, tail] = method.split('.');
  const target = (tail ? (api as unknown as Record<string, Record<string, unknown>>)[head] : api) as unknown as Record<string, unknown>;
  const fn = target?.[tail ?? head];
  if (typeof fn !== 'function') throw new Error(`Unknown method ${method}`);
  return fn as (...args: unknown[]) => Promise<unknown>;
}

self.onmessage = (e: MessageEvent<RpcRequest>) => {
  const { id, method, args } = e.data;
  resolve(method)(...args).then(
    (value) => post({ id, ok: true, value }),
    (err: unknown) => post({ id, ok: false, error: err instanceof Error ? err.message : String(err) }),
  );
};

async function boot(): Promise<void> {
  const manifest = await api.manifest();
  const t0 = Date.now();
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const stages = [
    ['download', 1], ['ontology', manifest.counts.phenotypes], ['phenotypes', manifest.counts.phenotypes],
  ] as const;
  for (const [stage, total] of stages) {
    for (let i = 1; i <= 4; i++) {
      post({ type: 'progress', stage, done: Math.round((total * i) / 4), total });
      await sleep(120);
    }
  }
  post({ type: 'phase', search: true });
  const total = manifest.counts.diseases;
  for (let i = 1; i <= 4; i++) {
    post({ type: 'progress', stage: 'diseases', done: Math.round((total * i) / 4), total });
    await sleep(200);
  }
  post({ type: 'ready', manifest, warm: false, ms: Date.now() - t0 });
}

void boot();
