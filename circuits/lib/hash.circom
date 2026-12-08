pragma circom 2.1.6;

include "circomlib/circuits/poseidon.circom";

// Poseidon hash of a fixed-length array of any size.
//
// The array is absorbed 15 elements at a time, chaining the previous digest
// into the first slot of a 16-input Poseidon:
//
//     acc_0     = 0
//     acc_{i+1} = Poseidon(acc_i, in[15i], ..., in[15i + 14])   (missing slots = 0)
//     out       = acc_last
//
// The length is fixed by the circuit, so zero padding is unambiguous.
// src/commitment.js implements the same construction off-chain.
template PoseidonArray(n) {
    assert(n > 0);
    var RATE = 15;
    var CHUNKS = (n + RATE - 1) \ RATE;

    signal input in[n];
    signal output out;

    component h[CHUNKS];
    for (var c = 0; c < CHUNKS; c++) {
        h[c] = Poseidon(RATE + 1);
        if (c == 0) {
            h[c].inputs[0] <== 0;
        } else {
            h[c].inputs[0] <== h[c - 1].out;
        }
        for (var j = 0; j < RATE; j++) {
            var idx = c * RATE + j;
            if (idx < n) {
                h[c].inputs[j + 1] <== in[idx];
            } else {
                h[c].inputs[j + 1] <== 0;
            }
        }
    }

    out <== h[CHUNKS - 1].out;
}
