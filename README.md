# syb-circuits

[![CI](https://github.com/hridambasu/syb-circuits/actions/workflows/ci.yml/badge.svg)](https://github.com/hridambasu/syb-circuits/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![circom](https://img.shields.io/badge/circom-2.1.6%2B-informational)

Zero-knowledge circuits in [Circom](https://docs.circom.io) for Sybil
resistance. They prove the result of PageRank and SybilRank-style trust
propagation over a social graph **without revealing the graph**: a verifier
learns that an account is (or is not) trusted, and nothing else.

## Why

Graph-based Sybil defences such as
[SybilRank](https://www.usenix.org/conference/nsdi12/technical-sessions/presentation/cao)
spread trust from a few known-honest seed accounts through the social graph.
Fake accounts can befriend each other freely, but they have few real
friendships with honest users, so little trust reaches them. The catch is that
running the algorithm requires the whole social graph, which no platform can
publish.

These circuits let the holder of the graph publish a commitment to it and then
prove, for any account, what the trust computation says about that account.
Anyone can check the proof against the commitment; the edges, the other
accounts and every trust score stay private.

## Circuits

| Circuit                                           | Proves                                                                                                                              | Public                                                                          | Constraints |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------- |
| [`pagerank`](circuits/main/pagerank.circom)       | `rank` is the result of 10 iterations of personalized PageRank over the committed graph                                             | teleport vector, damping, graph commitment, rank vector                         | 57,822      |
| [`sybil_check`](circuits/main/sybil_check.circom) | account `node` does (or does not) have degree-normalized trust ≥ `threshold` after 4 iterations of trust propagation from the seeds | seeds (teleport vector), damping, account, threshold, graph commitment, verdict | 27,063      |

Both are instantiated for graphs of up to 16 nodes and 64 directed edges (32
friendships) with six decimal places of fixed-point precision. The sizes are
template parameters; see [Changing the parameters](docs/DESIGN.md#changing-the-parameters).

They are built from reusable templates:

| Template                                  | File                                                      | Role                                                                        |
| ----------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------- |
| `GraphDecoder`                            | [`graph.circom`](circuits/graph.circom)                   | validates a padded edge list, builds one-hot edge selectors and out-degrees |
| `GraphCommitment`                         | [`graph.circom`](circuits/graph.circom)                   | salted Poseidon commitment to the edge list                                 |
| `PageRankStep`                            | [`pagerank.circom`](circuits/pagerank.circom)             | one fixed-point power iteration with dangling-node handling                 |
| `PersonalizedPageRank`                    | [`pagerank.circom`](circuits/pagerank.circom)             | input validation plus `K` steps                                             |
| `PageRankProof`                           | [`pagerank.circom`](circuits/pagerank.circom)             | PageRank bound to a graph commitment                                        |
| `SybilCheck`                              | [`sybil.circom`](circuits/sybil.circom)                   | trust threshold test for one account                                        |
| `DivRemConst`, `DivRemVar`, `MulDivConst` | [`lib/arithmetic.circom`](circuits/lib/arithmetic.circom) | range-checked integer division                                              |
| `GatedOneHot`                             | [`lib/select.circom`](circuits/lib/select.circom)         | one-hot encoding with an enable bit                                         |
| `PoseidonArray`                           | [`lib/hash.circom`](circuits/lib/hash.circom)             | Poseidon hash of an array of any length                                     |

## How it works

Each iteration moves rank along the edges in fixed point (`SCALE = 10^6`
represents 1.0):

```
pushed[u] = floor(damping · rank[u] / SCALE)
share[u]  = floor(pushed[u] / max(outDegree[u], 1))
flow[v]   = Σ share[u] over edges u → v
pool      = Σ rank − Σ share[u] · outDegree[u]       restart mass, dangling nodes, rounding
next[v]   = flow[v] + floor(pool · teleport[v] / SCALE)
```

With a uniform `teleport` vector this is ordinary PageRank. With `teleport`
spread over trusted seeds, `damping = 1` and about `log2 N` iterations it is
SybilRank's trust propagation; `sybil_check` then divides trust by degree, as
SybilRank does, and compares it with the threshold.

Every division is a hint checked by `in = q·d + r` with range-checked `q` and
`r < d`, so the prover has no freedom in the result. The graph enters only
through a salted Poseidon commitment. [docs/DESIGN.md](docs/DESIGN.md) gives
the full specification and the soundness argument for each gadget.

## Quick start

You need Node.js 20 or later and [circom](https://docs.circom.io/getting-started/installation/)
2.1.6 or later (CI uses 2.2.2).

```sh
git clone https://github.com/hridambasu/syb-circuits.git
cd syb-circuits
npm install
npm test        # 40 tests: gadgets, soundness checks, circuits vs. the reference implementation
npm run demo    # trusted setup, then prove and verify a few accounts of the example graph
```

`npm run demo` downloads the 2^16 [Hermez powers of tau](https://github.com/iden3/snarkjs) file
on first use. Its output for the [example graph](examples/social-graph.json), in
which six Sybils reach ten honest accounts through just two attack edges (to
judy and heidi), on a 2-vCPU machine:

```
Graph: 16 accounts, 32 friendships; seeds: alice, dave, grace
Threshold: trust/degree >= 0.01

┌─────────┬───────────┬─────────┬────────────────┬──────────────────────────┬──────────────┐
│ (index) │ account   │ trusted │ proof verifies │ flipped verdict rejected │ proving time │
├─────────┼───────────┼─────────┼────────────────┼──────────────────────────┼──────────────┤
│ 0       │ 'alice'   │ true    │ true           │ true                     │ '2.18 s'     │
│ 1       │ 'judy'    │ true    │ true           │ true                     │ '1.92 s'     │
│ 2       │ 'heidi'   │ true    │ true           │ true                     │ '1.91 s'     │
│ 3       │ 'sybil-1' │ false   │ true           │ true                     │ '1.93 s'     │
│ 4       │ 'sybil-4' │ false   │ true           │ true                     │ '2.00 s'     │
└─────────┴───────────┴─────────┴────────────────┴──────────────────────────┴──────────────┘

Graph commitment shared by every proof: 2115937617555214842998156967643818744455070532365937182292435899253349622996
```

## Using your own graph

A graph file lists nodes, edges and (for Sybil checks) trusted seeds:

```json
{
  "directed": false,
  "nodes": ["alice", "bob", "carol", "mallory"],
  "edges": [
    ["alice", "bob"],
    ["bob", "carol"],
    ["carol", "mallory"]
  ],
  "seeds": ["alice"]
}
```

`nodes` may also be a count, with edges given as indices. Without seeds the
teleport vector is uniform over all nodes. Then:

```sh
npm run compile                                  # build/<circuit>/: r1cs, wasm, sym
npm run setup -- sybil_check                     # proving and verification keys, Verifier.sol

# Print the trust table and write the circuit input
npm run input -- sybil_check my-graph.json --node mallory --threshold 0.01 \
  --out build/input.json --expected build/expected.json

npm run prove -- sybil_check build/input.json    # build/sybil_check/proof.json, public.json
```

`make-input` prints every account's trust and trust/degree so you can pick a
threshold, and accepts `--damping` and `--salt` (otherwise a random 248-bit
salt is used; keep it to reproduce the same commitment). For `pagerank`, run
the same commands with `pagerank` and no `--node`/`--threshold`. Set
`PTAU=/path/to/file.ptau` to use your own powers of tau, or `PTAU=local` to
generate an (insecure) one locally.

`src/` can also be used as a library: `personalizedPageRank`, `sybilCheck`
and `graphCommitment` compute exactly what the circuits compute.

## Repository layout

```
circuits/
  lib/            arithmetic, one-hot and Poseidon gadgets
  graph.circom    edge-list validation and commitment
  pagerank.circom PageRank step, PersonalizedPageRank, PageRankProof
  sybil.circom    SybilCheck
  main/           entry points compiled by the scripts
src/              JavaScript reference implementation and input builder
scripts/          compile, setup, prove, make-input and demo
examples/         example social and web graphs
test/             node:test suites run with circom_tester
docs/DESIGN.md    specification, soundness notes and costs
```

## Limitations

- The proofs show the computation over the committed graph is correct, not
  that the graph is truthful. The party committing to it is trusted for that;
  publishing the commitment keeps it fixed across queries.
- Graph sizes are fixed at compile time, and cost grows with `N · E · K`.
- The seed set and the queried account are public.
- `scripts/setup.sh` makes a single phase 2 contribution: enough for testing,
  not for production.
- The circuits have not been audited.

## References

- Q. Cao, M. Sirivianos, X. Yang and T. Pregueiro. _Aiding the Detection of
  Fake Accounts in Large Scale Social Online Services._ NSDI 2012.
- L. Page, S. Brin, R. Motwani and T. Winograd. _The PageRank Citation
  Ranking: Bringing Order to the Web._ Stanford InfoLab, 1999.
- L. Grassi, D. Khovratovich, C. Rechberger, A. Roy and M. Schofnegger.
  _Poseidon: A New Hash Function for Zero-Knowledge Proof Systems._ USENIX
  Security 2021.
- J. Groth. _On the Size of Pairing-based Non-interactive Arguments._
  EUROCRYPT 2016.

## License

[MIT](LICENSE) © Hridam Basu
