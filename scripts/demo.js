#!/usr/bin/env node
/**
 * End-to-end demo of the sybil_check circuit on examples/social-graph.json.
 *
 * For a few accounts it proves whether the account is trusted, verifies the
 * proof, and checks that flipping the public verdict makes verification fail.
 * Every proof is against the same graph commitment; the graph and the trust
 * scores stay private.
 *
 * Run through `npm run demo`, which compiles the circuit and runs the trusted
 * setup first if needed.
 */
import { readFile } from 'node:fs/promises';
import * as snarkjs from 'snarkjs';
import { randomSalt } from '../src/commitment.js';
import { readGraph } from '../src/graph.js';
import { sybilInput } from '../src/inputs.js';
import { CIRCUITS } from '../src/params.js';

const ACCOUNTS = ['alice', 'judy', 'heidi', 'sybil-1', 'sybil-4'];
const THRESHOLD = '0.01';
const dir = 'build/sybil_check';

const params = CIRCUITS.sybil_check;
const graph = await readGraph('examples/social-graph.json');
const vkey = JSON.parse(await readFile(`${dir}/verification_key.json`, 'utf8'));
const salt = randomSalt();

console.log(
  `Graph: ${graph.n} accounts, ${graph.edges.length / 2} friendships; seeds: ${graph.seeds.map((s) => graph.labels[s]).join(', ')}`,
);
console.log(`Threshold: trust/degree >= ${THRESHOLD}\n`);

const rows = [];
let commitment;
for (const account of ACCOUNTS) {
  const { input, expected } = await sybilInput(graph, params, { node: account, threshold: THRESHOLD, salt });
  const started = performance.now();
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(
    input,
    `${dir}/sybil_check_js/sybil_check.wasm`,
    `${dir}/sybil_check.zkey`,
  );
  const provingMs = performance.now() - started;

  // Public signals: [graphCommitment, trusted, teleport[16], damping, node, threshold]
  const [graphCommitment, trusted] = publicSignals;
  commitment ??= graphCommitment;
  const verified = await snarkjs.groth16.verify(vkey, publicSignals, proof);
  const flipped = publicSignals.slice();
  flipped[1] = trusted === '1' ? '0' : '1';
  const forgedRejected = !(await snarkjs.groth16.verify(vkey, flipped, proof));

  if (
    graphCommitment !== commitment ||
    graphCommitment !== expected.graphCommitment ||
    trusted !== expected.trusted
  ) {
    throw new Error(`unexpected public signals for ${account}`);
  }
  rows.push({
    account,
    trusted: trusted === '1',
    'proof verifies': verified,
    'flipped verdict rejected': forgedRejected,
    'proving time': `${(provingMs / 1000).toFixed(2)} s`,
  });
}

console.table(rows);
console.log(`\nGraph commitment shared by every proof: ${commitment}`);
await globalThis.curve_bn128?.terminate?.();
process.exit(rows.every((r) => r['proof verifies'] && r['flipped verdict rejected']) ? 0 : 1);
