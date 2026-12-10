import { useEffect, useState } from 'react';
import { Check, GitBranch } from 'lucide-react';
import type { PhenoApi } from '@contracts/worker-rpc';
import { ContradictionBanner } from '../case/ContradictionBanner';
import { FindingChips } from '../case/FindingChips';
import { reportedDisease } from '../case/PresetCards';
import { ResultsTable, type RowDelta } from '../case/ResultsTable';
import { findingsSummary } from '../../state/format';
import type { Workbench } from '../../state/workbench';

const TYPE_WORDS: Record<string, string> = { r: 'read', w: 'write', rw: 'read and write', s: 'schema' };

function useFlipBadge(api: PhenoApi, open: boolean): string | null {
  const [badge, setBadge] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    api.cypher('flip').then((q) => api.classify(q)).then((c) => {
      if (live) setBadge(`${c.queryType} (${TYPE_WORDS[c.queryType] ?? c.queryType})`);
    }).catch(() => live && setBadge('unknown'));
    return () => { live = false; };
  }, [api, open]);
  return badge;
}

function computeDeltas(wb: Workbench): Map<string, RowDelta> {
  const out = new Map<string, RowDelta>();
  const base = wb.whatIf.baseRank;
  if (!base || !wb.rank) return out;
  const before = new Map(base.diseases.map((d) => [d.id, d.rank]));
  for (const d of wb.rank.diseases) {
    const b = before.get(d.id);
    // Pessimistic ranks only: a reshuffle inside a tie group keeps the same rank, so it reads as no change.
    out.set(d.id, { move: b === undefined ? 'new' : b - d.rank === 0 ? 0 : b - d.rank });
  }
  return out;
}

function movedSummary(deltas: Map<string, RowDelta>, wb: Workbench): string {
  const moved = [...deltas.entries()].filter(([, d]) => d.move !== 0);
  if (!wb.whatIf.open) return '';
  if (moved.length === 0) return 'No disease changed rank.';
  return `${moved.length} ${moved.length === 1 ? 'disease' : 'diseases'} changed rank.`;
}

interface Props {
  api: PhenoApi;
  wb: Workbench;
  ready: boolean;
}

export function WhatIfView({ api, wb, ready }: Props) {
  const { open, result } = wb.whatIf;
  const badge = useFlipBadge(api, open);
  const deltas = computeDeltas(wb);
  const canStart = ready && wb.obs.length > 0 && wb.contradictions.length === 0 && !open;

  return (
    <div className="stack">
      <h2>What if a finding were different?</h2>
      {!open && (
        <div className="row">
          <button className="btn primary" disabled={!canStart} onClick={() => void wb.beginWhatIf()}>
            <GitBranch size={16} aria-hidden /> Start what-if
          </button>
          {!canStart && <span className="muted">Load a preset on the Case step first.</span>}
        </div>
      )}
      {open && (
        <div className="banner teal" role="status" data-testid="tx-banner">
          <strong>Relate transaction open · nothing saved yet</strong>
          <span className="pill" title="Relate db.classify on the flip query: it writes, so it runs inside this transaction">classify: {badge ?? '...'}</span>
          <span className="grow" />
          <button className="btn danger" onClick={() => void wb.discardWhatIf()}>Discard (rollback)</button>
          <button className="btn" onClick={() => void wb.keepWhatIf()}>Keep (commit)</button>
        </div>
      )}
      {result && !open && (
        <div className={`banner ${result.identical ? 'teal' : 'crimson'}`} role="status" data-testid="identical">
          <Check size={16} aria-hidden />
          <span>
            <strong>Rolled back.</strong> Stored case {result.identical ? 'identical ✓' : 'not identical'} · {findingsSummary(result.after.observed, result.after.excluded)} · ranking digest{' '}
            <span className="mono">{result.after.rankingHash}</span> {result.identical ? 'matches' : 'differs from'} <span className="mono">{result.before.rankingHash}</span> before
          </span>
        </div>
      )}
      <FindingChips obs={wb.obs} excl={wb.excl} label={wb.label} disabled={!open} onToggle={(id) => void wb.toggleTerm(id)} />
      {open && <p className="muted">Click a finding to flip it between present and ruled out.</p>}
      <ContradictionBanner items={wb.contradictions} label={wb.label} />
      <div aria-live="polite">
        <span className="sr-only">{movedSummary(deltas, wb)}</span>
        {wb.rank && <ResultsTable rank={wb.rank} observedCount={wb.obs.length} deltas={open ? deltas : undefined} onWhy={wb.openWhy}
          reportedId={reportedDisease(wb.presetId)} />}
      </div>
    </div>
  );
}
