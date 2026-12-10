import type { RankResult } from '@contracts/worker-rpc';
import { NO_STRONG_MATCH_THRESHOLD } from '../../state/constants';
import { plain, rankLabel, tiedNote } from '../../state/format';

export interface RowDelta {
  /** Positive = moved up by pessimistic rank. */
  move: number | 'new' | 0;
}

interface Props {
  rank: RankResult;
  observedCount: number;
  deltas?: Map<string, RowDelta>;
  onWhy?: (diseaseId: string) => void;
  /** The disease the source paper reported for the loaded published case. */
  reportedId?: string | null;
}

function DeltaText({ d }: { d: RowDelta | undefined }) {
  if (!d) return null;
  if (d.move === 0) return <span className="delta muted">no change</span>;
  if (d.move === 'new') return <span className="delta up">new in top 10</span>;
  return <span className={`delta ${d.move > 0 ? 'up' : 'down'}`}>{d.move > 0 ? `up ${d.move}` : `down ${-d.move}`}</span>;
}

export function ResultsTable({ rank, observedCount, deltas, onWhy, reportedId }: Props) {
  const best = rank.diseases[0];
  if (!best || best.score < NO_STRONG_MATCH_THRESHOLD) {
    return (
      <div className="banner" role="status">
        <strong>No strong match.</strong>
        <span>No disease profile scores above the baseline for these findings. Add or change findings.</span>
      </div>
    );
  }
  return (
    <div>
      <div className="results" data-testid="results">
        {rank.diseases.map((d) => {
          const delta = deltas?.get(d.id);
          const moved = delta && delta.move !== 0;
          const matched = d.witnesses.filter((w) => w.dir !== 'disease_excludes').length;
          const tie = tiedNote(d.tieSize);
          return (
            <div
              key={d.id}
              className={`resrow${moved ? ' moved' : ''}`}
              style={moved ? ({ '--d': delta.move === 'new' ? 1 : Math.max(-3, Math.min(3, delta.move as number)) } as React.CSSProperties) : undefined}
              data-testid="result-row"
              data-tied={d.tieSize > 1}
            >
              <div>
                <div className="rankcell" data-testid="rank" title={d.tieSize > 1 ? `Tied with ${d.tieSize - 1} other: tied diseases all take the lowest rank of the group, so none is shown above another` : undefined}>{rankLabel(d.rank, d.tieSize)}</div>
                <DeltaText d={delta} />
              </div>
              <div>
                <div>
                  <strong>{d.name}</strong> <span className="mono muted">{d.id}</span>
                  {tie && <span className="pill" style={{ marginLeft: 8 }}>{tie}</span>}
                  {d.id === reportedId && <span className="pill teal" style={{ marginLeft: 8 }} data-testid="reported">disease reported in the paper</span>}
                </div>
                <div className="scorebar" aria-hidden><span style={{ transform: `scaleX(${Math.max(0.02, d.weight)})`, width: '100%' }} /></div>
                <div className="resmeta">
                  {matched} of {observedCount} findings matched · relative weight <span className="num">{d.weight.toFixed(2)}</span>
                  {d.genes.length > 0 && <> · associated genes {d.genes.join(', ')}</>}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="num"><strong>{plain(d.score)}</strong></div>
                <div className="muted" style={{ fontSize: 11 }}>score</div>
                {onWhy && <button className="btn small" onClick={() => onWhy(d.id)}>Why</button>}
              </div>
            </div>
          );
        })}
      </div>
      {rank.moreTiedBeyond > 0 && (
        <p className="muted" style={{ marginTop: 8 }}>and {rank.moreTiedBeyond} more with the same score</p>
      )}
    </div>
  );
}
