import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphCommitment } from '../src/commitment.js';
import { readGraph } from '../src/graph.js';
import { pagerankInput } from '../src/inputs.js';
import { personalizedPageRank } from '../src/pagerank.js';
import { CIRCUITS, SCALE } from '../src/params.js';
import {
  assertForgeryRejected,
  assertUnsatisfiable,
  circuit,
  dimensions,
  mainCircuit,
  prove,
  read,
  rng,
  ROOT,
  str,
} from './helpers.js';

// A small instance keeps compilation fast; circuits/main is tested below.
const N = 8;
const E = 20;
const K = 6;
const PUBLIC = ['teleport', 'damping'];
const small = () => circuit('pagerank.circom', 'PageRankProof', [N, E, K, SCALE], PUBLIC);

/** A random graph, teleport distribution, damping and salt. */
function randomCase(r) {
  const edgeCount = r.int(0, E);
  const edges = Array.from({ length: edgeCount }, () => [r.int(0, N - 1), r.int(0, N - 1)]);
  const seeds = Array.from({ length: N }, (_, v) => v).filter(() => r.next() < 0.5);
  if (seeds.length === 0) seeds.push(r.int(0, N - 1));
  // Random split of SCALE between the seeds.
  const cuts = seeds
    .slice(1)
    .map(() => r.bigint(0n, SCALE))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const bounds = [0n, ...cuts, SCALE];
  const teleport = Array(N).fill(0n);
  seeds.forEach((s, i) => {
    teleport[s] = bounds[i + 1] - bounds[i];
  });
  const damping = r.next() < 0.2 ? [0n, SCALE][r.int(0, 1)] : r.bigint(0n, SCALE);
  return { edges, teleport, damping, salt: r.bigint(0n, 2n ** 53n) };
}

function toInput({ edges, teleport, damping, salt }) {
  const src = Array(E).fill(0);
  const dst = Array(E).fill(0);
  edges.forEach(([s, d], e) => {
    src[e] = s;
    dst[e] = d;
  });
  return {
    src,
    dst,
    numEdges: edges.length,
    salt: salt.toString(),
    teleport: str(teleport),
    damping: damping.toString(),
  };
}

describe('PageRankProof', () => {
  it('matches the reference implementation on random graphs', async () => {
    const c = await small();
    const r = rng(2024);
    for (let i = 0; i < 25; i++) {
      const tc = randomCase(r);
      const w = await prove(c, toInput(tc));
      const { rank } = personalizedPageRank({ n: N, iterations: K, scale: SCALE, ...tc });
      assert.deepEqual(await read(c, w, 'rank', N), rank, `case ${i}`);
      assert.equal(
        await read(c, w, 'graphCommitment'),
        await graphCommitment({ edges: tc.edges, maxEdges: E, salt: tc.salt }),
      );
    }
  });

  it('conserves rank up to rounding', async () => {
    const r = rng(7);
    for (let i = 0; i < 200; i++) {
      const tc = randomCase(r);
      const { rank } = personalizedPageRank({ n: N, iterations: K, scale: SCALE, ...tc });
      const total = rank.reduce((a, b) => a + b, 0n);
      assert.ok(total <= SCALE && total >= SCALE - BigInt(2 * N * K), `total ${total}`);
    }
  });

  it('rejects a teleport vector that is not a distribution', async () => {
    const c = await small();
    const input = toInput(randomCase(rng(3)));
    const teleport = Array(N).fill('0');
    teleport[0] = (SCALE + 1n).toString();
    await assertUnsatisfiable(c, { ...input, teleport });
    // Sums to SCALE in the field, but only by wrapping around.
    teleport[0] = (SCALE + 1n).toString();
    teleport[1] = '-1';
    await assertUnsatisfiable(c, { ...input, teleport });
  });

  it('rejects damping outside [0, 1]', async () => {
    const c = await small();
    const input = toInput(randomCase(rng(4)));
    await assertUnsatisfiable(c, { ...input, damping: (SCALE + 1n).toString() });
    await assertUnsatisfiable(c, { ...input, damping: '-1' });
  });

  it('binds the public outputs', async () => {
    const c = await small();
    const w = await prove(c, toInput(randomCase(rng(5))));
    await assertForgeryRejected(c, w, 'rank[0]');
    await assertForgeryRejected(c, w, `rank[${N - 1}]`, -1n);
    await assertForgeryRejected(c, w, 'graphCommitment');
  });
});

describe('circuits/main/pagerank.circom', () => {
  const params = CIRCUITS.pagerank;

  it('has the parameters recorded in src/params.js', async () => {
    const c = await mainCircuit('pagerank');
    await c.loadSymbols();
    assert.deepEqual(dimensions(c.symbols), {
      nodes: params.nodes,
      edges: params.edges,
      iterations: params.iterations,
    });
  });

  it('scores the example web graph like the reference implementation', async () => {
    const c = await mainCircuit('pagerank');
    const graph = await readGraph(`${ROOT}/examples/web-graph.json`);
    const { input, expected } = await pagerankInput(graph, params, { salt: 99n });
    const w = await prove(c, input);
    assert.equal((await read(c, w, 'graphCommitment')).toString(), expected.graphCommitment);
    assert.deepEqual(str(await read(c, w, 'rank', params.nodes)), expected.rank);
  });
});
