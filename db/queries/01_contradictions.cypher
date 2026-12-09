// Verbatim from docs/plan.md Appendix A (Relate 1.6.0 WASM, verified). Do not edit without a reviewed PR.
MATCH (c:Case {case_id: $caseId})-[:OBSERVED]->(o:Phenotype), (c)-[:EXCLUDED]->(e:Phenotype)
WHERE e.hpo_id IN o.anc
MATCH p = (o)-[:IS_A*0..16]->(e)
WITH o, e, p ORDER BY length(p) ASC
WITH o, e, head(collect(p)) AS p
RETURN o.hpo_id AS observed_id, e.hpo_id AS excluded_id, [n IN nodes(p) | n.hpo_id] AS path
