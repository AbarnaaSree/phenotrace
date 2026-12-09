import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import summaryJson from '../../data/summary.json';

interface Est { est: number; lo: number; hi: number }
interface SystemRow { id: string; name: string; n: number; r1: Est; r5: Est; r10: Est; mrr10: Est }
interface Summary {
  status: string;
  mode: string;
  systems: SystemRow[];
  d12_sentence: string;
  note?: string;
  n_cases?: number;
  n_papers?: number;
  split?: string;
  prereg_tag?: string;
  regime?: string;
  verdict?: string;
}

const summary = summaryJson as Summary;
const fmt = (e: Est): string => `${e.est.toFixed(3)} (${e.lo.toFixed(3)} to ${e.hi.toFixed(3)})`;

export function ProofModal({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLElement>('button')?.focus(), []);

  const trap = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Tab') return;
    const f = ref.current?.querySelectorAll<HTMLElement>('button, [href]');
    if (!f || f.length === 0) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const pending = summary.status === 'pending' || summary.systems.length === 0;
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="proof-h" ref={ref} onKeyDown={trap}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="proof-h">Proof: benchmark on published case reports (Mode {summary.mode})</h2>
          <button className="btn small" onClick={onClose} aria-label="Close proof"><X size={14} aria-hidden /> Close</button>
        </div>
        {pending ? (
          <p data-testid="proof-pending"><strong>Benchmark not yet run</strong>{summary.note ? `. ${summary.note}` : ''}</p>
        ) : (
          <>
            <p className="muted num">
              {summary.n_cases} cases from {summary.n_papers} papers · split {summary.split} · regime {summary.regime} · pre-registration tag <span className="mono">{summary.prereg_tag}</span>
            </p>
            {summary.verdict && <p data-testid="proof-verdict"><strong>{summary.verdict}</strong></p>}
            <table data-testid="proof-table">
              <thead><tr><th>System</th><th>n</th><th>Recall at 1 (95% CI)</th><th>Recall at 5</th><th>Recall at 10</th><th>MRR at 10</th></tr></thead>
              <tbody>
                {summary.systems.map((s) => (
                  <tr key={s.id}><td>{s.name}</td><td>{s.n}</td><td>{fmt(s.r1)}</td><td>{fmt(s.r5)}</td><td>{fmt(s.r10)}</td><td>{fmt(s.mrr10)}</td></tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <p data-testid="d12">{summary.d12_sentence}</p>
      </div>
    </div>
  );
}
