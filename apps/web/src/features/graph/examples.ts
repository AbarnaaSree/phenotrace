// Starter queries for the Graph console. Each one runs against the seeded graph; the last one shows a write
// being rolled back.
export interface Example { id: string; label: string; cypher: string; params?: string }

export const EXAMPLES: Example[] = [
  {
    id: 'schema', label: 'Schema',
    cypher: 'CALL db.schema.visualization()',
  },
  {
    id: 'isa', label: 'IS_A ancestors of a term',
    cypher: 'MATCH p = (:Phenotype {hpo_id: $hpo})-[:IS_A*1..]->(:Phenotype)\nRETURN p',
    params: '{"hpo": "HP:0000175"}',
  },
  {
    id: 'disease', label: 'One disease, its findings and genes',
    cypher: "MATCH (d:Disease {canonical_id: 'ORPHA:245'})-[r]->(n)\nRETURN d, r, n LIMIT 60",
  },
  {
    id: 'path', label: 'Shortest path between two diseases',
    cypher: "MATCH p = shortestPath(\n  (a:Disease {canonical_id: 'ORPHA:245'})-[*..4]-(b:Disease {canonical_id: 'ORPHA:246'}))\nRETURN p",
  },
  {
    id: 'gene', label: 'Diseases sharing a gene',
    cypher: "MATCH (g:Gene {symbol: 'LMNA'})<-[r:ASSOCIATED_GENE]-(d:Disease)\nRETURN g, r, d",
  },
  {
    id: 'top', label: 'Most annotated findings',
    cypher: 'MATCH (:Disease)-[:HAS_PHENOTYPE]->(p:Phenotype)\nRETURN p.label AS finding, count(*) AS diseases\nORDER BY diseases DESC LIMIT 15',
  },
  {
    id: 'write', label: 'Try a write (rolled back)',
    cypher: "MATCH (d:Disease {canonical_id: 'ORPHA:245'})\nSET d.name = 'Renamed in a transaction'\nCREATE (d)-[:HAS_NOTE]->(:Note {text: 'never kept'})\nRETURN d.name AS name",
  },
];

/** Neighbours of one node, found by its label and key property (the console's Expand action). */
export function expandQuery(label: string, prop: string): string {
  const tick = (x: string): string => `\`${x.replace(/`/g, '``')}\``;
  return `MATCH (n:${tick(label)} {${tick(prop)}: $v})\nMATCH p = (n)-[]-(m)\nRETURN p LIMIT 25`;
}
