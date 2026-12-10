// Values PhenoTrace derives from the seed when it loads it (plan §2.1, §2.4). The seed ships HPO content
// unaltered (terms, labels, synonyms, definitions, IS_A), so the app computes the rest here, and benchmark/oracle.py
// computes the same values independently (`make parity` compares the two):
//   anc         reflexive ancestor set, sorted
//   depth       shortest IS_A hops from HP:0000001 (99 if unreachable)
//   n_children  direct IS_A children
//   ic, b       |D(h)| = diseases annotated to h or a descendant; ic = -ln(max(|D|, 1) / N_D), b = clamp(|D| / N_D)
//   gloss       the first sentence of the definition, for short labels and tooltips
// ic can differ from Python's in the last bit (V8's log and the C library's round differently in rare cases);
// ranks compare scores rounded to 9 decimals and parity allows 1e-9, so no rank or check depends on that bit.
import type { Columnar, SeedJson } from './seed.ts';

const ROOT_TERM = 'HP:0000001';
const EPS = 0.005;

/** First definition sentence. Definitions citing third-party disease IDs are left out of the seed upstream. */
export function glossOf(definition: string): string {
  return (definition ? definition.split(/(?<=\.)\s/)[0] : '').trim();
}

/** The phenotype columns with the derived ones added; a seed that already has them is returned unchanged. */
export function withDerived(seed: SeedJson): SeedJson {
  const ph = seed.phenotypes;
  if ('ic' in ph) return seed;
  const ids = ph.hpo_id as string[];
  const index = new Map(ids.map((h, i) => [h, i]));
  const parents: number[][] = ids.map(() => []);
  const kids: number[][] = ids.map(() => []);
  const nChildren = new Array<number>(ids.length).fill(0);
  const child = seed.is_a.child as string[];
  const parent = seed.is_a.parent as string[];
  for (let e = 0; e < child.length; e++) {
    const c = index.get(child[e]);
    const p = index.get(parent[e]);
    if (c === undefined || p === undefined) continue;
    parents[c].push(p);
    kids[p].push(c);
    nChildren[p]++;
  }
  const depth = new Array<number>(ids.length).fill(99);
  const root = index.get(ROOT_TERM);
  if (root !== undefined) {
    depth[root] = 0;
    const queue = [root];
    for (let q = 0; q < queue.length; q++) {
      for (const k of kids[queue[q]]) {
        if (depth[k] === 99) { depth[k] = depth[queue[q]] + 1; queue.push(k); }
      }
    }
  }
  // Ancestor sets, iterative post-order (a parent's set is complete before its children use it).
  const anc: (Set<number> | undefined)[] = new Array(ids.length);
  for (let t = 0; t < ids.length; t++) {
    const stack = [t];
    while (stack.length) {
      const x = stack[stack.length - 1];
      if (anc[x]) { stack.pop(); continue; }
      const todo = parents[x].filter((p) => !anc[p]);
      if (todo.length) { stack.push(...todo); continue; }
      stack.pop();
      const acc = new Set<number>([x]);
      for (const p of parents[x]) for (const a of anc[p]!) acc.add(a);
      anc[x] = acc;
    }
  }
  const byDisease = new Map<string, number[]>();
  const hd = seed.has_phenotype.disease as string[];
  const hh = seed.has_phenotype.hpo_id as string[];
  for (let r = 0; r < hd.length; r++) {
    const t = index.get(hh[r]);
    if (t === undefined) continue;
    const list = byDisease.get(hd[r]);
    if (list) list.push(t); else byDisease.set(hd[r], [t]);
  }
  const count = new Array<number>(ids.length).fill(0);
  for (const terms of byDisease.values()) {
    const up = new Set<number>();
    for (const t of terms) for (const a of anc[t]!) up.add(a);
    for (const a of up) count[a]++;
  }
  const nD = seed.diseases.canonical_id.length;
  const definitions = (ph.definition as string[] | undefined) ?? ids.map(() => '');
  const derived: Columnar = {
    ...ph,
    gloss: definitions.map(glossOf),
    ic: count.map((k) => -Math.log(Math.max(k, 1) / nD)),
    b: count.map((k) => Math.min(1 - EPS, Math.max(EPS, k / nD))),
    depth,
    n_children: nChildren,
    anc: anc.map((s) => [...s!].map((i) => ids[i]).sort()),
  };
  return { ...seed, phenotypes: derived };
}
