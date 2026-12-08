pragma circom 2.1.6;

include "../pagerank.circom";

// Up to 16 nodes and 64 directed edges, 10 iterations, 6 decimal places.
// Keep in sync with src/params.js.
component main { public [teleport, damping] } = PageRankProof(16, 64, 10, 1000000);
