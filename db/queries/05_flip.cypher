// Verbatim from docs/plan.md Appendix A (Relate 1.6.0 WASM, verified). Do not edit without a reviewed PR.
MATCH (c:Case {case_id: $caseId})-[r:OBSERVED]->(p:Phenotype {hpo_id: $hpoId})
DELETE r
CREATE (c)-[:EXCLUDED]->(p)
