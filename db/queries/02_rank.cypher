// Verbatim from docs/plan.md Appendix A (Relate 1.6.0 WASM, verified). Do not edit without a reviewed PR.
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
  MATCH (ch:Phenotype)-[:IS_A*0..]->(e)
  WITH DISTINCT e, ch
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
  MATCH (dn)-[:ASSOCIATED_GENE]->(g:Gene)
  WITH g, x ORDER BY x.score DESC, x.id ASC
  WITH g, head(collect(x)) AS top
  ORDER BY top.score DESC, g.symbol ASC
  LIMIT $topGenes
  RETURN collect({symbol: g.symbol, score: top.score, via: top.id}) AS genes
}
RETURN size(ranked) AS candidates,
       [x IN ranked[0..$topK] | x {.id, .name, .score, .neg, .witnesses}] AS diseases,
       genes
