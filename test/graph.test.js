import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphCommitment } from '../src/commitment.js';
import { outDegrees } from '../src/pagerank.js';
import { assertUnsatisfiable, circuit, prove, read, str } from './helpers.js';

const N = 4;
const E = 6;

// 0 -> 1, 0 -> 2, 1 -> 2, 2 -> 0, padded to E edges; node 3 is isolated.
const EDGES = [
  [0, 1],
  [0, 2],
  [1, 2],
  [2, 0],
];

function padded(edges, extra = {}) {
  const src = Array(E).fill(0);
  const dst = Array(E).fill(0);
  edges.forEach(([s, d], e) => {
    src[e] = s;
    dst[e] = d;
  });
  return { src, dst, numEdges: edges.length, ...extra };
}

describe('GraphDecoder', () => {
  const decoder = () => circuit('graph.circom', 'GraphDecoder', [N, E]);

  it('decodes active edges, out-degrees and safe divisors', async () => {
    const c = await decoder();
    const w = await prove(c, padded(EDGES));
    assert.deepEqual(await read(c, w, 'active', E), [1n, 1n, 1n, 1n, 0n, 0n]);
    assert.deepEqual(await read(c, w, 'outDegree', N), outDegrees(N, EDGES));
    assert.deepEqual(await read(c, w, 'divisor', N), [2n, 1n, 1n, 1n]);
    assert.deepEqual(await read(c, w, 'srcSel[1]', N), [1n, 0n, 0n, 0n]);
    assert.deepEqual(await read(c, w, 'dstSel[1]', N), [0n, 0n, 1n, 0n]);
    assert.deepEqual(await read(c, w, 'srcSel[5]', N), [0n, 0n, 0n, 0n]);
  });

  it('accepts empty and full edge lists, self-loops and repeated edges', async () => {
    const c = await decoder();
    await prove(c, padded([]));
    const full = [
      [0, 0],
      [0, 0],
      [3, 3],
      [1, 2],
      [1, 2],
      [2, 1],
    ];
    const w = await prove(c, padded(full));
    assert.deepEqual(await read(c, w, 'outDegree', N), outDegrees(N, full));
  });

  it('rejects edges that name a node outside [0, N)', async () => {
    const c = await decoder();
    await assertUnsatisfiable(c, padded([...EDGES.slice(0, 3), [2, N]]));
    await assertUnsatisfiable(c, padded([[N, 0]]));
  });

  it('rejects non-canonical padding', async () => {
    const c = await decoder();
    const input = padded(EDGES);
    input.dst[E - 1] = 1;
    await assertUnsatisfiable(c, input);
  });

  it('rejects numEdges outside [0, E]', async () => {
    const c = await decoder();
    await assertUnsatisfiable(c, padded(EDGES, { numEdges: E + 1 }));
    await assertUnsatisfiable(c, padded(EDGES, { numEdges: -1 }));
  });
});

describe('GraphCommitment', () => {
  const commit = () => circuit('graph.circom', 'GraphCommitment', [N, E]);

  it('matches the off-chain commitment', async () => {
    const c = await commit();
    for (const [edges, salt] of [
      [EDGES, 12345n],
      [[], 1n],
      [EDGES.slice(0, 1), 2n ** 247n],
    ]) {
      const w = await prove(c, { ...padded(edges), salt: salt.toString() });
      assert.equal(await read(c, w, 'out'), await graphCommitment({ edges, maxEdges: E, salt }));
    }
  });

  it('binds the salt, the edge count and the edge order', async () => {
    const base = await graphCommitment({ edges: EDGES, maxEdges: E, salt: 1n });
    const variants = await Promise.all([
      graphCommitment({ edges: EDGES, maxEdges: E, salt: 2n }),
      graphCommitment({ edges: [...EDGES, [0, 0]], maxEdges: E, salt: 1n }),
      graphCommitment({ edges: [EDGES[1], EDGES[0], ...EDGES.slice(2)], maxEdges: E, salt: 1n }),
    ]);
    for (const v of variants) assert.notEqual(v, base);
    assert.deepEqual(str(variants).length, new Set(str(variants)).size);
  });
});
