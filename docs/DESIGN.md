# Design notes

This document specifies exactly what each circuit computes and why its
constraints pin that computation down. `src/pagerank.js` implements the same
arithmetic with BigInts, and the tests check the two agree on every output.

## Notation

- `N` maximum number of nodes, `E` maximum number of directed edges, `K`
  number of power iterations. All three are fixed when a circuit is compiled.
- `SCALE` is the fixed-point unit: the integer `SCALE` represents 1.0. The
  circuits in `circuits/main` use `SCALE = 10^6`, i.e. six decimal places.
- `a \ b` is integer (floor) division. All values below are non-negative
  integers far smaller than the BN254 scalar field order
  `p ≈ 2^253.6`, so field arithmetic coincides with integer arithmetic once
  the range checks described below hold.

## Graph encoding

A graph is a list of directed edges `src[e] -> dst[e]` padded to length `E`,
plus `numEdges`. Undirected graphs list each edge in both directions (the
input builder does this for `"directed": false` graph files).

`GraphDecoder(N, E)` enforces:

| Constraint                             | Purpose                                                    |
| -------------------------------------- | ---------------------------------------------------------- |
| `0 <= numEdges <= E`                   | edge count is meaningful                                   |
| `active[e] = (e < numEdges)`           | the first `numEdges` slots are edges                       |
| active edge: `src[e], dst[e] ∈ [0, N)` | edges name real nodes                                      |
| padding: `src[e] = dst[e] = 0`         | one encoding per edge list, so the commitment is canonical |

It then exposes one-hot selector matrices `srcSel[e][u]`, `dstSel[e][v]`
(all-zero rows for padding), `outDegree[u] = Σ_e srcSel[e][u]` and
`divisor[u] = max(outDegree[u], 1)`. Self-loops and repeated edges are legal
and simply count towards out-degree, as in a multigraph.

The one-hot rows come from `GatedOneHot(N)`, which constrains
`out[i] · (index − i) = 0` for every `i` and `Σ out = enabled`. The first
constraint forces every entry except `out[index]` to zero; the second then
forces `out[index] = enabled`. If `enabled = 1` and `index ∉ [0, N)`, the sum
would be zero, so no witness exists.

## Graph commitment

```
GraphCommitment = PoseidonArray(salt, numEdges, leaf_0, ..., leaf_{E-1})
leaf_e          = src[e] · 2^16 + dst[e]
```

`PoseidonArray` absorbs 15 elements at a time into a 16-input Poseidon,
chaining the previous digest into the first slot (starting from 0). Because
`GraphDecoder` bounds node ids by `N <= 2^16`, the leaf encoding is
injective. The salt is a private 248-bit random value; without it a small
graph could be found by brute force from its commitment.

## Personalized PageRank in fixed point

`PageRankStep(N, E, SCALE)` maps a rank vector `rank` to `next`:

```
pushed[u] = (damping · rank[u]) \ SCALE        mass u sends along its edges
share[u]  = pushed[u] \ divisor[u]             mass per outgoing edge
flow[v]   = Σ_{active e, dst[e] = v} share[src[e]]
pool      = Σ_u rank[u] − Σ_u share[u] · outDegree[u]
next[v]   = flow[v] + (pool · teleport[v]) \ SCALE
```

`pool` gathers everything that did not travel along an edge: the
`(1 − damping)` restart mass, the whole rank of dangling nodes (out-degree 0,
so nothing is sent) and the rounding dust of the two divisions. It is handed
back through the teleport vector, which is the standard treatment of dangling
nodes. Consequently `Σ next = Σ rank − (rounding of the last line)`, so at
most `N` units (`N · 10^-6`) are lost per iteration and rank never grows.

`PersonalizedPageRank(N, E, K, SCALE)` validates its inputs and runs `K`
steps from `rank_0 = teleport`:

- every `teleport[v] < 2^32` and `Σ teleport = SCALE` (the range checks stop
  the sum from wrapping around the field, so each entry is at most `SCALE`);
- `0 <= damping <= SCALE`.

The graph is decoded once and its selector matrices are reused by every
step.

With a uniform teleport vector over all nodes this is ordinary PageRank. With
a teleport vector concentrated on trusted seed accounts and `damping = SCALE`
it is the trust propagation of SybilRank (Cao et al., NSDI 2012): an
early-terminated power iteration from the seeds, where `K ≈ log2 N` stops
before trust has had time to leak across the few attack edges into a Sybil
region. Rank held by isolated or dangling accounts returns to the seeds.

### Division gadgets

- `DivRemConst(D, Q)` constrains `in = q·D + r`, `q < 2^Q`, `r < 2^bits(D)`
  and `r < D`.
- `DivRemVar(Q, DB)` constrains `in = q·d + r`, `q < 2^Q`, `r < 2^DB` and
  `r < d`, for a divisor the caller guarantees satisfies `0 < d < 2^DB`
  (here `d = max(outDegree, 1) <= E`).

In both, `q·d + r < 2^(Q + DB) ≪ p`, so the field equation holds over the
integers and `(q, r)` is the unique Euclidean quotient and remainder. The
range check on `q` matters: without it, for any `r' < d` the prover could take
`q' = (in − r') · d^{-1} mod p`. The tests try exactly these forgeries
against the constraint-only templates (`DivRemConstConstraints`,
`DivRemVarConstraints`, `GatedOneHotConstraints`).

All quotients use 32-bit range checks (`rankBits()` in `pagerank.circom`),
enough for any `SCALE < 2^32` because total rank never exceeds `SCALE`.

## Sybil check

`SybilCheck(N, E, K, SCALE, NORMALIZE_BY_DEGREE)` runs
`PersonalizedPageRank`, selects `trust = rank[node]` and
`degree = divisor[node]` with a one-hot vector (`node` must be in `[0, N)`),
and outputs

```
trusted = trust >= threshold · degree     (NORMALIZE_BY_DEGREE = 1)
trusted = trust >= threshold              (NORMALIZE_BY_DEGREE = 0)
```

Degree normalization is SybilRank's final step: it ranks by trust per edge, so
an account cannot look trustworthy just by having many edges. Comparing
`trust >= threshold · degree` avoids a division and is equivalent to
`trust \ degree >= threshold` for integer thresholds; `normalizedTrust()` in
`src/pagerank.js` computes that score so thresholds can be chosen from it.
`trust` and `threshold` are range-checked to 32 bits so the 39-bit comparator
is sound.

## Public signals

snarkjs orders public signals as outputs first, then public inputs, each in
declaration order.

| Circuit       | Public signals                                                         |
| ------------- | ---------------------------------------------------------------------- |
| `pagerank`    | `graphCommitment, rank[0..N-1], teleport[0..N-1], damping`             |
| `sybil_check` | `graphCommitment, trusted, teleport[0..N-1], damping, node, threshold` |

Private in both: `src`, `dst`, `numEdges`, `salt`.

## Cost

Constraints with `circom --O2` (circom 2.2.2):

| Circuit       | N   | E   | K   | Constraints |
| ------------- | --- | --- | --- | ----------- |
| `pagerank`    | 16  | 64  | 10  | 57,822      |
| `sybil_check` | 16  | 64  | 4   | 27,063      |

Per iteration the cost is roughly `2·E·N` multiplications for gathering and
scattering shares plus about 200 constraints per node for the three divisions
and their range checks. Decoding the graph costs about `2·E·N`, and the
commitment one 16-input Poseidon per 15 edges.

## Changing the parameters

Edit the `component main` line in `circuits/main/*.circom` and the matching
entry in `src/params.js` (a test fails if they disagree). Larger circuits
need a larger powers-of-tau file: set `PTAU_POWER` for `scripts/setup.sh` so
that `2^PTAU_POWER` exceeds the constraint count.

## Trust assumptions and limitations

- **The graph itself is not proven.** The proofs show the computation over the
  committed graph is correct. Whoever commits to the graph (typically the
  platform operating it) is trusted to commit to the real one; publishing or
  anchoring the commitment (for example on-chain) stops it from being changed
  between queries.
- **Seeds are public.** The teleport vector is a public input so a verifier
  knows which accounts the trust is rooted in.
- **Linkability.** Proofs against the same commitment are linkable to that
  graph by design. The account index in `sybil_check` is public.
- **Rounding.** Results are floors in six-decimal fixed point, reproduced bit
  for bit by `src/pagerank.js`.
- **Setup.** Groth16 needs a circuit-specific phase 2. `scripts/setup.sh`
  makes a single random contribution, which is fine for testing but not for
  production.
- **Not audited.**
