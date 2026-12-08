/**
 * Loading graph files.
 *
 * A graph file is JSON of the form
 *
 *   {
 *     "description": "optional free text",
 *     "directed": false,
 *     "nodes": ["alice", "bob", "carol"],     // labels, or a node count
 *     "edges": [["alice", "bob"], ["bob", "carol"]],
 *     "seeds": ["alice"]                      // optional: trusted accounts
 *   }
 *
 * Edges and seeds refer to nodes by label (or by index when `nodes` is a
 * count). Undirected edges are expanded into both directions.
 */
import { readFile } from 'node:fs/promises';

export async function readGraph(path) {
  return parseGraph(JSON.parse(await readFile(path, 'utf8')));
}

export function parseGraph(spec) {
  const labels = Array.isArray(spec.nodes)
    ? spec.nodes.map(String)
    : Array.from({ length: Number(spec.nodes) }, (_, i) => String(i));
  if (labels.length === 0) throw new Error('graph has no nodes');
  if (new Set(labels).size !== labels.length) throw new Error('node labels must be unique');

  const index = new Map(labels.map((label, i) => [label, i]));
  const resolve = (ref) => {
    const i = index.get(String(ref));
    if (i === undefined) throw new Error(`unknown node "${ref}"`);
    return i;
  };

  const directed = Boolean(spec.directed);
  const edges = [];
  for (const edge of spec.edges ?? []) {
    if (!Array.isArray(edge) || edge.length !== 2) throw new Error(`malformed edge ${JSON.stringify(edge)}`);
    const [src, dst] = edge.map(resolve);
    edges.push([src, dst]);
    if (!directed) edges.push([dst, src]);
  }

  const seeds = (spec.seeds ?? []).map(resolve);
  if (new Set(seeds).size !== seeds.length) throw new Error('seeds must be unique');

  return { description: spec.description ?? '', labels, n: labels.length, directed, edges, seeds, resolve };
}
