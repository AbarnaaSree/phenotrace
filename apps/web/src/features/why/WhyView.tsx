import { useEffect, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import type { Explanation, ExplainLane, PhenoApi, RankResult } from '@contracts/worker-rpc';
import { CASE_ID } from '../../state/constants';
import { plain, signed } from '../../state/format';
import type { Workbench } from '../../state/workbench';
import { PathGraph } from './PathGraph';

function Lane({ lane, wb, disease, genes }: { lane: ExplainLane; wb: Workbench; disease: string; genes: string }) {
  const k = lane.path.length - 1;
  const excl = lane.dir === 'disease_excludes';
  const hop = excl ? 'profile rules this out' : k === 0 ? 'exact match' : `IS_A ×${k} ${lane.dir}`;
  return (
    <div className={`lane${excl ? ' excl-lane' : ''}`} data-testid="lane">
      <div className="node teal"><span className="muted">Finding</span><b>{wb.label(lane.obs)}</b></div>
      <ArrowRight className="arrow" size={16} aria-hidden />
      <span className={`hopchip${excl ? ' crimson' : ''}`}>{hop}</span>
      <ArrowRight className="arrow" size={16} aria-hidden />
      <div className={`node${excl ? ' crimson' : ''}`}>
        <span className="muted">{excl ? 'Excluded in profile' : 'Matched annotation'}</span>
        <b>{wb.label(lane.matched)}</b>
        {lane.freq !== null && <span className="num">frequency {Math.round(lane.freq * 100)}%</span>}
      </div>
      <ArrowRight className="arrow" size={16} aria-hidden />
      <div className={`node disease`}><span className="muted">Disease</span><b>{disease}</b></div>
      <ArrowRight className="arrow" size={16} aria-hidden />
      <div className="node"><span className="muted">Associated genes</span><b>{genes || 'none listed'}</b></div>
      <div className={`contrib${lane.delta < 0 ? ' neg' : ''}`} data-testid="contrib">{signed(lane.delta)}</div>
    </div>
  );
}

interface Props {
  api: PhenoApi;
  wb: Workbench;
  rank: RankResult | null;
  ready: boolean;
}

export function WhyView({ api, wb, rank, ready }: Props) {
  const [ex, setEx] = useState<Explanation | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // With no explicit pick, explain the top-ranked disease instead of showing an empty page.
  const id = wb.whyDisease ?? rank?.diseases[0]?.id ?? null;
  const { ensureTerms, noteQuery } = wb;

  useEffect(() => {
    if (!ready || !id) return;
    let live = true;
    api.explain(CASE_ID, id).then((e) => {
      if (!live) return;
      setEx(e);
      noteQuery('explain');
      ensureTerms([...e.lanes.flatMap((l) => [l.obs, l.matched, ...l.path]), ...e.penalties.map((p) => p.excl)]);
    }).catch((e: unknown) => live && setErr(e instanceof Error ? e.message : String(e)));
    return () => { live = false; };
  }, [api, id, ready, rank, ensureTerms, noteQuery]);

  if (!id) {
    return (
      <div className="stack">
        <h2>Why this ranking</h2>
        <p className="muted">Load a published case or add findings on the Case step; this page then shows how each finding connects to a disease.</p>
        <button className="btn" onClick={() => wb.setStop('case')}>Go to Case</button>
      </div>
    );
  }
  const row = rank?.diseases.find((d) => d.id === id);
  const genes = row?.genes.join(', ') ?? '';
  const name = row?.name ?? id;
  const laneSum = ex?.lanes.reduce((s, l) => s + l.delta, 0) ?? 0;
  const penSum = ex?.penalties.reduce((s, p) => s + p.pen, 0) ?? 0;

  return (
    <div className="stack">
      <h2>Why {name} scores {ex ? plain(ex.score) : '...'}</h2>
      {err && <div className="banner crimson" role="alert">{err}</div>}
      {ex && (
        <>
          <div className={`replay${ex.replayOk ? '' : ' bad'}`} data-testid="replay">
            <Check size={16} aria-hidden style={{ verticalAlign: -3 }} /> baseline {plain(ex.baseline)} + lanes {signed(laneSum)} + penalties {signed(penSum)} = score {plain(ex.score)} {ex.replayOk ? '✓' : '(does not add up)'}
          </div>
          <PathGraph ex={ex} label={wb.label} disease={name} />
          <h3>Per-finding contributions</h3>
          <section>
            {ex.lanes.length === 0 && <p className="muted">No finding matched this disease.</p>}
            {ex.lanes.map((l) => <Lane key={l.obs} lane={l} wb={wb} disease={name} genes={genes} />)}
            {ex.penalties.map((p) => (
              <div className="lane" key={p.excl} data-testid="penalty-lane">
                <div className="node crimson"><span>Ruled out</span><b>{wb.label(p.excl)}</b></div>
                <ArrowRight className="arrow" size={16} aria-hidden />
                <span className="hopchip crimson">profile expects it</span>
                <ArrowRight className="arrow" size={16} aria-hidden />
                <div className="node disease"><span className="muted">Disease</span><b>{name}</b></div>
                <div className="contrib neg">{signed(p.pen)}</div>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
