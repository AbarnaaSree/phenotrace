import { PlayCircle } from 'lucide-react';
import type { PhenoApi } from '@contracts/worker-rpc';
import type { Workbench } from '../../state/workbench';
import { ContradictionBanner } from './ContradictionBanner';
import { FindingChips } from './FindingChips';
import { GeneStrip } from './GeneStrip';
import { PRESETS, PresetCards, reportedDisease } from './PresetCards';
import { ResultsTable } from './ResultsTable';
import { SearchBox } from './SearchBox';

interface Props {
  api: PhenoApi;
  wb: Workbench;
  searchReady: boolean;
  ready: boolean;
  /** Starts the hands-free demo. */
  onDemo: () => void;
}

function ResultsSkeleton() {
  return (
    <div className="results" aria-hidden>
      {Array.from({ length: 5 }, (_, i) => (
        <div className="resrow" key={i}>
          <div className="skeleton" style={{ height: 20, width: 24 }} />
          <div className="skeleton" style={{ height: 36 }} />
          <div className="skeleton" style={{ height: 20 }} />
        </div>
      ))}
    </div>
  );
}

export function CaseView({ api, wb, searchReady, ready, onDemo }: Props) {
  const onLoad = (p: (typeof PRESETS)[number]) => void wb.loadCase(p.observed, p.excluded, p.preset_id);
  const reportedId = reportedDisease(wb.presetId);
  return (
    <div className="case-grid">
      <div className="stack">
        {wb.obs.length === 0 && wb.excl.length === 0 && (
          <div className="demo-card" data-testid="demo-card">
            <div>
              <strong>See how it works</strong>
              <span className="muted">A hands-free demo, about 40 s, on the real graph in this tab: a case, Why, a what-if that rolls back, the Cypher, and the agent replay.</span>
            </div>
            <button className="btn primary" disabled={!ready} onClick={onDemo} data-testid="demo-start"><PlayCircle size={16} aria-hidden /> Play the demo</button>
          </div>
        )}
        <PresetCards ready={ready} activeId={wb.presetId} onLoad={onLoad} />
        <SearchBox
          api={api}
          enabled={searchReady}
          canAdd={ready}
          onAdd={(id, kind) => void wb.addTerm(id, kind)}
          onSearched={() => wb.noteQuery('search')}
        />
        <section aria-labelledby="chips-h">
          <h2 id="chips-h">Case findings</h2>
          <div style={{ marginTop: 8 }}>
            <FindingChips
              obs={wb.obs}
              excl={wb.excl}
              label={wb.label}
              disabled={!ready}
              onToggle={(id) => void wb.toggleTerm(id)}
              onRemove={(id) => void wb.removeTerm(id)}
            />
          </div>
        </section>
      </div>
      <div className="stack" aria-live="polite" aria-busy={wb.busy} data-testid="results-pane">
        <h2>Ranked diseases</h2>
        <ContradictionBanner items={wb.contradictions} label={wb.label} />
        {wb.error && <div className="banner crimson" role="alert">{wb.error}</div>}
        {!ready && <ResultsSkeleton />}
        {ready && !wb.rank && wb.contradictions.length === 0 && (
          <p className="muted">Pick a preset or add a present finding to see a ranking.</p>
        )}
        {ready && wb.rank && (
          <>
            <ResultsTable rank={wb.rank} observedCount={wb.obs.length} onWhy={wb.openWhy} reportedId={reportedId} />
            <GeneStrip genes={wb.rank.genes} />
          </>
        )}
      </div>
    </div>
  );
}
