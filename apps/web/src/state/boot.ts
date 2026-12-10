import { useEffect, useRef, useState } from 'react';
import type { BootStage, SeedManifest, StoreInfo, WorkerEvent } from '@contracts/worker-rpc';
import type { ApiHandle } from '../rpc';

export interface BootState {
  searchReady: boolean;
  ready: boolean;
  manifest: SeedManifest | null;
  progress: { stage: BootStage; done: number; total: number } | null;
  /** Largest known term and disease totals, from progress events or the manifest. */
  totals: { phenotypes: number | null; diseases: number | null };
  secondaryTab: boolean;
  dead: string | null;
  toast: string | null;
  workerNetwork: number;
  readyAt: number | null;
  /** The OPFS store and how this load reached it; null until ready or on an in-memory copy. */
  store: (StoreInfo & { warm: boolean; ms: number }) | null;
  dismissToast: () => void;
}

export function useBoot(handle: ApiHandle): BootState {
  const [s, setS] = useState<Omit<BootState, 'dismissToast'>>({
    searchReady: false, ready: false, manifest: null, progress: null,
    totals: { phenotypes: null, diseases: null },
    secondaryTab: false, dead: null, toast: null, workerNetwork: 0, readyAt: null, store: null,
  });
  const handleRef = useRef(handle);

  useEffect(() => {
    const onEvent = (e: WorkerEvent): void => {
      setS((p) => {
        switch (e.type) {
          case 'progress': {
            const totals = { ...p.totals };
            if (e.stage === 'phenotypes' || e.stage === 'ontology') totals.phenotypes = e.total;
            if (e.stage === 'diseases') totals.diseases = e.total;
            return { ...p, progress: { stage: e.stage, done: e.done, total: e.total }, totals };
          }
          case 'phase': return { ...p, searchReady: true };
          case 'ready':
            return {
              ...p, searchReady: true, ready: true, manifest: e.manifest, readyAt: performance.now(),
              store: e.store ? { ...e.store, warm: e.warm, ms: e.ms } : null,
              totals: { phenotypes: e.manifest.counts.phenotypes ?? null, diseases: e.manifest.counts.diseases ?? null },
            };
          case 'secondaryTab': return { ...p, secondaryTab: true };
          case 'dead': return { ...p, dead: e.message };
          case 'timeout': return { ...p, toast: `The graph engine took too long on "${e.method}". Try again.` };
          case 'whatIfAborted': return { ...p, toast: e.message };
          case 'network': return { ...p, workerNetwork: e.count };
          case 'error': return { ...p, toast: e.message };
        }
      });
    };
    return handleRef.current.subscribe(onEvent);
  }, []);

  return { ...s, dismissToast: () => setS((p) => ({ ...p, toast: null })) };
}

/** Requests that reached the network from the page after `ready` (service-worker hits excluded). */
export function usePageNetworkCount(readyAt: number | null): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (readyAt === null || typeof PerformanceObserver === 'undefined') return;
    const obs = new PerformanceObserver((list) => {
      const fresh = list
        .getEntries()
        .filter((e) => e.startTime >= readyAt && (e as PerformanceResourceTiming).workerStart === 0);
      if (fresh.length) setCount((c) => c + fresh.length);
    });
    obs.observe({ type: 'resource', buffered: true });
    return () => obs.disconnect();
  }, [readyAt]);
  return count;
}
