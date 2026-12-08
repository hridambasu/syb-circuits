#!/usr/bin/env node
/**
 * Builds the input for one of the circuits in circuits/main from a graph file,
 * and prints the scores the circuit will compute.
 *
 *   node scripts/make-input.js pagerank examples/web-graph.json --out build/pagerank.input.json
 *   node scripts/make-input.js sybil_check examples/social-graph.json \
 *        --node sybil-1 --threshold 0.01 --out build/sybil_check.input.json
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { formatFixed } from '../src/fixed.js';
import { readGraph } from '../src/graph.js';
import { pagerankInput, sybilInput } from '../src/inputs.js';
import { circuitParams } from '../src/params.js';

const USAGE = `Usage: node scripts/make-input.js <pagerank|sybil_check> <graph.json> [options]

Options:
  --damping <x>      damping factor in [0, 1]  (default: 0.85 for pagerank, 1 for sybil_check)
  --node <label>     account to classify       (sybil_check, required)
  --threshold <x>    trust threshold; degree-normalized for sybil_check (required)
  --salt <n>         commitment salt           (default: random 248-bit value)
  --out <file>       write the circuit input here   (default: stdout)
  --expected <file>  write the expected public outputs here
  -q, --quiet        do not print the score table
  -h, --help         show this message`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      damping: { type: 'string' },
      node: { type: 'string' },
      threshold: { type: 'string' },
      salt: { type: 'string' },
      out: { type: 'string' },
      expected: { type: 'string' },
      quiet: { type: 'boolean', short: 'q' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || positionals.length !== 2) {
    console.error(USAGE);
    process.exit(values.help ? 0 : 1);
  }

  const [circuit, graphPath] = positionals;
  const params = circuitParams(circuit);
  const graph = await readGraph(graphPath);
  const options = {
    damping: values.damping,
    salt: values.salt,
    node: values.node,
    threshold: values.threshold,
  };
  const result =
    circuit === 'sybil_check'
      ? await sybilInput(graph, params, options)
      : await pagerankInput(graph, params, options);

  if (!values.quiet) printReport(circuit, graph, params, result);
  await emit(values.out, result.input);
  if (values.expected) await emit(values.expected, result.expected);
}

function printReport(circuit, graph, params, { report, expected }) {
  const f = (x) => formatFixed(x, params.scale);
  const rows = graph.labels.map((label, v) => {
    const row = {
      node: label,
      'out-degree': Number(report.degree[v]),
      teleport: f(report.teleport[v]),
      [circuit === 'sybil_check' ? 'trust' : 'rank']: f(report.rank[v]),
    };
    if (circuit === 'sybil_check' && params.normalizeByDegree) row['trust/degree'] = f(report.score[v]);
    return row;
  });
  console.error(`${graph.description ? `${graph.description}\n\n` : ''}${params.iterations} iterations:`);
  console.table(rows);
  if (circuit === 'sybil_check') {
    const verdict = report.trusted ? 'trusted' : 'NOT trusted';
    console.error(`${graph.labels[report.node]} is ${verdict} at threshold ${f(report.threshold)}`);
  }
  console.error(`graph commitment: ${expected.graphCommitment}`);
}

async function emit(path, data) {
  const json = `${JSON.stringify(data, null, 2)}\n`;
  if (!path) {
    process.stdout.write(json);
    return;
  }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, json);
}

main().catch((err) => {
  console.error(`error: ${err.message}`);
  process.exit(1);
});
