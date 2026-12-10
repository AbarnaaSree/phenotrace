import { useEffect, useRef, useState } from 'react';
import { PRESETS } from '../case/PresetCards';
import type { Workbench } from '../../state/workbench';

interface Props {
  wb: Workbench;
  setCypherOpen: (v: boolean) => void;
  setHighlightNet: (v: boolean) => void;
  onClose: () => void;
  /** Hands-free demo: every step runs and advances by itself, ending on the agent replay. */
  autoplay?: boolean;
}

const STEPS = [
  { title: '1 of 5 · Load a case', body: 'We load the first published case profile. Present findings are teal, ruled-out findings are crimson. Every disease is ranked by one Cypher query on the graph.' },
  { title: '2 of 5 · Why', body: 'The top result opens in Why. The graph follows each finding along its IS_A path to the disease, and the parts add up to the score.' },
  { title: '3 of 5 · What-if', body: 'Start a what-if, click a finding to flip it, then press Discard (rollback). Or let us do it for you.' },
  { title: '4 of 5 · Cypher and network', body: 'The Cypher drawer shows the query that just ran. The counter in the top bar stays at its value: nothing leaves this browser.' },
  { title: '5 of 5 · Agent', body: 'Claude worked this case with six tools on the graph. Replay re-runs its 19 recorded tool calls here, in this tab, with no key and no network.' },
];

/** How long the hands-free demo stays on each step before moving on (ms). */
const DWELL = [6000, 8000, 2500, 6000];

export function Tour({ wb, setCypherOpen, setHighlightNet, onClose, autoplay = false }: Props) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(autoplay);
  const topId = wb.rank?.diseases[0]?.id ?? null;
  const ranRef = useRef<number>(-1);
  const whatIfDone = useRef(false);

  useEffect(() => {
    if (ranRef.current === step) return;
    if (step === 0) { ranRef.current = 0; wb.setStop('case'); void wb.loadCase(PRESETS[0].observed, PRESETS[0].excluded, PRESETS[0].preset_id); }
    if (step === 1 && topId) { ranRef.current = 1; wb.openWhy(topId); }
    if (step === 2) { ranRef.current = 2; wb.setStop('whatif'); }
    if (step === 3) { ranRef.current = 3; setCypherOpen(true); setHighlightNet(true); }
    if (step === 4) { ranRef.current = 4; setCypherOpen(false); setHighlightNet(false); wb.setStop('agent'); }
  });
  useEffect(() => () => setHighlightNet(false), [setHighlightNet]);

  const doItForMe = async (): Promise<void> => {
    setBusy(true);
    await wb.beginWhatIf();
    if (wb.obs[0]) await wb.toggleTerm(wb.obs[0]);
    await new Promise((r) => setTimeout(r, 1200));
    await wb.discardWhatIf();
    whatIfDone.current = true;
    setBusy(false);
  };

  // Hands-free: wait for each step's result, hold it on screen, then move on.
  useEffect(() => {
    if (!playing || busy) return;
    if (step === 0 && !topId) return;
    if (step === 1 && ranRef.current !== 1) return;
    if (step === 2 && !whatIfDone.current) {
      const t = setTimeout(() => void doItForMe(), 1500);
      return () => clearTimeout(t);
    }
    if (step === 4) {
      // The replay button belongs to the Agent view; press it once that view has rendered.
      const t = setTimeout(() => {
        document.querySelector<HTMLButtonElement>('[data-testid="agent-replay"]:not([disabled])')?.click();
        setPlaying(false);
      }, 1200);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setStep((s) => s + 1), DWELL[step]);
    return () => clearTimeout(t);
    // Deliberately not keyed on wb: it changes on every render, which would restart the timers.
  }, [playing, busy, step, topId]);

  const s = STEPS[step];
  return (
    <div className="tour" role="dialog" aria-label={autoplay ? 'How it works demo' : 'Guided tour'} data-testid="tour">
      <h3>{s.title}</h3>
      <p>{s.body}</p>
      {autoplay && (
        <div className="bar" role="progressbar" aria-label="Demo progress" aria-valuemin={0} aria-valuemax={STEPS.length} aria-valuenow={step + 1}>
          <span style={{ width: '100%', transform: `scaleX(${(step + 1) / STEPS.length})` }} />
        </div>
      )}
      <div className="row">
        {autoplay && step < STEPS.length - 1 && (
          <button className="btn" onClick={() => setPlaying((p) => !p)} data-testid="demo-pause">{playing ? 'Pause' : 'Play'}</button>
        )}
        {step === 2 && !playing && <button className="btn" disabled={busy || wb.whatIf.open} onClick={() => void doItForMe()}>Do it for me</button>}
        <button className="btn" disabled={step === 0 || playing} onClick={() => setStep(step - 1)}>Back</button>
        {step < STEPS.length - 1
          ? <button className="btn primary" disabled={(step === 1 && !topId) || playing} onClick={() => setStep(step + 1)}>Next</button>
          : <button className="btn primary" onClick={onClose}>Done</button>}
        <button className="btn" onClick={onClose}>Close (Esc)</button>
      </div>
    </div>
  );
}
