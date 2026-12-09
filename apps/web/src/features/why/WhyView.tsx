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
  // Explain the picked disease while it is still in the ranking; otherwise the top result (never an empty page).
  const picked = wb.whyDisease && rank?.diseases.some((d) => d.id === wb.whyDisease) ? wb.whyDisease : null;
  const id = picked ?? rank?.diseases[0]?.id ?? null;
  const { ensureTerms, noteQuery } = wb;

  useEffect(() => {
    if (!ready || !id) return;
    let live = true;
    setErr(null);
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
  // Never draw the previous disease's explanation under a new heading while the next one loads.
  const shown = ex && ex.diseaseId === id ? ex : null;
  const laneSum = shown?.lanes.reduce((s, l) => s + l.delta, 0) ?? 0;
  const penSum = shown?.penalties.reduce((s, p) => s + p.pen, 0) ?? 0;

  return (
    <div className="stack">
      <h2>Why {name} scores {shown ? plain(shown.score) : '...'}</h2>
      {err && <div className="banner crimson" role="alert">{err}</div>}
      {shown && (
        <>
          <div className={`replay${shown.replayOk ? '' : ' bad'}`} data-testid="replay">
            <Check size={16} aria-hidden style={{ verticalAlign: -3 }} /> baseline {plain(shown.baseline)} + lanes {signed(laneSum)} + penalties {signed(penSum)} = score {plain(shown.score)} {shown.replayOk ? '✓' : '(does not add up)'}
          </div>
          <PathGraph ex={shown} label={wb.label} disease={name} />
          <h3>Per-finding contributions</h3>
          <section>
            {shown.lanes.length === 0 && <p className="muted">No finding matched this disease.</p>}
            {shown.lanes.map((l) => <Lane key={l.obs} lane={l} wb={wb} disease={name} genes={genes} />)}
            {shown.penalties.map((p) => (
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
