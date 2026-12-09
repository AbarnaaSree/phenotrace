const MINUS = '−';

export function signed(x: number): string {
  return `${x >= 0 ? '+' : MINUS}${Math.abs(x).toFixed(2)}`;
}

export function plain(x: number): string {
  return `${x < 0 ? MINUS : ''}${Math.abs(x).toFixed(2)}`;
}

/** Rank label: "=3" when tied, "3" when alone. Never prefixed with a hash sign. */
export function rankLabel(rank: number, tieSize: number): string {
  return tieSize > 1 ? `=${rank}` : String(rank);
}

export function tiedNote(tieSize: number): string | null {
  const others = tieSize - 1;
  if (others <= 0) return null;
  return `tied with ${others} ${others === 1 ? 'other' : 'others'}`;
}

export function findingsSummary(observed: number, excluded: number): string {
  return `${observed} ${observed === 1 ? 'finding' : 'findings'}, ${excluded} ruled out`;
}
