import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { BootPanel } from './components/BootPanel';
import { LeftRail } from './components/LeftRail';
import { TopBar } from './components/TopBar';
import { CaseView } from './features/case/CaseView';
import { CypherDrawer } from './features/cypher-drawer/CypherDrawer';
import { ProofModal } from './features/proof/ProofModal';
import { Tour } from './features/tour/Tour';
import { WhatIfView } from './features/whatif/WhatIfView';
import { WhyView } from './features/why/WhyView';
import { GraphView } from './features/graph/GraphView';
import { AgentView } from './features/agent/AgentView';
import { createApi } from './rpc';
import { useBoot, usePageNetworkCount } from './state/boot';
import { useWorkbench } from './state/workbench';

export function App() {
  const handle = useMemo(() => createApi(), []);
  // M0 receipts (scripts/m0): `?m0` exposes the RPC handle to the measurement script. Same-origin only; no data leaves.
  if (new URLSearchParams(location.search).has('m0')) (window as unknown as { __pt: typeof handle }).__pt = handle;
  const { api } = handle;
  const boot = useBoot(handle);
  const wb = useWorkbench(api);
  const pageNet = usePageNetworkCount(boot.readyAt);
  const [cypherOpen, setCypherOpen] = useState(false);
  const [proofOpen, setProofOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [demo, setDemo] = useState(false);
  const [highlightNet, setHighlightNet] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      if (proofOpen) setProofOpen(false);
      else if (tourOpen) setTourOpen(false);
      else if (cypherOpen) setCypherOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [proofOpen, tourOpen, cypherOpen]);

  return (
    <div className="app">
      <TopBar
        diseases={boot.manifest?.counts.diseases ?? null}
        ready={boot.ready}
        networkCount={pageNet + boot.workerNetwork}
        highlightNet={highlightNet}
        cypherOpen={cypherOpen}
        onProof={() => setProofOpen(true)}
        onCypher={() => setCypherOpen((v) => !v)}
        onTour={() => { setDemo(false); setTourOpen(true); }}
      />
      <div className="banners">
        {boot.secondaryTab && <div className="banner" role="status">Open in another tab: this tab is a temporary copy.</div>}
        {boot.dead && <div className="banner crimson" role="alert">The graph engine stopped. Reload the page.</div>}
      </div>
      <div className="body">
        <LeftRail stop={wb.stop} onStop={wb.setStop} observed={wb.obs.length} excluded={wb.excl.length} />
        <main className="main">
          <BootPanel boot={boot} />
          {wb.stop === 'case' && <CaseView api={api} wb={wb} searchReady={boot.searchReady} ready={boot.ready} onDemo={() => { setDemo(true); setTourOpen(true); }} />}
          {wb.stop === 'why' && <WhyView api={api} wb={wb} rank={wb.rank} ready={boot.ready} />}
          {wb.stop === 'whatif' && <WhatIfView api={api} wb={wb} ready={boot.ready} />}
          {wb.stop === 'graph' && <GraphView api={api} ready={boot.ready} />}
          {wb.stop === 'agent' && <AgentView api={api} ready={boot.ready} />}
        </main>
      </div>
      <footer className="credits" data-testid="credits">
        This product is using the{' '}
        <a href="https://hpo.jax.org/" target="_blank" rel="noreferrer">Human Phenotype Ontology</a>
        {boot.manifest?.inputs['hp.json']?.version ? ` (release ${boot.manifest.inputs['hp.json'].version})` : ''}
        {' '}· Köhler et al., Nucleic Acids Res. 2014 · Disease annotations from{' '}
        <a href="https://www.orpha.net" target="_blank" rel="noreferrer">Orphanet</a>, CC BY 4.0
      </footer>
      {cypherOpen && <CypherDrawer api={api} last={wb.lastQuery} onClose={() => setCypherOpen(false)} />}
      {proofOpen && <ProofModal onClose={() => setProofOpen(false)} />}
      {tourOpen && boot.ready && (
        <Tour key={demo ? 'demo' : 'tour'} autoplay={demo} wb={wb} setCypherOpen={setCypherOpen} setHighlightNet={setHighlightNet} onClose={() => setTourOpen(false)} />
      )}
      {boot.toast && (
        <div className="toast banner crimson" role="status">
          <span>{boot.toast}</span>
          <button className="btn small" onClick={boot.dismissToast} aria-label="Dismiss message"><X size={14} aria-hidden /></button>
        </div>
      )}
    </div>
  );
}
