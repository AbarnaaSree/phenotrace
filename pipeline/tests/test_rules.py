"""One test per real pipeline rule (plan §2.2, §2.4, §2.5; agent-prompts A task 7).

Run: python3 -I -m unittest discover -s pipeline/tests -t pipeline/tests
"""
from __future__ import annotations

import math
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from genes import build_genes  # noqa: E402
from ic import compute_ic  # noqa: E402
from parse_hpo import Term, make_gloss  # noqa: E402
from parse_hpoa import build_annotations, parse_freq  # noqa: E402

ROOT, MID, LEAF, OTHER = "HP:0000001", "HP:0000002", "HP:0000003", "HP:0000004"


def terms() -> dict[str, Term]:
    t = {
        ROOT: Term(ROOT, "root", [], [], ""),
        MID: Term(MID, "mid", [], [], "", parents=[ROOT]),
        LEAF: Term(LEAF, "leaf", [], [], "", parents=[MID]),
        OTHER: Term(OTHER, "other", [], [], "", parents=[ROOT]),
    }
    t[ROOT].anc = [ROOT]
    t[MID].anc = [ROOT, MID]
    t[LEAF].anc = [ROOT, MID, LEAF]
    t[OTHER].anc = [ROOT, OTHER]
    return t


def row(db: str, hpo: str, freq: str = "", qual: str = "", aspect: str = "P") -> list[str]:
    return [db, "Example disease", qual, hpo, "ORPHA:1", "TAS", "", freq, "", "", aspect, "x"]


def single(rows: list[list[str]], mode: str = "A"):
    return build_annotations(rows, terms(), mode)


class FrequencyRules(unittest.TestCase):
    def test_ordinal_terms(self):
        expect = {"HP:0040280": 0.995, "HP:0040281": 0.895, "HP:0040282": 0.545,
                  "HP:0040283": 0.17, "HP:0040284": 0.025}
        for code, f in expect.items():
            self.assertEqual(parse_freq(code).f, f)

    def test_excluded_term_and_not_qualifier_make_exclusion_only(self):
        for r in (row("ORPHA:1", LEAF, "HP:0040285"), row("ORPHA:1", LEAF, "HP:0040282", qual="NOT")):
            a = single([r])
            self.assertEqual(a.excludes, [("ORPHA:1", LEAF)])
            self.assertEqual(a.has_phenotype, [])

    def test_percent(self):
        a = single([row("ORPHA:1", LEAF, "40%")])
        self.assertAlmostEqual(a.has_phenotype[0][2], 0.40)

    def test_ratio_pooling_includes_zero_rows(self):
        a = single([row("ORPHA:1", LEAF, "0/4"), row("ORPHA:1", LEAF, "3/6")])
        self.assertAlmostEqual(a.has_phenotype[0][2], (3 + 0.5) / (10 + 1))

    def test_pooled_zero_numerator_gives_no_edge(self):
        a = single([row("ORPHA:1", LEAF, "0/4"), row("ORPHA:1", LEAF, "0/2")])
        self.assertEqual((a.has_phenotype, a.excludes, a.zero_pooled), ([], [], 1))

    def test_ratio_beats_ordinal(self):
        a = single([row("ORPHA:1", LEAF, "HP:0040280"), row("ORPHA:1", LEAF, "1/9")])
        self.assertAlmostEqual(a.has_phenotype[0][2], 1.5 / 10)

    def test_invalid_rows_rejected(self):
        a = single([row("ORPHA:1", LEAF, "5/3"), row("ORPHA:1", MID, "2/0"), row("ORPHA:1", OTHER, "often")])
        self.assertEqual(len(a.rejects), 3)
        self.assertEqual(a.has_phenotype, [])

    def test_missing_is_imputed(self):
        a = single([row("ORPHA:1", LEAF, "")])
        self.assertEqual(a.has_phenotype, [("ORPHA:1", LEAF, 0.5, True)])

    def test_median_of_several_values(self):
        a = single([row("ORPHA:1", LEAF, "HP:0040283"), row("ORPHA:1", LEAF, "HP:0040281"),
                    row("ORPHA:1", LEAF, "HP:0040282")])
        self.assertEqual(a.has_phenotype[0][2], 0.545)

    def test_clamp(self):
        self.assertEqual(parse_freq("100%").f, 0.995)
        self.assertEqual(parse_freq("0%").f, 0.005)


class MergeRules(unittest.TestCase):
    def test_positive_and_not_same_term_is_quarantined(self):
        a = single([row("ORPHA:1", LEAF, "HP:0040282"), row("ORPHA:1", LEAF, "", qual="NOT")])
        self.assertEqual((a.has_phenotype, a.excludes), ([], []))
        self.assertEqual(a.conflicts[0]["kind"], "positive_and_not_same_term")

    def test_positive_with_excluded_ancestor_is_kept_and_logged(self):
        a = single([row("ORPHA:1", LEAF, "HP:0040282"), row("ORPHA:1", MID, "", qual="NOT")])
        self.assertEqual(len(a.has_phenotype), 1)
        self.assertEqual(a.conflicts[0]["kind"], "positive_with_excluded_ancestor_kept")

    def test_mode_a_keeps_orphanet_aspect_p_only(self):
        a = single([row("OMIM:100100", LEAF, "HP:0040282"), row("ORPHA:1", LEAF, "", aspect="I"),
                    row("DECIPHER:1", LEAF, "HP:0040282")])
        self.assertEqual((a.diseases, a.has_phenotype), ({}, []))


class IcAndGenes(unittest.TestCase):
    def test_ic_propagates_and_is_unclamped(self):
        t = terms()
        ic = compute_ic(t, [("ORPHA:1", LEAF, 0.5, False), ("ORPHA:2", OTHER, 0.5, False)], 2)
        self.assertAlmostEqual(ic[MID][0], -math.log(1 / 2))
        self.assertAlmostEqual(ic[ROOT][0], 0.0)
        self.assertAlmostEqual(ic[ROOT][1], 0.995)  # b is clamped, ic is not

    def test_gene_source_filter_and_no_omim(self):
        rows = [
            ["NCBIGene:1", "G1", "UNKNOWN", "ORPHA:1", "http://www.orphadata.org/data/xml/en_product6.xml"],
            ["NCBIGene:2", "G2", "MENDELIAN", "OMIM:100100", "ftp://ftp.ncbi.nlm.nih.gov/gene/DATA/mim2gene_medgen"],
            ["NCBIGene:3", "G3", "UNKNOWN", "ORPHA:1", "ftp://ftp.ncbi.nlm.nih.gov/gene/DATA/mim2gene_medgen"],
            ["NCBIGene:1", "G1", "UNKNOWN", "ORPHA:1", "http://www.orphadata.org/data/xml/en_product6.xml"],
        ]
        genes, edges = build_genes(rows, {"ORPHA:1", "OMIM:100100"}, "A")
        self.assertEqual(edges, [("ORPHA:1", "NCBIGene:1", "UNKNOWN")])
        self.assertNotIn("NCBIGene:2", genes)

    def test_gloss_drops_omim_ids_and_later_sentences(self):
        self.assertEqual(make_gloss("A sign seen in OMIM:123456 cases. Second sentence."), "A sign seen in cases.")


if __name__ == "__main__":
    unittest.main()
