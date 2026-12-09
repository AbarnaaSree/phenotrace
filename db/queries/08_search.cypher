// Full-text search over label, exact synonyms and layperson synonyms (plan Appendix A "Search", M0-8).
// Prefix terms all score alike, so the engine re-ranks these 200 candidates (ranking.ts rerankSearch).
CALL db.index.fulltext.queryNodes('pheno_text', $q) YIELD node, score
RETURN node.hpo_id AS hpo_id, node.label AS label, node.synonyms AS synonyms, node.lay AS lay, node.gloss AS gloss, score
ORDER BY score DESC, hpo_id ASC
LIMIT 200
