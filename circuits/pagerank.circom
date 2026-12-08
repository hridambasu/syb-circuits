pragma circom 2.1.6;

include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/multiplexer.circom";
include "./lib/arithmetic.circom";
include "./graph.circom";

// Bit width of every fixed-point quotient (ranks, shares, teleported mass).
// Total rank never grows past SCALE, so 32 bits is enough for any SCALE below
// 2^32 (the circuits here use SCALE = 10^6).
function rankBits() {
    return 32;
}

// One power-iteration step of personalized PageRank in fixed point, where the
// integer SCALE represents 1.0:
//
//     pushed[u] = floor(damping * rank[u] / SCALE)          mass u sends along its edges
//     share[u]  = floor(pushed[u] / max(outDegree[u], 1))  mass per outgoing edge
//     flow[v]   = sum of share[src[e]] over active edges e with dst[e] == v
//     pool      = sum(rank) - sum(share[u] * outDegree[u])  mass not sent along an edge
//     next[v]   = flow[v] + floor(pool * teleport[v] / SCALE)
//
// The pool collects the (1 - damping) restart mass, the rank held by dangling
// nodes and the rounding dust of the two divisions, and hands it back
// through the teleport vector. Total mass is therefore conserved up to at
// most N units of rounding per step.
//
// srcSel, dstSel, outDegree and divisor come from GraphDecoder.
template PageRankStep(N, E, SCALE) {
    var RANK_BITS = rankBits();
    var D_BITS = bitLength(E + 1);

    signal input rank[N];
    signal input teleport[N];
    signal input damping;
    signal input srcSel[E][N];
    signal input dstSel[E][N];
    signal input outDegree[N];
    signal input divisor[N];

    signal output next[N];

    // Per node: what it pushes, and how much goes down each outgoing edge.
    component pushed[N];
    component share[N];
    signal sent[N];
    var totalRank = 0;
    var totalSent = 0;
    for (var u = 0; u < N; u++) {
        pushed[u] = MulDivConst(SCALE, RANK_BITS);
        pushed[u].a <== damping;
        pushed[u].b <== rank[u];

        share[u] = DivRemVar(RANK_BITS, D_BITS);
        share[u].in <== pushed[u].out;
        share[u].d <== divisor[u];

        sent[u] <== share[u].q * outDegree[u];
        totalRank += rank[u];
        totalSent += sent[u];
    }
    signal pool <== totalRank - totalSent;

    // Gather: the share carried by each edge (0 for padding).
    component carried[E];
    for (var e = 0; e < E; e++) {
        carried[e] = EscalarProduct(N);
        for (var u = 0; u < N; u++) {
            carried[e].in1[u] <== srcSel[e][u];
            carried[e].in2[u] <== share[u].q;
        }
    }

    // Scatter: add each edge's share to its destination.
    signal arriving[E][N];
    var flow[N];
    for (var v = 0; v < N; v++) {
        flow[v] = 0;
    }
    for (var e = 0; e < E; e++) {
        for (var v = 0; v < N; v++) {
            arriving[e][v] <== dstSel[e][v] * carried[e].out;
            flow[v] += arriving[e][v];
        }
    }

    // Redistribute the pool through the teleport vector.
    component teleported[N];
    for (var v = 0; v < N; v++) {
        teleported[v] = MulDivConst(SCALE, RANK_BITS);
        teleported[v].a <== pool;
        teleported[v].b <== teleport[v];
        next[v] <== flow[v] + teleported[v].out;
    }
}

// K iterations of personalized PageRank on a padded edge list, starting from
// rank_0 = teleport.
//
// Validates every input it is given:
//   - the edge list (see GraphDecoder)
//   - teleport is a distribution: each entry < 2^40 and sum(teleport) == SCALE
//   - 0 <= damping <= SCALE
//
// Ordinary PageRank uses a uniform teleport vector. Seeding the teleport
// vector with trusted accounts gives trust propagation for Sybil defence; with
// damping = SCALE this is SybilRank's early-terminated power iteration.
template PersonalizedPageRank(N, E, K, SCALE) {
    assert(K > 0);
    assert(SCALE > 0);
    var RANK_BITS = rankBits();
    var S_BITS = bitLength(SCALE + 1);

    signal input src[E];
    signal input dst[E];
    signal input numEdges;
    signal input teleport[N];
    signal input damping;

    signal output rank[N];
    signal output outDegree[N];
    signal output divisor[N];

    component graph = GraphDecoder(N, E);
    graph.src <== src;
    graph.dst <== dst;
    graph.numEdges <== numEdges;

    // teleport is a probability distribution in fixed point. With every entry
    // below 2^40 the sum cannot wrap around the field, so each entry <= SCALE.
    component teleportRange[N];
    var teleportSum = 0;
    for (var v = 0; v < N; v++) {
        teleportRange[v] = RangeCheck(RANK_BITS);
        teleportRange[v].in <== teleport[v];
        teleportSum += teleport[v];
    }
    teleportSum === SCALE;

    // 0 <= damping <= SCALE
    component dampingRange = RangeCheck(S_BITS);
    dampingRange.in <== damping;
    component dampingBound = LessEqThan(S_BITS);
    dampingBound.in[0] <== damping;
    dampingBound.in[1] <== SCALE;
    dampingBound.out === 1;

    component steps[K];
    for (var k = 0; k < K; k++) {
        steps[k] = PageRankStep(N, E, SCALE);
        for (var v = 0; v < N; v++) {
            if (k == 0) {
                steps[k].rank[v] <== teleport[v];
            } else {
                steps[k].rank[v] <== steps[k - 1].next[v];
            }
        }
        steps[k].teleport <== teleport;
        steps[k].damping <== damping;
        steps[k].srcSel <== graph.srcSel;
        steps[k].dstSel <== graph.dstSel;
        steps[k].outDegree <== graph.outDegree;
        steps[k].divisor <== graph.divisor;
    }

    rank <== steps[K - 1].next;
    outDegree <== graph.outDegree;
    divisor <== graph.divisor;
}

// Proves that `rank` is the result of K iterations of personalized PageRank
// over the private graph committed to in `graphCommitment`.
//
// Public:  teleport, damping (inputs); graphCommitment, rank (outputs)
// Private: src, dst, numEdges, salt
template PageRankProof(N, E, K, SCALE) {
    signal input src[E];
    signal input dst[E];
    signal input numEdges;
    signal input salt;
    signal input teleport[N];
    signal input damping;

    signal output graphCommitment;
    signal output rank[N];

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
    rank <== ppr.rank;
}
