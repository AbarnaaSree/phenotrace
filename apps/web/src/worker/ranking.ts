// Pure helpers for ranks, labels and search text. No Relate calls.

const ROUND = 1e9;

/** Pessimistic rank (1 + others with score >= this, D11) and tie size, on scores rounded to 9 decimals. */
export function pessimistic(scores: number[]): { rank: number[]; tie: number[] } {
  const rounded = scores.map((s) => Math.round(s * ROUND) / ROUND);
  const counts = new Map<number, number>();
  for (const r of rounded) counts.set(r, (counts.get(r) ?? 0) + 1);
  const atLeast = new Map<number, number>();
  let running = 0;
  for (const r of [...counts.keys()].sort((a, b) => b - a)) {
    running += counts.get(r) ?? 0;
    atLeast.set(r, running);
  }
  return { rank: rounded.map((r) => atLeast.get(r) ?? 0), tie: rounded.map((r) => counts.get(r) ?? 0) };
}

/** A definition longer than this is a sentence, not a chip label; the full gloss stays available as a tooltip. */
export const MAX_GLOSS_LABEL = 48;

/** Plain-English label shown first: lay[0], else a chip-length gloss, else label (plan §2.1). */
export function plainLabel(t: { label: string; lay?: string | null; gloss?: string | null }): string {
  const lay = (t.lay ?? '').split('|')[0]?.trim();
  if (lay) return lay;
  const gloss = (t.gloss ?? '').trim();
  return gloss && gloss.length <= MAX_GLOSS_LABEL ? gloss : t.label;
}

/** Light suffix stripping so inflected words still prefix-match ("downslanting eyes" -> "downslant* eye*"). */
export function stem(w: string): string {
  for (const suf of ['ing', 'ed', 'es', 's']) {
    if (w.endsWith(suf) && w.length - suf.length >= 3) return w.slice(0, -suf.length);
  }
  return w;
}

function queryWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).slice(0, 6).map(stem);
}

/** User text -> full-text query: up to six words, each as a prefix term ("long fingers" -> "long* fingers*"). */
export function searchQuery(text: string): string {
  return queryWords(text).map((w) => `${w}*`).join(' ');
}

/** FNV-1a 32-bit hex: a cheap equality digest for the ranking (not a security hash). */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Display order: score rounded to 9 decimals desc, then key asc (D11), so float noise never reorders a tie. */
export function byScore<T extends { score: number }>(xs: T[], key: (x: T) => string): T[] {
  const r = (x: T) => Math.round(x.score * ROUND) / ROUND;
  return [...xs].sort((a, b) => r(b) - r(a) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** Re-rank full-text hits (prefix terms all score alike and are OR'd):
 *  1. every query word prefixes a word of the label, a synonym or a layperson synonym;
 *  2. exact label > exact synonym/lay > label starts with the text > synonym/lay starts with it;
 *  3. shorter label, then full-text score, then HPO ID. */
export function rerankSearch<
  T extends { label: string; lay?: string | null; synonyms?: string | null; score: number; hpo_id: string },
>(text: string, hits: T[], limit = 10): T[] {
  const words = queryWords(text);
  const q = (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).join(' ');
  const qs = words.join(' '); // stemmed form, so "eyes" still reaches the exact and prefix tiers of "Eye ..." labels
  const norm = (s: string) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).join(' ');
  const key = (h: T): number[] => {
    const label = norm(h.label);
    const alt = [...(h.lay ?? '').split('|'), ...(h.synonyms ?? '').split('|')].map(norm).filter(Boolean);
    const vocab = [label, ...alt].join(' ').split(' ');
    const all = words.every((w) => vocab.some((v) => v.startsWith(w))) ? 1 : 0;
    const exact = label === q || label === qs;
    const tier = exact ? 4 : alt.includes(q) || alt.includes(qs) ? 3
      : label.startsWith(q) || label.startsWith(qs) ? 2 : alt.some((a) => a.startsWith(q) || a.startsWith(qs)) ? 1 : 0;
    return [-all, -tier, h.label.length, -h.score];
  };
  const keyed = hits.map((h) => ({ h, k: key(h) }));
  keyed.sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2] || a.k[3] - b.k[3] || (a.h.hpo_id < b.h.hpo_id ? -1 : 1));
  return keyed.slice(0, limit).map((x) => x.h);
}
