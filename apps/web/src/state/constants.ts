/**
 * Placeholder threshold for the "No strong match" state: the best displayed score must be
 * at least this value. A score below 0 means the case does not beat the case-independent
 * baseline by anything. Phase 6 calibrates the real value; change it here only.
 */
export const NO_STRONG_MATCH_THRESHOLD = 0;

export const CASE_ID = 'demo';
export const SEARCH_DEBOUNCE_MS = 200;
