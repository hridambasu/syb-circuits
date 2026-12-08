/**
 * Builds circuit inputs (and the public outputs to expect) for the circuits
 * in circuits/main from a parsed graph.
 */
import { graphCommitment, randomSalt } from './commitment.js';
import { parseFixed } from './fixed.js';
import { normalizedTrust, personalizedPageRank, sybilCheck, uniformTeleport } from './pagerank.js';

const str = (xs) => xs.map((x) => x.toString());

function padGraph(graph, params) {
  if (graph.n > params.nodes) {
    throw new Error(`graph has ${graph.n} nodes; the circuit supports at most ${params.nodes}`);
  }
  if (graph.edges.length > params.edges) {
    throw new Error(
      `graph has ${graph.edges.length} directed edges; the circuit supports at most ${params.edges}`,
    );
  }
  const src = Array(params.edges).fill(0);
  const dst = Array(params.edges).fill(0);
  graph.edges.forEach(([s, d], e) => {
    src[e] = s;
    dst[e] = d;
  });
  return { src, dst, numEdges: graph.edges.length };
}

/** Teleport over the graph's seeds, or uniform over its real nodes if it has none. */
function teleportFor(graph, params) {
  const seeds = graph.seeds.length > 0 ? graph.seeds : graph.labels.map((_, i) => i);
  return uniformTeleport(params.nodes, seeds, params.scale);
}

async function common(graph, params, options) {
  const padded = padGraph(graph, params);
  const teleport = teleportFor(graph, params);
  const damping = parseFixed(options.damping ?? params.defaultDamping, params.scale);
  const salt = options.salt !== undefined ? BigInt(options.salt) : randomSalt();
  const commitment = await graphCommitment({ edges: graph.edges, maxEdges: params.edges, salt });
  const ppr = {
    n: params.nodes,
    edges: graph.edges,
    teleport,
    damping,
    iterations: params.iterations,
    scale: params.scale,
  };
  return { padded, teleport, damping, salt, commitment, ppr };
}

/** Input for PageRankProof, plus the expected graphCommitment and rank vector. */
export async function pagerankInput(graph, params, options = {}) {
  const { padded, teleport, damping, salt, commitment, ppr } = await common(graph, params, options);
  const { rank, degree } = personalizedPageRank(ppr);
  return {
    input: {
      src: str(padded.src),
      dst: str(padded.dst),
      numEdges: padded.numEdges.toString(),
      salt: salt.toString(),
      teleport: str(teleport),
      damping: damping.toString(),
    },
    expected: { graphCommitment: commitment.toString(), rank: str(rank) },
    report: { rank, degree, teleport },
  };
}

/** Input for SybilCheck, plus the expected graphCommitment and verdict. */
export async function sybilInput(graph, params, options = {}) {
  if (options.node === undefined) throw new Error('sybil_check needs a node to classify');
  if (options.threshold === undefined) throw new Error('sybil_check needs a threshold');
  const { padded, teleport, damping, salt, commitment, ppr } = await common(graph, params, options);
  const node = graph.resolve(options.node);
  const threshold = parseFixed(options.threshold, params.scale);
  const verdict = sybilCheck({ ...ppr, node, threshold, normalizeByDegree: params.normalizeByDegree });
  const { rank, degree } = verdict;
  return {
    input: {
      src: str(padded.src),
      dst: str(padded.dst),
      numEdges: padded.numEdges.toString(),
      salt: salt.toString(),
      teleport: str(teleport),
      damping: damping.toString(),
      node: node.toString(),
      threshold: threshold.toString(),
    },
    expected: { graphCommitment: commitment.toString(), trusted: verdict.trusted ? '1' : '0' },
    report: {
      rank,
      degree,
      teleport,
      score: params.normalizeByDegree ? normalizedTrust(rank, degree) : rank,
      node,
      threshold,
      trusted: verdict.trusted,
    },
  };
}
