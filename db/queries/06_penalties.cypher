// Per ruled-out term penalty for one disease (the Why view). Same math as the ruled-out
// branch of 02_rank: E_min antichain, F = max freq over e or any descendant, pen = min(0, ln(1-F) - ln(1-b(e))).
MATCH (c:Case {case_id: $caseId})-[:EXCLUDED]->(e:Phenotype)
WHERE NOT EXISTS { MATCH (c)-[:EXCLUDED]->(e2:Phenotype) WHERE e2 <> e AND e2.hpo_id IN e.anc }
MATCH (ch:Phenotype) WHERE e.hpo_id IN ch.anc
MATCH (ch)<-[r:HAS_PHENOTYPE]-(d:Disease {canonical_id: $diseaseId})
WITH e, max(r.freq) AS F
WITH e, log(1.0 - F) - log(1.0 - e.b) AS l WHERE l < 0.0
RETURN e.hpo_id AS excl, l AS pen
ORDER BY excl
