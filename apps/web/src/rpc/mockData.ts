// TEMPORARY fake ontology and disease profiles for the mock worker.
// Everything here is invented; the real seed replaces it when the engine lands.

export interface MockTerm {
  n: number;
  label: string;
  plain: string;
  parent: number | null;
  lay?: string;
}

export interface MockDisease {
  n: number;
  name: string;
  /** [term number, frequency] */
  ann: [number, number][];
  /** Terms the profile explicitly rules out. */
  excludes: number[];
  genes: string[];
}

export const hpoId = (n: number): string => `HP:${String(n).padStart(7, '0')}`;
export const orphaId = (n: number): string => `ORPHA:${9000 + n}`;

const T = (n: number, parent: number | null, plain: string, lay?: string): MockTerm => ({
  n,
  parent,
  plain: `Example ${plain}`,
  label: `Example ${plain} finding`,
  lay,
});

export const MOCK_TERMS: MockTerm[] = [
  T(1, null, 'any abnormality'),
  T(2, 1, 'nervous system'),
  T(3, 2, 'seizure-type'),
  T(4, 3, 'focal seizure'),
  T(5, 3, 'generalised seizure'),
  T(6, 2, 'movement'),
  T(7, 6, 'tremor', 'shaky hands'),
  T(8, 1, 'limb'),
  T(9, 8, 'long digit', 'long fingers'),
  T(10, 8, 'short digit', 'short fingers'),
  T(11, 8, 'joint'),
  T(12, 11, 'joint laxity', 'very bendy joints'),
  T(13, 1, 'eye'),
  T(14, 13, 'lens'),
  T(15, 14, 'lens displacement'),
  T(16, 13, 'vision loss'),
  T(17, 1, 'heart'),
  T(18, 17, 'valve'),
  T(19, 17, 'rhythm'),
  T(20, 1, 'skin'),
  T(21, 20, 'skin fragility'),
  T(22, 20, 'pigment'),
  T(23, 1, 'growth'),
  T(24, 23, 'tall stature', 'very tall'),
  T(25, 23, 'short stature', 'very short'),
  T(26, 1, 'hearing'),
  T(27, 26, 'hearing loss'),
  T(28, 1, 'kidney'),
  T(29, 28, 'kidney cyst'),
  T(30, 1, 'muscle'),
  T(31, 30, 'muscle weakness'),
  T(32, 30, 'low muscle tone', 'floppy muscles'),
  T(33, 1, 'face'),
  T(34, 33, 'wide-set eyes'),
  T(35, 33, 'low-set ears'),
  T(36, 1, 'development'),
  T(37, 36, 'speech delay'),
  T(38, 36, 'motor delay'),
  T(39, 36, 'learning difficulty'),
  T(40, 1, 'blood'),
];

const D = (
  n: number,
  ann: [number, number][],
  genes: string[],
  excludes: number[] = [],
): MockDisease => ({ n, name: `Example syndrome ${n}`, ann, excludes, genes });

export const MOCK_DISEASES: MockDisease[] = [
  D(1, [[4, 0.9], [7, 0.5], [38, 0.7]], ['EXG1']),
  D(2, [[4, 0.9], [7, 0.5], [38, 0.7], [39, 0.4]], ['EXG2']),
  D(3, [[5, 0.8], [31, 0.6], [37, 0.5]], ['EXG3']),
  D(4, [[9, 0.9], [12, 0.8], [15, 0.6], [18, 0.5]], ['EXG4']),
  D(5, [[9, 0.9], [12, 0.8], [15, 0.6]], ['EXG4']),
  D(6, [[10, 0.7], [25, 0.8], [34, 0.6], [35, 0.5]], ['EXG6']),
  D(7, [[21, 0.9], [12, 0.8], [11, 0.6]], ['EXG7']),
  D(8, [[27, 0.9], [22, 0.4], [19, 0.3]], ['EXG8']),
  D(9, [[29, 0.8], [28, 0.6], [16, 0.3]], ['EXG9', 'EXG10']),
  D(10, [[32, 0.9], [31, 0.8], [38, 0.7], [37, 0.6]], ['EXG11']),
  D(11, [[3, 0.7], [37, 0.6], [39, 0.5]], ['EXG12']),
  D(12, [[24, 0.7], [9, 0.6], [19, 0.5]], ['EXG13']),
  D(13, [[16, 0.8], [14, 0.5], [27, 0.4]], ['EXG14']),
  D(14, [[17, 0.9], [19, 0.8], [25, 0.4]], ['EXG15']),
  D(15, [[20, 0.5], [22, 0.8], [39, 0.3]], ['EXG16']),
  D(16, [[2, 0.9], [36, 0.9]], ['EXG17']),
  D(17, [[2, 0.9], [36, 0.9], [40, 0.2]], ['EXG18']),
  D(18, [[7, 0.9], [6, 0.8], [31, 0.4]], ['EXG19']),
  D(19, [[34, 0.8], [35, 0.8], [37, 0.7], [39, 0.6]], ['EXG20']),
  D(20, [[40, 0.9], [28, 0.3]], ['EXG21']),
  D(21, [[26, 0.5], [16, 0.5], [30, 0.5]], ['EXG22']),
  D(22, [[5, 0.9], [38, 0.8], [32, 0.6]], ['EXG23']),
  D(23, [[15, 0.9], [24, 0.8], [11, 0.6]], ['EXG24'], [27]),
  D(24, [[25, 0.9], [10, 0.8]], ['EXG25']),
  D(25, [[18, 0.8], [19, 0.7], [12, 0.5]], ['EXG26']),
];
