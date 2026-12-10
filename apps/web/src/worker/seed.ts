// Seed the Relate store from the columnar seed (plan §3.2 step 3; contracts/seed.schema.json).
//
// Relate 1.6.0 refuses data writes in a transaction that already ran schema updates
// ("Cannot perform data updates in a transaction that has performed schema updates", measured),
// so the schema steps (ontology set/apply, full-text index) run auto-committed first, then:
//   TX 1: Phenotype + IS_A                      -> onPhase1() (search unlocks)
//   TX 2: diseases, edges, genes, :SeedMeta     -> complete
// A crash between the two leaves no :SeedMeta {complete:true}, so prepareStore() resets and the boot reseeds.
import { withDerived } from './derive.ts';
import { inTx, rows, type RelateHandle } from './relateClient.ts';

export interface Columnar {
  [column: string]: unknown[];
}

export interface SeedJson {
  attribution: string;
  mode: 'A' | 'B';
  etl_version: string;
  phenotypes: Columnar;
  is_a: Columnar;
  diseases: Columnar;
  has_phenotype: Columnar;
  excludes: Columnar;
  genes: Columnar;
  associated_gene: Columnar;
}

export interface OntologyApplied {
  constraintsCreated: number;
  skipped: { element: string; kind: string; message: string }[];
}

export type SeedStage = 'ontology' | 'phenotypes' | 'diseases';

export interface SeedOptions {
  yaml: string;
  dataHash: string;
  batch?: number;
  onProgress?: (stage: SeedStage, done: number, total: number) => void;
  onPhase1?: () => void;
}

// Every seed float is wrapped in toFloat(): JSON.stringify(3.0) is "3" (plan §3.1).
const INSERT: Record<string, { table: keyof SeedJson; cols: string[]; q: string }> = {
  phenotypes: {
    table: 'phenotypes',
    cols: ['hpo_id', 'label', 'synonyms', 'lay', 'gloss', 'ic', 'b', 'depth', 'n_children', 'anc'],
    q: `UNWIND $rows AS r
CREATE (:Phenotype {hpo_id: r[0], label: r[1], synonyms: r[2], lay: r[3], gloss: r[4], ic: toFloat(r[5]),
                    b: toFloat(r[6]), depth: r[7], n_children: r[8], anc: r[9]})`,
  },
  is_a: {
    table: 'is_a',
    cols: ['child', 'parent'],
    q: 'UNWIND $rows AS r MATCH (s:Phenotype {hpo_id: r[0]}), (o:Phenotype {hpo_id: r[1]}) CREATE (s)-[:IS_A]->(o)',
  },
  diseases: {
    table: 'diseases',
    cols: ['canonical_id', 'name'],
    q: 'UNWIND $rows AS r CREATE (:Disease {canonical_id: r[0], name: r[1]})',
  },
  has_phenotype: {
    table: 'has_phenotype',
    cols: ['disease', 'hpo_id', 'freq', 'freq_imputed'],
    q: `UNWIND $rows AS r MATCH (d:Disease {canonical_id: r[0]}), (p:Phenotype {hpo_id: r[1]})
CREATE (d)-[:HAS_PHENOTYPE {freq: toFloat(r[2]), freq_imputed: r[3]}]->(p)`,
  },
  excludes: {
    table: 'excludes',
    cols: ['disease', 'hpo_id'],
    q: 'UNWIND $rows AS r MATCH (d:Disease {canonical_id: r[0]}), (p:Phenotype {hpo_id: r[1]}) CREATE (d)-[:EXCLUDES_PHENOTYPE]->(p)',
  },
  genes: {
    table: 'genes',
    cols: ['ncbi_gene_id', 'symbol'],
    q: 'UNWIND $rows AS r CREATE (:Gene {ncbi_gene_id: r[0], symbol: r[1]})',
  },
  associated_gene: {
    table: 'associated_gene',
    cols: ['disease', 'ncbi_gene_id', 'assoc_type'],
    q: `UNWIND $rows AS r MATCH (d:Disease {canonical_id: r[0]}), (g:Gene {ncbi_gene_id: r[1]})
CREATE (d)-[:ASSOCIATED_GENE {assoc_type: r[2]}]->(g)`,
  },
};

export const FULLTEXT =
  'CREATE FULLTEXT INDEX pheno_text IF NOT EXISTS FOR (p:Phenotype) ON EACH [p.label, p.synonyms, p.lay]';

function tableRows(seed: SeedJson, key: string): unknown[][] {
  const spec = INSERT[key];
  const t = seed[spec.table] as Columnar;
  const n = t[spec.cols[0]].length;
  const out: unknown[][] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = spec.cols.map((c) => t[c][i]);
  return out;
}

function insertAll(db: RelateHandle, seed: SeedJson, keys: string[], stage: SeedStage, opts: SeedOptions): void {
  const batch = opts.batch ?? 5000;
  const all = keys.map((k) => [k, tableRows(seed, k)] as const);
  const total = all.reduce((s, [, r]) => s + r.length, 0);
  let done = 0;
  for (const [k, data] of all) {
    for (let i = 0; i < data.length; i += batch) {
      const slice = data.slice(i, i + batch);
      rows(db, INSERT[k].q, { rows: slice });
      done += slice.length;
      opts.onProgress?.(stage, done, total);
    }
  }
}

export function applyOntology(db: RelateHandle, yaml: string): OntologyApplied {
  rows(db, 'CALL db.ontology.set($d)', { d: yaml });
  const r = rows<{ constraintsCreated: number; skipped: OntologyApplied['skipped'] }>(
    db,
    'CALL db.ontology.apply() YIELD constraintsCreated, skipped RETURN constraintsCreated, skipped',
  )[0];
  return {
    constraintsCreated: r.constraintsCreated,
    skipped: r.skipped.map(({ element, kind, message }) => ({ element, kind, message })),
  };
}

/** Full seed into an empty store. Returns the ontology result, which is also stored on :SeedMeta. */
export function seedDb(db: RelateHandle, published: SeedJson, opts: SeedOptions): OntologyApplied {
  const seed = withDerived(published);
  opts.onProgress?.('ontology', 0, 1);
  const onto = applyOntology(db, opts.yaml);
  rows(db, FULLTEXT);
  opts.onProgress?.('ontology', 1, 1);
  inTx(db, () => insertAll(db, seed, ['phenotypes', 'is_a'], 'phenotypes', opts), true);
  opts.onPhase1?.();
  inTx(
    db,
    () => {
      insertAll(db, seed, ['diseases', 'has_phenotype', 'excludes', 'genes', 'associated_gene'], 'diseases', opts);
      rows(
        db,
        `CREATE (:SeedMeta {key: 'main', complete: true, data_hash: $h, constraints_created: $c, skipped_json: $s,
                 attribution: $a})`,
        { h: opts.dataHash, c: onto.constraintsCreated, s: JSON.stringify(onto.skipped), a: seed.attribution },
      );
    },
    true,
  );
  return onto;
}

export interface SeedMetaRow {
  hash: string | null;
  complete: boolean | null;
  constraintsCreated: number | null;
  skippedJson: string | null;
}

export function readSeedMeta(db: RelateHandle): SeedMetaRow | null {
  const r = rows<SeedMetaRow>(
    db,
    `MATCH (m:SeedMeta {key: 'main'})
RETURN m.data_hash AS hash, m.complete AS complete, m.constraints_created AS constraintsCreated, m.skipped_json AS skippedJson`,
    null,
    { readOnly: true },
  );
  return r[0] ?? null;
}

/** Warm if SeedMeta is complete with this hash; otherwise reset the store (also clears a partial TX 1 seed). */
export function prepareStore(db: RelateHandle, dataHash: string): { warm: boolean; meta: SeedMetaRow | null } {
  const meta = readSeedMeta(db);
  if (meta && meta.complete && meta.hash === dataHash) return { warm: true, meta };
  db.reset(); // no SeedMeta can still mean TX 1 committed before a crash: never seed on top of it
  return { warm: false, meta };
}
