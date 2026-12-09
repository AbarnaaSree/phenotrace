export const SEED = {
  phenotypes: `UNWIND $rows AS r
CREATE (:Phenotype {hpo_id: r[0], label: r[1], synonyms: r[2], gloss: r[3], ic: toFloat(r[4]), b: toFloat(r[5]),
                    depth: r[6], n_children: r[7], anc: r[8]})`,
  is_a: `UNWIND $rows AS r MATCH (s:Phenotype {hpo_id: r[0]}), (o:Phenotype {hpo_id: r[1]}) CREATE (s)-[:IS_A]->(o)`,
  diseases: `UNWIND $rows AS r CREATE (:Disease {canonical_id: r[0], name: r[1], source_ids: r[2]})`,
  has_phenotype: `UNWIND $rows AS r MATCH (d:Disease {canonical_id: r[0]}), (p:Phenotype {hpo_id: r[1]})
CREATE (d)-[:HAS_PHENOTYPE {freq: toFloat(r[2]), freq_imputed: r[3]}]->(p)`,
  excludes: `UNWIND $rows AS r MATCH (d:Disease {canonical_id: r[0]}), (p:Phenotype {hpo_id: r[1]}) CREATE (d)-[:EXCLUDES_PHENOTYPE]->(p)`,
  genes: `UNWIND $rows AS r CREATE (:Gene {ncbi_gene_id: r[0], symbol: r[1]})`,
  caused_by: `UNWIND $rows AS r MATCH (d:Disease {canonical_id: r[0]}), (g:Gene {ncbi_gene_id: r[1]}) CREATE (d)-[:CAUSED_BY_GENE]->(g)`,
};

// Q1: contradictions in the case graph, one shortest path per (observed, excluded) pair.
export const Q1 = `
MATCH (c:Case {case_id: $caseId})-[:OBSERVED]->(o:Phenotype), (c)-[:EXCLUDED]->(e:Phenotype)
WHERE e.hpo_id IN o.anc
MATCH p = (o)-[:IS_A*0..16]->(e)
WITH o, e, p ORDER BY length(p) ASC
WITH o, e, head(collect(p)) AS p
RETURN o.hpo_id AS observed_id, e.hpo_id AS excluded_id, [n IN nodes(p) | n.hpo_id] AS path`;

// Q2: graph-sourced ranking. Reads only the Case's OBSERVED/EXCLUDED edges.
export const Q2 = `
MATCH (c:Case {case_id: $caseId})
OPTIONAL MATCH (c)-[:EXCLUDED]->(e:Phenotype)
WHERE NOT EXISTS { MATCH (c)-[:EXCLUDED]->(e2:Phenotype) WHERE e2 <> e AND e2.hpo_id IN e.anc }
WITH c, collect(e) AS excl
OPTIONAL MATCH (c)-[:OBSERVED]->(o:Phenotype)
WHERE NOT EXISTS { MATCH (c)-[:OBSERVED]->(o2:Phenotype) WHERE o2 <> o AND o.hpo_id IN o2.anc }
WITH excl, collect(o) AS obs
WITH excl, obs, reduce(s = 0.0, x IN obs | s + log($epsMiss) + x.ic) AS baseline
CALL (obs, excl) {
  UNWIND obs AS o
  CALL (o) {
    MATCH p = (o)-[:IS_A*0..16]->(t:Phenotype) WHERE t.depth >= 2
    WITH t, min(length(p)) AS hops
    MATCH (d:Disease)-[r:HAS_PHENOTYPE]->(t)
    RETURN d, t, hops, 'up' AS dir,
          CASE WHEN hops = 0 THEN r.freq ELSE r.freq * ($gamma ^ (hops - 1)) / t.n_children END AS q, false AS excl_hit
    UNION
    MATCH p = (o)<-[:IS_A*1..3]-(t:Phenotype) WHERE o.depth >= 2
    WITH t, min(length(p)) AS hops
    MATCH (d:Disease)-[r:HAS_PHENOTYPE]->(t)
    RETURN d, t, hops, 'down' AS dir, r.freq * ($gamma ^ hops) AS q, false AS excl_hit
    UNION
    UNWIND o.anc AS aid
    MATCH (t:Phenotype {hpo_id: aid})<-[:EXCLUDES_PHENOTYPE]-(d:Disease)
    RETURN d, t, 0 AS hops, 'disease_excludes' AS dir, $epsExcl AS q, true AS excl_hit
  }
  WITH o, d, t, hops, dir, excl_hit, CASE WHEN excl_hit THEN q WHEN q < $epsMiss THEN $epsMiss ELSE q END AS q
  ORDER BY excl_hit DESC, q DESC, hops ASC, t.hpo_id ASC
  WITH o, d, head(collect({obs: o.hpo_id, obs_label: o.label, matched: t.hpo_id, matched_label: t.label,
                           hops: hops, dir: dir, q: q, delta: log(q / $epsMiss)})) AS w
  RETURN d, w.delta AS pos, 0.0 AS neg, w
  UNION ALL
  UNWIND excl AS e
  MATCH (ch:Phenotype) WHERE e.hpo_id IN ch.anc
  MATCH (ch)<-[r:HAS_PHENOTYPE]-(d:Disease)
  WITH e, d, max(r.freq) AS F
  WITH e, d, log(1.0 - F) - log(1.0 - e.b) AS l WHERE l < 0.0
  RETURN d, 0.0 AS pos, l AS neg, null AS w
}
WITH baseline, d, sum(pos) AS pos_delta, sum(neg) AS neg, collect(w) AS witnesses
WHERE size(witnesses) > 0
WITH d, witnesses, baseline + pos_delta + neg AS score, neg
ORDER BY score DESC, d.canonical_id ASC
WITH collect({id: d.canonical_id, name: d.name, score: score, neg: neg, witnesses: witnesses, node: d}) AS ranked
CALL (ranked) {
  UNWIND ranked AS x
  WITH x, x.node AS dn
  MATCH (dn)-[:CAUSED_BY_GENE]->(g:Gene)
  WITH g, x ORDER BY x.score DESC, x.id ASC
  WITH g, head(collect(x)) AS top
  ORDER BY top.score DESC, g.symbol ASC
  LIMIT $topGenes
  RETURN collect({symbol: g.symbol, score: top.score, via: top.id}) AS genes
}
RETURN size(ranked) AS candidates,
       [x IN ranked[0..$topK] | x {.id, .name, .score, .neg, .witnesses}] AS diseases,
       genes`;

// Q3: exact witness paths for one disease, both endpoints bound.
export const Q3 = `
MATCH (d:Disease {canonical_id: $diseaseId})
UNWIND $witnesses AS w
MATCH (o:Phenotype {hpo_id: w.obs}), (t:Phenotype {hpo_id: w.matched})
CALL (o, t, w) {
  WITH o, t, w WHERE w.obs = w.matched
  RETURN [o.hpo_id] AS path
  UNION
  WITH o, t, w WHERE w.obs <> w.matched AND w.dir IN ['up', 'disease_excludes']
  MATCH p = (o)-[:IS_A*1..16]->(t)
  WITH p ORDER BY length(p) ASC LIMIT 1
  RETURN [n IN nodes(p) | n.hpo_id] AS path
  UNION
  WITH o, t, w WHERE w.dir = 'down'
  MATCH p = (o)<-[:IS_A*1..3]-(t)
  WITH p ORDER BY length(p) ASC LIMIT 1
  RETURN [n IN nodes(p) | n.hpo_id] AS path
}
OPTIONAL MATCH (d)-[r:HAS_PHENOTYPE]->(t)
RETURN w.obs AS obs, w.matched AS matched, w.dir AS dir, r.freq AS freq, path`;

export const SET_CASE = [
  `MERGE (c:Case {case_id: $caseId}) WITH c OPTIONAL MATCH (c)-[r:OBSERVED|EXCLUDED]->() DELETE r`,
  `MATCH (c:Case {case_id: $caseId}) UNWIND $obs AS h MATCH (p:Phenotype {hpo_id: h}) CREATE (c)-[:OBSERVED]->(p)`,
  `MATCH (c:Case {case_id: $caseId}) UNWIND $excl AS h MATCH (p:Phenotype {hpo_id: h}) CREATE (c)-[:EXCLUDED]->(p)`,
];

export const FLIP = `
MATCH (c:Case {case_id: $caseId})-[r:OBSERVED]->(p:Phenotype {hpo_id: $hpoId})
DELETE r
CREATE (c)-[:EXCLUDED]->(p)`;
