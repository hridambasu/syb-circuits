import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { wasm: wasmTester } = require('circom_tester');

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INCLUDE = path.join(ROOT, 'node_modules');

const cache = new Map();

/**
 * Compiles `component main = templateName(...templateParams)` from a file under
 * circuits/ (cached for the rest of the test run).
 */
export function circuit(file, templateName, templateParams = [], publicSignals = []) {
  const key = JSON.stringify([file, templateName, templateParams.map(String), publicSignals]);
  if (!cache.has(key)) {
    cache.set(
      key,
      wasmTester(path.join(ROOT, 'circuits', file), {
        templateName,
        templateParams,
        ...(publicSignals.length > 0 ? { templatePublicSignals: publicSignals } : {}),
        include: [INCLUDE],
      }),
    );
  }
  return cache.get(key);
}

/** Compiles one of the entry points in circuits/main as is. */
export function mainCircuit(name) {
  const key = `main:${name}`;
  if (!cache.has(key)) {
    cache.set(key, wasmTester(path.join(ROOT, 'circuits', 'main', `${name}.circom`), { include: [INCLUDE] }));
  }
  return cache.get(key);
}

/** Computes a witness and checks it against every constraint. */
export async function prove(c, input) {
  const witness = await c.calculateWitness(input, true);
  await c.checkConstraints(witness);
  return witness;
}

/** Asserts that no witness exists for `input` (some constraint fails). */
export async function assertUnsatisfiable(c, input, message) {
  await assert.rejects(c.calculateWitness(input, true), /Assert Failed|Error in template/, message);
}

/** Reads `main.<name>` (a scalar or an array) from a witness. */
export async function read(c, witness, name, length) {
  await c.loadSymbols();
  const at = (signal) => {
    const symbol = c.symbols[`main.${signal}`];
    assert.ok(symbol && symbol.varIdx >= 0, `no signal main.${signal}`);
    return witness[symbol.varIdx];
  };
  return length === undefined ? at(name) : Array.from({ length }, (_, i) => at(`${name}[${i}]`));
}

/** Asserts that changing `main.<name>` in a valid witness breaks a constraint. */
export async function assertForgeryRejected(c, witness, name, delta = 1n) {
  await c.loadSymbols();
  const forged = witness.slice();
  forged[c.symbols[`main.${name}`].varIdx] += delta;
  await assert.rejects(c.checkConstraints(forged), /Constraint doesn't match/);
}

/** Small deterministic PRNG (mulberry32) so random tests are reproducible. */
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    bigint: (lo, hi) => lo + BigInt(Math.floor(next() * Number(hi - lo + 1n))),
  };
}

export const str = (xs) => xs.map((x) => x.toString());

/** Reads N, E and K back from the symbols of a compiled PageRankProof or SybilCheck. */
export function dimensions(symbols) {
  const count = (re) =>
    new Set(
      Object.keys(symbols)
        .map((s) => re.exec(s)?.[1])
        .filter(Boolean),
    ).size;
  return {
    nodes: count(/^main\.teleport\[(\d+)\]$/),
    edges: count(/^main\.src\[(\d+)\]$/),
    iterations: count(/^main\.ppr\.steps\[(\d+)\]\./),
  };
}
