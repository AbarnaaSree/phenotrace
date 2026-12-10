import { useEffect, useRef, useState } from 'react';
import { PRESETS } from '../case/PresetCards';
import type { Workbench } from '../../state/workbench';

interface Props {
  wb: Workbench;
  setCypherOpen: (v: boolean) => void;
  setHighlightNet: (v: boolean) => void;
  onClose: () => void;
}

const STEPS = [
  { title: '1 of 4 · Load a case', body: 'We load the first published case profile. Present findings are teal, ruled-out findings are crimson.' },
  { title: '2 of 4 · Why', body: 'The top result opens in Why. The graph follows each finding along its IS_A path to the disease, and the parts add up to the score.' },
  { title: '3 of 4 · What-if', body: 'Start a what-if, click a finding to flip it, then press Discard (rollback). Or let us do it for you.' },
  { title: '4 of 4 · Cypher and network', body: 'The Cypher drawer shows the query that just ran. The counter in the top bar stays at its value: nothing leaves this browser.' },
];

export function Tour({ wb, setCypherOpen, setHighlightNet, onClose }: Props) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const topId = wb.rank?.diseases[0]?.id ?? null;
  const ranRef = useRef<number>(-1);

  useEffect(() => {
    if (ranRef.current === step) return;
    if (step === 0) { ranRef.current = 0; wb.setStop('case'); void wb.loadCase(PRESETS[0].observed, PRESETS[0].excluded, PRESETS[0].preset_id); }
    if (step === 1 && topId) { ranRef.current = 1; wb.openWhy(topId); }
    if (step === 2) { ranRef.current = 2; wb.setStop('whatif'); }
    if (step === 3) { ranRef.current = 3; setCypherOpen(true); setHighlightNet(true); }
  });
  useEffect(() => () => setHighlightNet(false), [setHighlightNet]);

  const doItForMe = async (): Promise<void> => {
    setBusy(true);
    await wb.beginWhatIf();
    if (wb.obs[0]) await wb.toggleTerm(wb.obs[0]);
    await new Promise((r) => setTimeout(r, 700));
    await wb.discardWhatIf();
    setBusy(false);
  };

  const s = STEPS[step];
  return (
    <div className="tour" role="dialog" aria-label="Guided tour" data-testid="tour">
      <h3>{s.title}</h3>
      <p>{s.body}</p>
      <div className="row">
        {step === 2 && <button className="btn" disabled={busy || wb.whatIf.open} onClick={() => void doItForMe()}>Do it for me</button>}
        <button className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
        {step < STEPS.length - 1
          ? <button className="btn primary" disabled={step === 1 && !topId} onClick={() => setStep(step + 1)}>Next</button>
          : <button className="btn primary" onClick={onClose}>Done</button>}
        <button className="btn" onClick={onClose}>Close (Esc)</button>
      </div>
    </div>
  );
}
