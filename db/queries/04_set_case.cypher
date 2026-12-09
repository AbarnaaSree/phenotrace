// Verbatim from docs/plan.md Appendix A (Relate 1.6.0 WASM, verified). Do not edit without a reviewed PR.
MERGE (c:Case {case_id: $caseId}) WITH c OPTIONAL MATCH (c)-[r:OBSERVED|EXCLUDED]->() DELETE r;
MATCH (c:Case {case_id: $caseId}) UNWIND $obs  AS h MATCH (p:Phenotype {hpo_id: h}) CREATE (c)-[:OBSERVED]->(p);
MATCH (c:Case {case_id: $caseId}) UNWIND $excl AS h MATCH (p:Phenotype {hpo_id: h}) CREATE (c)-[:EXCLUDED]->(p);
