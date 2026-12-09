import type { GeneHit } from '@contracts/worker-rpc';
import { plain, rankLabel, tiedNote } from '../../state/format';

export function GeneStrip({ genes }: { genes: GeneHit[] }) {
  if (genes.length === 0) return null;
  return (
    <section aria-labelledby="genes-h">
      <h3 id="genes-h">Top associated genes</h3>
      <div className="genestrip" style={{ marginTop: 6 }} data-testid="genes">
        {genes.map((g) => (
          <span key={g.symbol} className="gene">
            <strong className="num">{rankLabel(g.rank, g.tieSize)}</strong>{' '}
            <span className="mono">{g.symbol}</span> <span className="num muted">{plain(g.score)}</span>
            {tiedNote(g.tieSize) && <span className="muted"> · {tiedNote(g.tieSize)}</span>}
          </span>
        ))}
      </div>
    </section>
  );
}
