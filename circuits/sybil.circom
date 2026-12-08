pragma circom 2.1.6;

include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/multiplexer.circom";
include "./lib/arithmetic.circom";
include "./lib/select.circom";
include "./graph.circom";
include "./pagerank.circom";

// Classifies one account as trusted or not by SybilRank-style trust
// propagation over a private, committed social graph, without revealing the
// graph or any trust score.
//
// Trust is personalized PageRank seeded by `teleport` (typically uniform over
// a set of trusted seed accounts). With damping = SCALE and K close to
// log2(N) this is SybilRank's early-terminated power iteration: trust stays
// mostly inside the well-connected honest region, and little of it crosses
// the few attack edges into a Sybil region.
//
// With NORMALIZE_BY_DEGREE = 1 the score is trust divided by degree, as in
// SybilRank, so a node cannot look honest just by having many edges:
//
//     trusted = trust[node] >= threshold * max(outDegree[node], 1)   (NORMALIZE_BY_DEGREE = 1)
//     trusted = trust[node] >= threshold                             (NORMALIZE_BY_DEGREE = 0)
//
// threshold uses the same fixed-point scale as trust (SCALE == 1.0).
//
// Public:  teleport, damping, node, threshold (inputs); graphCommitment, trusted (outputs)
// Private: src, dst, numEdges, salt
template SybilCheck(N, E, K, SCALE, NORMALIZE_BY_DEGREE) {
    assert(NORMALIZE_BY_DEGREE == 0 || NORMALIZE_BY_DEGREE == 1);
    var RANK_BITS = rankBits();
    var CMP_BITS = RANK_BITS + bitLength(E + 1);

    signal input src[E];
    signal input dst[E];
    signal input numEdges;
    signal input salt;
    signal input teleport[N];
    signal input damping;
    signal input node;
    signal input threshold;

    signal output graphCommitment;
    signal output trusted;

    component ppr = PersonalizedPageRank(N, E, K, SCALE);
    ppr.src <== src;
    ppr.dst <== dst;
    ppr.numEdges <== numEdges;
    ppr.teleport <== teleport;
    ppr.damping <== damping;

    component commitment = GraphCommitment(N, E);
    commitment.src <== src;
    commitment.dst <== dst;
    commitment.numEdges <== numEdges;
    commitment.salt <== salt;
    graphCommitment <== commitment.out;

    // Select the queried node's trust and degree divisor.
    component selector = GatedOneHot(N);
    selector.index <== node;
    selector.enabled <== 1;

    component trust = EscalarProduct(N);
    component degree = EscalarProduct(N);
    for (var v = 0; v < N; v++) {
        trust.in1[v] <== selector.out[v];
        trust.in2[v] <== ppr.rank[v];
        degree.in1[v] <== selector.out[v];
        degree.in2[v] <== ppr.divisor[v];
    }

    // Both sides of the comparison must fit in CMP_BITS for it to be sound.
    component trustRange = RangeCheck(RANK_BITS);
    trustRange.in <== trust.out;
    component thresholdRange = RangeCheck(RANK_BITS);
    thresholdRange.in <== threshold;

    signal bar;
    if (NORMALIZE_BY_DEGREE == 1) {
        bar <== threshold * degree.out;
    } else {
        bar <== threshold;
    }

    component atLeast = GreaterEqThan(CMP_BITS);
    atLeast.in[0] <== trust.out;
    atLeast.in[1] <== bar;
    trusted <== atLeast.out;
}
