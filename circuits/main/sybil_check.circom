pragma circom 2.1.6;

include "../sybil.circom";

// Up to 16 accounts and 64 directed edges (32 undirected), 4 = log2(16)
// iterations, 6 decimal places, degree-normalized trust as in SybilRank.
// Keep in sync with src/params.js.
component main { public [teleport, damping, node, threshold] } = SybilCheck(16, 64, 4, 1000000, 1);
