// Builds the Mode A (Orphanet-only, CC-BY) or Mode B seed from the real upstream files, in memory.
import { readFileSync } from 'node:fs';

const D = process.env.PT_DATA ?? '/tmp/phenotrace_v3_verify/data/';
const EPS = 0.005;
const clamp = (x) => Math.min(1 - EPS, Math.max(EPS, x));
const ORD = { 'HP:0040280': 0.995, 'HP:0040281': 0.895, 'HP:0040282': 0.545, 'HP:0040283': 0.17, 'HP:0040284': 0.025 };

export function parseFreq(raw) {
  if (!raw) return { f: null, imputed: true };
  if (raw === 'HP:0040285') return { excluded: true };
  if (ORD[raw] != null) return { f: ORD[raw], imputed: false };
  let m = raw.match(/^(\d+(?:\.\d+)?)%$/);
  if (m) return { f: clamp(+m[1] / 100), imputed: false };
  m = raw.match(/^(\d+)\/(\d+)$/);
  if (m) {
    const a = +m[1], b = +m[2];
    if (b <= 0 || a > b) return { invalid: true };
    if (a === 0) return { zero: true, a, b };
    return { f: clamp((a + 0.5) / (b + 1)), imputed: false, a, b };
  }
  return { invalid: true };
}

export function buildSeed(mode = 'A', missingFreq = 0.5) {
  const hp = JSON.parse(readFileSync(D + 'hp.json', 'utf8')).graphs[0];
  const id = (u) => u.replace('http://purl.obolibrary.org/obo/', '').replace('_', ':');
  const terms = new Map();
  for (const n of hp.nodes) {
    if (!n.id.includes('/HP_') || n.meta?.deprecated || n.type !== 'CLASS') continue;
    const hid = id(n.id);
    const syn = (n.meta?.synonyms ?? []).filter((s) => s.pred === 'hasExactSynonym').map((s) => s.val);
    const def = n.meta?.definition?.val ?? '';
    terms.set(hid, { hpo_id: hid, label: n.lbl ?? hid, synonyms: syn.join('|'), gloss: (def.split(/(?<=\.)\s/)[0] || '').replace(/OMIM:\d+/g, '').slice(0, 200), parents: [], children: 0 });
  }
  const isA = [];
  for (const e of hp.edges) {
    if (e.pred !== 'is_a') continue;
    const s = id(e.sub), o = id(e.obj);
    if (!terms.has(s) || !terms.has(o)) continue;
    isA.push([s, o]);
    terms.get(s).parents.push(o);
    terms.get(o).children++;
  }
  // depth: shortest hops from HP:0000001
  const kids = new Map();
  for (const [s, o] of isA) (kids.get(o) ?? kids.set(o, []).get(o)).push(s);
  const depth = new Map([['HP:0000001', 0]]);
  const q = ['HP:0000001'];
  while (q.length) { const x = q.shift(); for (const k of kids.get(x) ?? []) if (!depth.has(k)) { depth.set(k, depth.get(x) + 1); q.push(k); } }
  // reflexive ancestors
  const anc = new Map();
  const ancOf = (t) => {
    if (anc.has(t)) return anc.get(t);
    const s = new Set([t]);
    for (const p of terms.get(t).parents) for (const a of ancOf(p)) s.add(a);
    anc.set(t, s);
    return s;
  };
  for (const t of terms.keys()) ancOf(t);

  // Mondo exact matches (Orphanet -> MONDO, OMIM -> MONDO)
  const toMondo = new Map();
  for (const line of readFileSync(D + 'mondo.sssom.tsv', 'utf8').split('\n')) {
    if (!line || line.startsWith('#') || line.startsWith('subject_id')) continue;
    const c = line.split('\t');
    if (c[2] !== 'skos:exactMatch') continue;
    const obj = c[3].replace('Orphanet:', 'ORPHA:');
    if (obj.startsWith('ORPHA:') || (mode === 'B' && obj.startsWith('OMIM:'))) toMondo.set(obj, { mondo: c[0], label: c[1] });
  }

  const diseases = new Map(); // canonical -> {name, src:Set}
  const pos = new Map(); // `${canon}\t${hpo}` -> {fs:[], a, b, imputed}
  const neg = new Set();
  const hpoa = readFileSync(D + 'phenotype.hpoa', 'utf8').split('\n');
  const header = hpoa.findIndex((l) => l.startsWith('database_id'));
  const zeroRows = { n: 0 };
  for (const line of hpoa.slice(header + 1)) {
    if (!line) continue;
    const [db, name, qual, hpo, , , , freq, , , aspect] = line.split('\t');
    if (aspect !== 'P' || !terms.has(hpo)) continue;
    if (mode === 'A' && !db.startsWith('ORPHA:')) continue;
    if (mode === 'B' && db.startsWith('DECIPHER:')) continue;
    const m = toMondo.get(db);
    const canon = m ? m.mondo : db;
    if (!diseases.has(canon)) diseases.set(canon, { canonical_id: canon, name: m?.label ?? name, src: new Set() });
    diseases.get(canon).src.add(db);
    const key = `${canon}\t${hpo}`;
    const pf = parseFreq(freq);
    if (qual === 'NOT' || pf.excluded) { neg.add(key); continue; }
    if (pf.invalid) continue;
    if (pf.zero) { zeroRows.n++; continue; }
    const e = pos.get(key) ?? pos.set(key, { a: 0, b: 0, fs: [], imputed: true }).get(key);
    if (pf.a != null) { e.a += pf.a; e.b += pf.b; e.imputed = false; }
    else if (pf.f != null) { e.fs.push(pf.f); e.imputed = false; }
  }
  const hasPhen = [];
  for (const [key, e] of pos) {
    if (neg.has(key)) continue; // same-term positive/NOT conflict: quarantined from scoring
    const [canon, hpo] = key.split('\t');
    let f;
    if (e.b > 0) f = clamp((e.a + 0.5) / (e.b + 1));
    else if (e.fs.length) f = e.fs.sort((x, y) => x - y)[Math.floor(e.fs.length / 2)];
    else f = missingFreq;
    hasPhen.push([canon, hpo, f, e.imputed]);
  }
  const excl = [...neg].map((k) => k.split('\t')).filter(([c, h]) => !pos.has(`${c}\t${h}`));

  // IC over canonical diseases (propagated)
  const N = diseases.size;
  const cnt = new Map();
  const annBy = new Map();
  for (const [c, h] of hasPhen) (annBy.get(c) ?? annBy.set(c, new Set()).get(c)).add(h);
  for (const hs of annBy.values()) {
    const up = new Set();
    for (const h of hs) for (const a of anc.get(h)) up.add(a);
    for (const a of up) cnt.set(a, (cnt.get(a) ?? 0) + 1);
  }
  const pheno = [...terms.values()].map((t) => {
    const k = cnt.get(t.hpo_id) ?? 0;
    return [t.hpo_id, t.label, t.synonyms, t.gloss, -Math.log(Math.max(k, 1) / N), clamp(k / N), depth.get(t.hpo_id) ?? 99, t.children, [...anc.get(t.hpo_id)]];
  });

  // genes: source rows filtered to the mode BEFORE mapping
  const genePairs = new Set();
  const genes = new Map();
  for (const line of readFileSync(D + 'phenotype_to_genes.txt', 'utf8').split('\n')) {
    if (!line || line.startsWith('hpo_id')) continue;
    const c = line.split('\t');
    const gid = c[2], sym = c[3], did = c[4];
    if (mode === 'A' && !did.startsWith('ORPHA:')) continue;
    const m = toMondo.get(did);
    const canon = m ? m.mondo : did;
    if (!diseases.has(canon)) continue;
    genes.set(gid, sym);
    genePairs.add(`${canon}\t${gid}`);
  }
  return {
    meta: { mode, N, zeroRowsDropped: zeroRows.n },
    phenotypes: pheno,
    is_a: isA,
    diseases: [...diseases.values()].map((d) => [d.canonical_id, d.name, [...d.src].join('|')]),
    has_phenotype: hasPhen,
    excludes: excl,
    genes: [...genes].map(([gid, sym]) => [gid, sym]),
    caused_by: [...genePairs].map((p) => p.split('\t')),
  };
}
