/**
 * Reference implementation of the arithmetic in circuits/pagerank.circom and
 * circuits/sybil.circom.
 *
 * Everything is BigInt fixed point with the same rounding as the circuits, so
 * the values computed here are exactly the values the circuits output. Nodes
 * are 0..n-1 and edges are directed [src, dst] pairs.
 */

const max1 = (x) => (x > 0n ? x : 1n);
const sum = (xs) => xs.reduce((a, b) => a + b, 0n);

/** Number of edges leaving each node. */
export function outDegrees(n, edges) {
  const degree = Array(n).fill(0n);
  for (const [src] of edges) degree[src] += 1n;
  return degree;
}

/**
 * Teleport vector that is uniform over `seeds` and sums to exactly `scale`.
 * The remainder of scale / |seeds| goes, one unit each, to the first seeds.
 */
export function uniformTeleport(n, seeds, scale) {
  if (seeds.length === 0) throw new Error('teleport needs at least one seed');
  const teleport = Array(n).fill(0n);
  const count = BigInt(seeds.length);
  const base = scale / count;
  const remainder = scale % count;
  seeds.forEach((seed, i) => {
    teleport[seed] += base + (BigInt(i) < remainder ? 1n : 0n);
  });
  return teleport;
}

/** One step of PageRankStep(N, E, SCALE). */
export function pagerankStep(rank, { edges, teleport, damping, scale, degree }) {
  const n = rank.length;
  const share = rank.map((r, u) => (damping * r) / scale / max1(degree[u]));
  const flow = Array(n).fill(0n);
  for (const [src, dst] of edges) flow[dst] += share[src];
  const pool = sum(rank) - sum(share.map((s, u) => s * degree[u]));
  return flow.map((f, v) => f + (pool * teleport[v]) / scale);
}

/**
 * K iterations of personalized PageRank from rank_0 = teleport, as computed by
 * PersonalizedPageRank(N, E, K, SCALE).
 */
export function personalizedPageRank({ n, edges, teleport, damping, iterations, scale }) {
  validate({ n, edges, teleport, damping, scale });
  const degree = outDegrees(n, edges);
  let rank = teleport.slice();
  for (let k = 0; k < iterations; k++) {
    rank = pagerankStep(rank, { edges, teleport, damping, scale, degree });
  }
  return { rank, degree };
}

/**
 * The classification made by SybilCheck: is `node`'s trust (optionally divided
 * by its degree) at least `threshold`?
 */
export function sybilCheck({ normalizeByDegree = true, node, threshold, ...ppr }) {
  const { rank, degree } = personalizedPageRank(ppr);
  if (!(node >= 0 && node < ppr.n)) throw new Error(`node ${node} is out of range`);
  const trust = rank[node];
  const bar = normalizeByDegree ? threshold * max1(degree[node]) : threshold;
  return { trusted: trust >= bar, trust, rank, degree };
}

/**
 * Degree-normalized trust floor(trust / max(degree, 1)) of every node, in the
 * same fixed point as trust. For an integer threshold,
 * trust >= threshold * max(degree, 1)  <=>  normalized >= threshold,
 * so this is exactly the score SybilCheck compares.
 */
export function normalizedTrust(rank, degree) {
  return rank.map((r, v) => r / max1(degree[v]));
}

function validate({ n, edges, teleport, damping, scale }) {
  if (teleport.length !== n) throw new Error(`teleport has ${teleport.length} entries, expected ${n}`);
  if (sum(teleport) !== scale) throw new Error(`teleport sums to ${sum(teleport)}, expected ${scale}`);
  if (teleport.some((t) => t < 0n)) throw new Error('teleport entries must be non-negative');
  if (damping < 0n || damping > scale) throw new Error(`damping ${damping} is outside [0, ${scale}]`);
  for (const [src, dst] of edges) {
    if (!(src >= 0 && src < n && dst >= 0 && dst < n)) {
      throw new Error(`edge ${src} -> ${dst} has a node outside [0, ${n})`);
    }
  }
}
