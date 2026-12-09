// Reverse of 05_flip (ruled out -> present), same shape. Runs inside the what-if transaction.
MATCH (c:Case {case_id: $caseId})-[r:EXCLUDED]->(p:Phenotype {hpo_id: $hpoId})
DELETE r
CREATE (c)-[:OBSERVED]->(p)
