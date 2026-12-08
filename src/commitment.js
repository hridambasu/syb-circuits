/**
 * Off-chain computation of the Poseidon commitments in circuits/lib/hash.circom
 * and circuits/graph.circom.
 */
import { randomBytes } from 'node:crypto';
import { buildPoseidon } from 'circomlibjs';

const RATE = 15;
let poseidonInstance;

async function poseidon() {
  poseidonInstance ??= await buildPoseidon();
  return poseidonInstance;
}

/** PoseidonArray(n): absorb 15 elements at a time, chaining the digest. */
export async function poseidonArray(values) {
  const hash = await poseidon();
  let acc = 0n;
  for (let i = 0; i < values.length; i += RATE) {
    const chunk = values.slice(i, i + RATE).map(BigInt);
    while (chunk.length < RATE) chunk.push(0n);
    acc = hash.F.toObject(hash([acc, ...chunk]));
  }
  return acc;
}

/**
 * GraphCommitment(N, E) over an edge list padded with (0, 0) to `maxEdges`.
 */
export async function graphCommitment({ edges, maxEdges, salt }) {
  if (edges.length > maxEdges) throw new Error(`${edges.length} edges exceed the limit of ${maxEdges}`);
  const leaves = Array.from({ length: maxEdges }, (_, e) =>
    e < edges.length ? BigInt(edges[e][0]) * 65536n + BigInt(edges[e][1]) : 0n,
  );
  return poseidonArray([BigInt(salt), BigInt(edges.length), ...leaves]);
}

/** A uniformly random 248-bit salt (always below the BN254 scalar field order). */
export function randomSalt() {
  return BigInt(`0x${randomBytes(31).toString('hex')}`);
}
