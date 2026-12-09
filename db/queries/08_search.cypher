// Full-text search over label, exact synonyms and layperson synonyms (plan Appendix A "Search", M0-8).
CALL db.index.fulltext.queryNodes('pheno_text', $q) YIELD node, score
RETURN node.hpo_id AS hpo_id, node.label AS label, node.lay AS lay, node.gloss AS gloss, score
ORDER BY score DESC, hpo_id ASC
LIMIT 10
