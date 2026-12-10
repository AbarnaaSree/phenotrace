import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Contradiction, HpoId, PhenoApi, QueryName, RankResult, TermInfo, WhatIfDiscardResult,
} from '@contracts/worker-rpc';
import { CASE_ID } from './constants';

export type Stop = 'case' | 'why' | 'whatif' | 'graph' | 'agent';

export interface WhatIfState {
  baseRank: RankResult | null;
  result: WhatIfDiscardResult | null;
  open: boolean;
}

export interface Workbench {
  obs: HpoId[];
  excl: HpoId[];
  rank: RankResult | null;
  contradictions: Contradiction[];
  busy: boolean;
  error: string | null;
  presetId: string | null;
  stop: Stop;
  whyDisease: string | null;
  lastQuery: QueryName | null;
  whatIf: WhatIfState;
  label: (id: HpoId) => string;
  info: (id: HpoId) => TermInfo | undefined;
  ensureTerms: (ids: HpoId[]) => void;
  setStop: (s: Stop) => void;
  noteQuery: (q: QueryName) => void;
  loadCase: (obs: HpoId[], excl: HpoId[], presetId: string | null) => Promise<void>;
  addTerm: (id: HpoId, kind: 'obs' | 'excl') => Promise<void>;
  toggleTerm: (id: HpoId) => Promise<void>;
  removeTerm: (id: HpoId) => Promise<void>;
  openWhy: (diseaseId: string) => void;
  beginWhatIf: () => Promise<void>;
  discardWhatIf: () => Promise<void>;
  keepWhatIf: () => Promise<void>;
}

const IDLE_WHATIF: WhatIfState = { baseRank: null, result: null, open: false };
const without = (xs: HpoId[], id: HpoId): HpoId[] => xs.filter((x) => x !== id);

export function useWorkbench(api: PhenoApi): Workbench {
  const [obs, setObs] = useState<HpoId[]>([]);
  const [excl, setExcl] = useState<HpoId[]>([]);
  const [rank, setRank] = useState<RankResult | null>(null);
  const [contradictions, setContradictions] = useState<Contradiction[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [stop, setStop] = useState<Stop>('case');
  const [whyDisease, setWhyDisease] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState<QueryName | null>(null);
  const [whatIf, setWhatIf] = useState<WhatIfState>(IDLE_WHATIF);
  const terms = useRef(new Map<HpoId, TermInfo>());
  const [, bump] = useState(0);
  const seq = useRef(0);
  const txOpen = useRef(false);
  const state = useRef({ obs, excl, whatIf });
  state.current = { obs, excl, whatIf };

  const ensureTerms = useCallback((ids: HpoId[]) => {
    const missing = ids.filter((id) => !terms.current.has(id));
    if (!missing.length) return;
    void api.terms(missing).then((got) => {
      got.forEach((t) => terms.current.set(t.hpo_id, t));
      bump((n) => n + 1);
    });
  }, [api]);

  /** Contradictions first; rank only when there are none. */
  const refresh = useCallback(async (): Promise<void> => {
    const mine = ++seq.current;
    setBusy(true);
    try {
      const c = await api.getCase(CASE_ID);
      const contra = await api.contradictions(CASE_ID);
      if (mine !== seq.current) return;
      setObs(c.obs);
      setExcl(c.excl);
      setContradictions(contra);
      setLastQuery('contradictions');
      ensureTerms([...c.obs, ...c.excl, ...contra.flatMap((x) => x.path)]);
      if (contra.length === 0 && c.obs.length > 0) {
        const r = await api.rank(CASE_ID);
        if (mine !== seq.current) return;
        setRank(r);
        setLastQuery('rank');
      } else {
        setRank(null);
      }
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mine === seq.current) setBusy(false);
    }
  }, [api, ensureTerms]);

  const writeCase = useCallback(async (o: HpoId[], x: HpoId[]): Promise<void> => {
    setObs(o);
    setExcl(x);
    setBusy(true);
    try {
      await api.setCase(CASE_ID, o, x);
      setLastQuery('set_case');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      await refresh(); // re-reads the stored case, so the chips match the graph even after a failed write
    }
  }, [api, refresh]);

  const loadCase = useCallback(async (o: HpoId[], x: HpoId[], pid: string | null) => {
    setPresetId(pid);
    await writeCase(o, x);
  }, [writeCase]);

  const addTerm = useCallback(async (id: HpoId, kind: 'obs' | 'excl') => {
    const { obs: o, excl: x } = state.current;
    const o2 = without(o, id);
    const x2 = without(x, id);
    await writeCase(kind === 'obs' ? [...o2, id] : o2, kind === 'excl' ? [...x2, id] : x2);
  }, [writeCase]);

  const flipLive = useCallback(async (id: HpoId, to: 'observed' | 'excluded') => {
    setBusy(true);
    try {
      await api.whatIf.flip(id, to);
      setLastQuery('flip');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      await refresh();
    }
  }, [api, refresh]);

  const toggleTerm = useCallback(async (id: HpoId) => {
    const { obs: o, excl: x } = state.current;
    const toExcluded = o.includes(id);
    if (txOpen.current) return flipLive(id, toExcluded ? 'excluded' : 'observed');
    await writeCase(toExcluded ? without(o, id) : [...o, id].filter((v, i, a) => a.indexOf(v) === i),
      toExcluded ? [...x, id] : without(x, id));
  }, [flipLive, writeCase]);

  const removeTerm = useCallback(async (id: HpoId) => {
    const { obs: o, excl: x } = state.current;
    await writeCase(without(o, id), without(x, id));
  }, [writeCase]);

  const beginWhatIf = useCallback(async () => {
    try {
      const base = await api.rank(CASE_ID);
      await api.whatIf.begin(CASE_ID);
      txOpen.current = true;
      setWhatIf({ baseRank: base, result: null, open: true });
      setLastQuery('flip');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api]);

  const discardWhatIf = useCallback(async () => {
    try {
      const result = await api.whatIf.discard();
      txOpen.current = false;
      setWhatIf({ baseRank: null, result, open: false });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api, refresh]);

  const keepWhatIf = useCallback(async () => {
    try {
      await api.whatIf.keep();
      txOpen.current = false;
      setWhatIf(IDLE_WHATIF);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api, refresh]);

  const openWhy = useCallback((diseaseId: string) => {
    setWhyDisease(diseaseId);
    setStop('why');
  }, []);

  useEffect(() => () => { seq.current++; }, []);

  return {
    obs, excl, rank, contradictions, busy, error, presetId, stop, whyDisease, lastQuery, whatIf,
    label: (id) => terms.current.get(id)?.plain ?? id,
    info: (id) => terms.current.get(id),
    ensureTerms, setStop, noteQuery: setLastQuery, loadCase, addTerm, toggleTerm, removeTerm,
    openWhy, beginWhatIf, discardWhatIf, keepWhatIf,
  };
}
