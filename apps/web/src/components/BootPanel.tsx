import type { BootState } from '../state/boot';

const ORDER = ['download', 'ontology', 'phenotypes', 'diseases', 'warm'];

export function BootPanel({ boot }: { boot: BootState }) {
  const { progress, totals, ready } = boot;
  const known = totals.phenotypes !== null && totals.diseases !== null;
  const text = ready
    ? known
      ? `Ready. ${totals.phenotypes!.toLocaleString('en-US')} HPO phenotype terms and ${totals.diseases!.toLocaleString('en-US')} Orphanet diseases are loaded into Relate (WebAssembly) in this tab. No server: ranking, explanations and what-if run offline.`
      : 'Ready. The graph is loaded in this browser.'
    : known
      ? `Loading ${totals.phenotypes!.toLocaleString('en-US')} phenotype terms and ${totals.diseases!.toLocaleString('en-US')} diseases in this browser — no server`
      : 'Loading the phenotype graph in this browser — no server';
  const frac = ready ? 1 : progress && progress.total > 0 ? Math.min(1, (ORDER.indexOf(progress.stage) + progress.done / progress.total) / (ORDER.length - 1)) : 0;
  return (
    <div className={`bootpanel${ready ? ' ready' : ''}`} data-testid="boot-panel">
      <div>{text}</div>
      <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(frac * 100)} aria-label="Loading progress">
        <span style={{ width: '100%', transform: `scaleX(${frac})` }} />
      </div>
    </div>
  );
}
