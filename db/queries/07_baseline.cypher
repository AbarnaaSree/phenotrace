// The per-case baseline C of plan §5 item 3 (replay check): sum over the O_min antichain of ln(epsMiss) + ic(o).
MATCH (c:Case {case_id: $caseId})-[:OBSERVED]->(o:Phenotype)
WHERE NOT EXISTS { MATCH (c)-[:OBSERVED]->(o2:Phenotype) WHERE o2 <> o AND o.hpo_id IN o2.anc }
RETURN sum(log($epsMiss) + o.ic) AS baseline, count(o) AS n
