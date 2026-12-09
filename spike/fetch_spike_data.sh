#!/bin/sh
# Downloads the upstream files the spike reads into $PT_DATA (default /tmp/phenotrace_v3_verify/data/).
# Spike only: the real pipeline pins dated URLs and SHA-256 hashes in pipeline/sources.lock.json (plan Phase 0).
set -e
D="${PT_DATA:-/tmp/phenotrace_v3_verify/data/}"
mkdir -p "$D" && cd "$D"
for u in \
  https://purl.obolibrary.org/obo/hp/releases/2026-09-01/hp.json \
  https://purl.obolibrary.org/obo/hp/hpoa/phenotype.hpoa \
  https://purl.obolibrary.org/obo/hp/hpoa/phenotype_to_genes.txt \
  https://purl.obolibrary.org/obo/hp/hpoa/genes_to_disease.txt \
  https://raw.githubusercontent.com/monarch-initiative/mondo/master/src/ontology/mappings/mondo.sssom.tsv
do
  f=$(basename "$u"); [ -s "$f" ] || curl -sSL --max-time 300 -o "$f" "$u"; echo "$f $(wc -c < "$f") bytes"
done
