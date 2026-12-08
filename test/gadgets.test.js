import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { poseidonArray } from '../src/commitment.js';
import { assertUnsatisfiable, circuit, prove, read, rng } from './helpers.js';

const P = 21888242871839275222246405745257275088548364400416711303968174571867750985217n;
const mod = (x) => ((x % P) + P) % P;

describe('DivRemConst', () => {
  const D = 1_000_000n;

  it('computes floor division and remainder', async () => {
    const c = await circuit('lib/arithmetic.circom', 'DivRemConst', [D, 32]);
    const r = rng(1);
    for (const value of [0n, 1n, D - 1n, D, D + 1n, 999_999_999_999n, r.bigint(0n, 2n ** 50n)]) {
      const w = await prove(c, { in: value });
      assert.equal(await read(c, w, 'q'), value / D);
      assert.equal(await read(c, w, 'r'), value % D);
    }
  });

  it('accepts only the true quotient and remainder', async () => {
    const c = await circuit('lib/arithmetic.circom', 'DivRemConstConstraints', [D, 32]);
    const value = 123_456_000_005n; // small remainder, so r + D still fits in 20 bits
    const q = value / D;
    const r = value % D;
    await prove(c, { in: value, q, r });
    const forgeries = [
      [q + 1n, mod(r - D)], // remainder goes negative
      [q - 1n, r + D], // remainder too large
      [mod((value - (r + 1n)) * modInverse(D)), r + 1n], // any remainder, quotient wraps the field
      [q, r + 1n], // equation fails
    ];
    for (const [fq, fr] of forgeries) {
      await assertUnsatisfiable(c, { in: value, q: fq, r: fr }, `accepted q=${fq} r=${fr}`);
    }
  });

  it('rejects quotients wider than Q_BITS', async () => {
    const c = await circuit('lib/arithmetic.circom', 'DivRemConst', [D, 32]);
    await assertUnsatisfiable(c, { in: 2n ** 32n * D });
  });
});

describe('DivRemVar', () => {
  it('divides by a signal', async () => {
    const c = await circuit('lib/arithmetic.circom', 'DivRemVar', [32, 7]);
    for (const [value, d] of [
      [0n, 1n],
      [10n, 3n],
      [999_999n, 64n],
      [5n, 127n],
    ]) {
      const w = await prove(c, { in: value, d });
      assert.equal(await read(c, w, 'q'), value / d);
      assert.equal(await read(c, w, 'r'), value % d);
    }
  });

  it('accepts only the true quotient and remainder', async () => {
    const c = await circuit('lib/arithmetic.circom', 'DivRemVarConstraints', [32, 7]);
    const [value, d] = [1_000n, 7n];
    await prove(c, { in: value, d, q: value / d, r: value % d });
    await assertUnsatisfiable(c, { in: value, d, q: value / d - 1n, r: (value % d) + d });
    await assertUnsatisfiable(c, { in: value, d, q: value / d + 1n, r: mod((value % d) - d) });
    await assertUnsatisfiable(c, { in: value, d, q: mod((value - 1n) * modInverse(d)), r: 1n });
  });
});

describe('GatedOneHot', () => {
  const N = 5;
  const oneHot = (i) => Array.from({ length: N }, (_, j) => (i === j ? 1 : 0));

  it('encodes indices in range and all zeros when disabled', async () => {
    const c = await circuit('lib/select.circom', 'GatedOneHot', [N]);
    for (let i = 0; i < N; i++) {
      assert.deepEqual(
        await read(c, await prove(c, { index: i, enabled: 1 }), 'out', N),
        oneHot(i).map(BigInt),
      );
    }
    assert.deepEqual(
      await read(c, await prove(c, { index: 0, enabled: 0 }), 'out', N),
      oneHot(-1).map(BigInt),
    );
  });

  it('rejects an out-of-range index when enabled', async () => {
    const c = await circuit('lib/select.circom', 'GatedOneHot', [N]);
    await assertUnsatisfiable(c, { index: N, enabled: 1 });
    await assertUnsatisfiable(c, { index: P - 1n, enabled: 1 });
  });

  it('accepts only the true encoding', async () => {
    const c = await circuit('lib/select.circom', 'GatedOneHotConstraints', [N]);
    await prove(c, { index: 2, enabled: 1, out: oneHot(2) });
    await assertUnsatisfiable(c, { index: 2, enabled: 1, out: oneHot(3) });
    await assertUnsatisfiable(c, { index: 2, enabled: 1, out: oneHot(-1) });
    await assertUnsatisfiable(c, { index: 2, enabled: 0, out: oneHot(2) });
    await assertUnsatisfiable(c, { index: 2, enabled: 1, out: [0, 1, 1, P - 1n, 0] });
  });
});

describe('PoseidonArray', () => {
  it('matches the off-chain implementation across chunk boundaries', async () => {
    for (const n of [1, 15, 16, 31]) {
      const c = await circuit('lib/hash.circom', 'PoseidonArray', [n]);
      const values = Array.from({ length: n }, (_, i) => BigInt(i * 7919 + 1));
      const w = await prove(c, { in: values });
      assert.equal(await read(c, w, 'out'), await poseidonArray(values));
    }
  });
});

function modInverse(a) {
  // Fermat: a^(p-2) mod p
  let result = 1n;
  let base = mod(a);
  let e = P - 2n;
  while (e > 0n) {
    if (e & 1n) result = (result * base) % P;
    base = (base * base) % P;
    e >>= 1n;
  }
  return result;
}
