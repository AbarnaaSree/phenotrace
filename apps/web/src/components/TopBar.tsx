import { useSyncExternalStore } from 'react';
import { Compass, FileCheck2, Terminal } from 'lucide-react';

interface Props {
  diseases: number | null;
  ready: boolean;
  networkCount: number;
  highlightNet: boolean;
  cypherOpen: boolean;
  onProof: () => void;
  onCypher: () => void;
  onTour: () => void;
}

function subscribeOnline(cb: () => void): () => void {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

/** Browser connectivity, so the bar says "offline" only when the device really is. */
function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

export function TopBar({ diseases, ready, networkCount, highlightNet, cypherOpen, onProof, onCypher, onTour }: Props) {
  const online = useOnline();
  return (
    <header className="topbar">
      <div className="brand">
        <strong>PhenoTrace</strong>
        <span className="ruo">Rare-disease phenotype graph on Relate, in your browser · <span className="nowrap">Research use only — not for diagnosis</span></span>
      </div>
      <span className="pill teal" data-testid="mode-pill">
        {diseases === null ? 'Orphanet CC-BY' : `Orphanet CC-BY · ${diseases.toLocaleString('en-US')} diseases`}
      </span>
      {!ready && <span className="pill" data-testid="locked-pill">Ranking unlocks in a few seconds</span>}
      <span className={`pill net num${highlightNet ? ' focus' : ''}`} data-testid="net-count" title="Requests that reached the network after the app became ready">
        {ready && networkCount === 0 && <span className="dot" aria-hidden />}Network since ready: {networkCount}{ready && !online ? ' · device offline' : ''}
      </span>
      <button className="btn" onClick={onProof}><FileCheck2 size={16} aria-hidden /> Proof</button>
      <button className="btn" aria-pressed={cypherOpen} onClick={onCypher}><Terminal size={16} aria-hidden /> Cypher</button>
      <button className="btn" disabled={!ready} onClick={onTour}><Compass size={16} aria-hidden /> Tour</button>
    </header>
  );
}
