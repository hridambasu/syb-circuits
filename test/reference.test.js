import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatFixed, parseFixed } from '../src/fixed.js';
import { parseGraph } from '../src/graph.js';
import { pagerankInput } from '../src/inputs.js';
import { outDegrees, personalizedPageRank, uniformTeleport } from '../src/pagerank.js';
import { CIRCUITS, SCALE } from '../src/params.js';

describe('fixed point', () => {
  it('parses and formats six-decimal values exactly', () => {
    assert.equal(parseFixed('0.85', SCALE), 850_000n);
    assert.equal(parseFixed('1', SCALE), SCALE);
    assert.equal(parseFixed('0.000001', SCALE), 1n);
    assert.equal(parseFixed('2.50', SCALE), 2_500_000n);
    assert.equal(parseFixed('0.1000000', SCALE), 100_000n);
    assert.equal(formatFixed(850_000n, SCALE), '0.850000');
    assert.equal(formatFixed(12_345_678n, SCALE), '12.345678');
  });

  it('rejects malformed or over-precise values', () => {
    for (const bad of ['-0.5', 'abc', '0.0000001', '1e-3', '']) {
      assert.throws(() => parseFixed(bad, SCALE), undefined, bad);
    }
  });
});

describe('uniformTeleport', () => {
  it('sums to exactly SCALE', () => {
    for (const seeds of [[0], [0, 1, 2], [5, 3, 1, 4, 2, 0, 6]]) {
      const t = uniformTeleport(8, seeds, SCALE);
      assert.equal(
        t.reduce((a, b) => a + b, 0n),
        SCALE,
      );
      assert.ok(t.every((x, v) => (seeds.includes(v) ? x > 0n : x === 0n)));
    }
  });
});

describe('parseGraph', () => {
  it('resolves labels and expands undirected edges', () => {
    const g = parseGraph({
      nodes: ['a', 'b', 'c'],
      edges: [
        ['a', 'b'],
        ['b', 'c'],
      ],
      seeds: ['c'],
    });
    assert.deepEqual(g.edges, [
      [0, 1],
      [1, 0],
      [1, 2],
      [2, 1],
    ]);
    assert.deepEqual(g.seeds, [2]);
  });

  it('keeps directed edges as given and accepts a node count', () => {
    const g = parseGraph({
      directed: true,
      nodes: 3,
      edges: [
        [0, 2],
        ['2', '1'],
      ],
    });
    assert.deepEqual(g.edges, [
      [0, 2],
      [2, 1],
    ]);
  });

  it('reports unknown nodes and duplicates', () => {
    assert.throws(() => parseGraph({ nodes: ['a'], edges: [['a', 'b']] }), /unknown node "b"/);
    assert.throws(() => parseGraph({ nodes: ['a', 'a'] }), /unique/);
  });
});

describe('personalizedPageRank', () => {
  it('reaches the textbook stationary distribution on a cycle', () => {
    const n = 4;
    const edges = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
    ];
    const teleport = uniformTeleport(n, [0, 1, 2, 3], SCALE);
    const { rank } = personalizedPageRank({
      n,
      edges,
      teleport,
      damping: 850_000n,
      iterations: 20,
      scale: SCALE,
    });
    assert.deepEqual(rank, Array(n).fill(250_000n));
  });

  it('sends a dangling node’s rank back through the teleport vector', () => {
    // 0 -> 1, and 1 has no outgoing edges.
    const { rank } = personalizedPageRank({
      n: 2,
      edges: [[0, 1]],
      teleport: [SCALE, 0n],
      damping: SCALE,
      iterations: 2,
      scale: SCALE,
    });
    // step 1: [0, 1]; step 2: node 1 is dangling, so its mass returns to node 0.
    assert.deepEqual(rank, [SCALE, 0n]);
  });

  it('counts out-degrees with repeats and self-loops', () => {
    assert.deepEqual(
      outDegrees(3, [
        [0, 0],
        [0, 1],
        [0, 1],
        [2, 0],
      ]),
      [3n, 0n, 1n],
    );
  });

  it('refuses graphs larger than the circuit', async () => {
    const graph = parseGraph({ nodes: 17, edges: [] });
    await assert.rejects(pagerankInput(graph, CIRCUITS.pagerank), /at most 16/);
  });
});
