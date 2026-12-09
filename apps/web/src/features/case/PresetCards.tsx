import presetsJson from '../../data/presets.json';
import { findingsSummary } from '../../state/format';

export interface Preset {
  preset_id: string;
  title: string;
  observed: string[];
  excluded: string[];
  target_id: string;
  target_gene: string;
  citation: string;
}

/** Shown first: its top results match through IS_A hops and ruled-out penalties, so one click shows the whole graph walk. */
const FEATURED = 'p2';

export const PRESETS = [...(presetsJson as Preset[])].sort(
  (a, b) => Number(b.preset_id === FEATURED) - Number(a.preset_id === FEATURED),
);

/** The disease the source paper reported for a loaded preset, or null for a hand-built case. */
export function reportedDisease(presetId: string | null): string | null {
  return PRESETS.find((p) => p.preset_id === presetId)?.target_id ?? null;
}

interface Props {
  ready: boolean;
  activeId: string | null;
  onLoad: (p: Preset) => void;
}

export function PresetCards({ ready, activeId, onLoad }: Props) {
  return (
    <section aria-labelledby="presets-h">
      <h2 id="presets-h">Published case profiles</h2>
      <div className="presets" style={{ marginTop: 8 }}>
        {PRESETS.map((p) => {
          const active = activeId === p.preset_id;
          return (
            <div key={p.preset_id} style={{ display: 'grid', gap: 4 }}>
              <button
                className="card"
                disabled={!ready}
                aria-pressed={active}
                onClick={() => onLoad(p)}
                data-testid="preset-card"
              >
                <span className="title">{p.title}</span>
                <span className="muted num">{findingsSummary(p.observed.length, p.excluded.length)}</span>
                <span className="mono muted cite">{p.citation}</span>
              </button>
              {active && (
                <button className="btn small" onClick={() => onLoad(p)}>Reset preset</button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
