// The verified Cypher texts, bundled as strings (db/queries is the single source of truth).
import type { QueryTexts } from './engine.ts';
import contradictions from '../../../../db/queries/01_contradictions.cypher?raw';
import rank from '../../../../db/queries/02_rank.cypher?raw';
import explain from '../../../../db/queries/03_explain.cypher?raw';
import setCase from '../../../../db/queries/04_set_case.cypher?raw';
import flip from '../../../../db/queries/05_flip.cypher?raw';
import flipBack from '../../../../db/queries/05b_flip_back.cypher?raw';
import penalties from '../../../../db/queries/06_penalties.cypher?raw';
import baseline from '../../../../db/queries/07_baseline.cypher?raw';
import search from '../../../../db/queries/08_search.cypher?raw';
import yaml from '../../../../db/phenotrace.ontology.yaml?raw';

export const QUERIES: QueryTexts = {
  contradictions, rank, explain, set_case: setCase, flip, flip_back: flipBack, penalties, baseline, search,
};
export const ONTOLOGY_YAML: string = yaml;
