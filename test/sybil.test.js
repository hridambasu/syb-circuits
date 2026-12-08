import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readGraph } from '../src/graph.js';
import { sybilInput } from '../src/inputs.js';
import { normalizedTrust, personalizedPageRank, sybilCheck, uniformTeleport } from '../src/pagerank.js';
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

const params = CIRCUITS.sybil_check;
const HONEST = ['alice', 'bob', 'carol', 'dave', 'erin', 'frank', 'grace', 'heidi', 'ivan', 'judy'];
const SYBILS = ['sybil-1', 'sybil-2', 'sybil-3', 'sybil-4', 'sybil-5', 'sybil-6'];
const THRESHOLD = '0.01';

describe('circuits/main/sybil_check.circom', () => {
  it('has the parameters recorded in src/params.js', async () => {
    const c = await mainCircuit('sybil_check');
    await c.loadSymbols();
    assert.deepEqual(dimensions(c.symbols), {
      nodes: params.nodes,
      edges: params.edges,
      iterations: params.iterations,
    });
  });

  it('trusts every honest account and no Sybil in the example graph', async () => {
    const c = await mainCircuit('sybil_check');
    const graph = await readGraph(`${ROOT}/examples/social-graph.json`);
    for (const node of [...HONEST, ...SYBILS]) {
      const { input, expected } = await sybilInput(graph, params, { node, threshold: THRESHOLD, salt: 5n });
      const w = await prove(c, input);
      assert.equal((await read(c, w, 'graphCommitment')).toString(), expected.graphCommitment);
      assert.equal(await read(c, w, 'trusted'), HONEST.includes(node) ? 1n : 0n, node);
    }
  });

  it('flips exactly at the degree-normalized trust of the account', async () => {
    const c = await mainCircuit('sybil_check');
    const graph = await readGraph(`${ROOT}/examples/social-graph.json`);
    const node = graph.resolve('heidi');
    const { rank, degree } = personalizedPageRank({
      n: params.nodes,
      edges: graph.edges,
      teleport: uniformTeleport(params.nodes, graph.seeds, SCALE),
      damping: SCALE,
      iterations: params.iterations,
      scale: SCALE,
    });
    const score = normalizedTrust(rank, degree)[node];
    const { input } = await sybilInput(graph, params, { node: 'heidi', threshold: '0', salt: 1n });
    for (const [threshold, trusted] of [
      [score, 1n],
      [score + 1n, 0n],
    ]) {
      const w = await prove(c, { ...input, threshold: threshold.toString() });
      assert.equal(await read(c, w, 'trusted'), trusted);
    }
  });

  it('binds the verdict', async () => {
    const c = await mainCircuit('sybil_check');
    const graph = await readGraph(`${ROOT}/examples/social-graph.json`);
    const { input } = await sybilInput(graph, params, { node: 'sybil-1', threshold: THRESHOLD, salt: 3n });
    const w = await prove(c, input);
    assert.equal(await read(c, w, 'trusted'), 0n);
    await assertForgeryRejected(c, w, 'trusted');
    await assertForgeryRejected(c, w, 'graphCommitment');
  });

  it('rejects an out-of-range account or threshold', async () => {
    const c = await mainCircuit('sybil_check');
    const graph = await readGraph(`${ROOT}/examples/social-graph.json`);
    const { input } = await sybilInput(graph, params, { node: 'alice', threshold: THRESHOLD, salt: 1n });
    await assertUnsatisfiable(c, { ...input, node: params.nodes.toString() });
    await assertUnsatisfiable(c, { ...input, threshold: (2n ** 32n).toString() });
  });
});

describe('SybilCheck', () => {
  const N = 6;
  const E = 12;
  const K = 3;
  const PUBLIC = ['teleport', 'damping', 'node', 'threshold'];

  for (const normalize of [0, 1]) {
    it(`matches the reference implementation (NORMALIZE_BY_DEGREE = ${normalize})`, async () => {
      const c = await circuit('sybil.circom', 'SybilCheck', [N, E, K, SCALE, normalize], PUBLIC);
      const r = rng(100 + normalize);
      for (let i = 0; i < 12; i++) {
        const half = Array.from({ length: E / 2 }, () => [r.int(0, N - 1), r.int(0, N - 1)]).slice(
          0,
          r.int(0, E / 2),
        );
        const edges = half.flatMap(([a, b]) => [
          [a, b],
          [b, a],
        ]);
        const seeds = [...new Set([r.int(0, N - 1), r.int(0, N - 1)])];
        const teleport = uniformTeleport(N, seeds, SCALE);
        const damping = r.bigint(SCALE / 2n, SCALE);
        const node = r.int(0, N - 1);
        const threshold = r.bigint(0n, normalize ? SCALE / 8n : SCALE / 2n);
        const expected = sybilCheck({
          n: N,
          edges,
          teleport,
          damping,
          iterations: K,
          scale: SCALE,
          node,
          threshold,
          normalizeByDegree: normalize === 1,
        });
        const src = Array(E).fill(0);
        const dst = Array(E).fill(0);
        edges.forEach(([s, d], e) => {
          src[e] = s;
          dst[e] = d;
        });
        const w = await prove(c, {
          src,
          dst,
          numEdges: edges.length,
          salt: i,
          teleport: str(teleport),
          damping: damping.toString(),
          node,
          threshold: threshold.toString(),
        });
        assert.equal(await read(c, w, 'trusted'), expected.trusted ? 1n : 0n, `case ${i}`);
      }
    });
  }
});
