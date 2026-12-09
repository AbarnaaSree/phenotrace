// Verbatim from docs/plan.md Appendix A (Relate 1.6.0 WASM, verified). Do not edit without a reviewed PR.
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
RETURN w.obs AS obs, w.matched AS matched, w.dir AS dir, r.freq AS freq, path
