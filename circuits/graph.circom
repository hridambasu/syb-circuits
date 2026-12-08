pragma circom 2.1.6;

include "circomlib/circuits/comparators.circom";
include "./lib/arithmetic.circom";
include "./lib/hash.circom";
include "./lib/select.circom";

// Validates a padded edge list and decodes it into selector matrices.
//
// A graph on nodes {0, ..., N-1} is given as up to E directed edges
// src[e] -> dst[e]. Only the first numEdges entries are edges; the rest are
// padding and must be (0, 0), so every edge list has exactly one encoding.
// Undirected graphs are encoded by listing each edge in both directions.
// Self-loops and repeated edges are allowed and count towards out-degree.
//
// Outputs
//   active[e]      1 if e < numEdges, else 0
//   srcSel[e][u]   1 iff edge e is active and src[e] == u
//   dstSel[e][v]   1 iff edge e is active and dst[e] == v
//   outDegree[u]   number of active edges leaving u
//   divisor[u]     max(outDegree[u], 1), safe to divide by
template GraphDecoder(N, E) {
    assert(N > 0);
    assert(E > 0);
    var E_BITS = bitLength(E + 1);

    signal input src[E];
    signal input dst[E];
    signal input numEdges;

    signal output active[E];
    signal output srcSel[E][N];
    signal output dstSel[E][N];
    signal output outDegree[N];
    signal output divisor[N];

    // 0 <= numEdges <= E
    component numEdgesRange = RangeCheck(E_BITS);
    numEdgesRange.in <== numEdges;
    component numEdgesBound = LessEqThan(E_BITS);
    numEdgesBound.in[0] <== numEdges;
    numEdgesBound.in[1] <== E;
    numEdgesBound.out === 1;

    component isActive[E];
    component srcOneHot[E];
    component dstOneHot[E];
    for (var e = 0; e < E; e++) {
        isActive[e] = LessThan(E_BITS);
        isActive[e].in[0] <== e;
        isActive[e].in[1] <== numEdges;
        active[e] <== isActive[e].out;

        // An active edge must name nodes in [0, N); padding decodes to all zeros.
        srcOneHot[e] = GatedOneHot(N);
        srcOneHot[e].index <== src[e];
        srcOneHot[e].enabled <== active[e];

        dstOneHot[e] = GatedOneHot(N);
        dstOneHot[e].index <== dst[e];
        dstOneHot[e].enabled <== active[e];

        // Canonical padding.
        (1 - active[e]) * src[e] === 0;
        (1 - active[e]) * dst[e] === 0;

        for (var u = 0; u < N; u++) {
            srcSel[e][u] <== srcOneHot[e].out[u];
            dstSel[e][u] <== dstOneHot[e].out[u];
        }
    }

    component isDangling[N];
    for (var u = 0; u < N; u++) {
        var degree = 0;
        for (var e = 0; e < E; e++) {
            degree += srcSel[e][u];
        }
        outDegree[u] <== degree;

        isDangling[u] = IsZero();
        isDangling[u].in <== outDegree[u];
        divisor[u] <== outDegree[u] + isDangling[u].out;
    }
}

// Hiding commitment to a validated edge list:
//
//     PoseidonArray(salt, numEdges, leaf_0, ..., leaf_{E-1}),   leaf_e = src[e] * 2^16 + dst[e]
//
// Must be fed an edge list already checked by GraphDecoder, which guarantees
// src[e], dst[e] < N <= 2^16, so the leaf encoding is injective. The salt
// keeps small graphs from being recovered by brute force.
template GraphCommitment(N, E) {
    assert(N <= 65536);

    signal input src[E];
    signal input dst[E];
    signal input numEdges;
    signal input salt;
    signal output out;

    component hasher = PoseidonArray(E + 2);
    hasher.in[0] <== salt;
    hasher.in[1] <== numEdges;
    for (var e = 0; e < E; e++) {
        hasher.in[e + 2] <== src[e] * 65536 + dst[e];
    }
    out <== hasher.out;
}
