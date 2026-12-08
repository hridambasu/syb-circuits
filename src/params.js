/**
 * Parameters of the circuits in circuits/main. Keep in sync with the
 * `component main` lines of those files.
 */

/** Fixed-point scale: the integer SCALE represents 1.0 (six decimal places). */
export const SCALE = 1_000_000n;

export const CIRCUITS = {
  pagerank: {
    file: 'circuits/main/pagerank.circom',
    nodes: 16,
    edges: 64,
    iterations: 10,
    scale: SCALE,
    defaultDamping: '0.85',
  },
  sybil_check: {
    file: 'circuits/main/sybil_check.circom',
    nodes: 16,
    edges: 64,
    iterations: 4,
    scale: SCALE,
    normalizeByDegree: true,
    defaultDamping: '1',
  },
};

export function circuitParams(name) {
  const params = CIRCUITS[name];
  if (!params) {
    throw new Error(`unknown circuit "${name}" (expected one of: ${Object.keys(CIRCUITS).join(', ')})`);
  }
  return params;
}
