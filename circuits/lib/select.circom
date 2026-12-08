pragma circom 2.1.6;

// Constrains `out` to be the one-hot encoding of `index`, gated by the
// boolean `enabled`:
//     enabled = 1:  out[i] = (i == index), and index must lie in [0, N)
//     enabled = 0:  out[i] = 0 for every i
// out[i] can only be non-zero at i == index, and the entries must sum to
// `enabled`, which pins out[index] to `enabled`.
template GatedOneHotConstraints(N) {
    signal input index;
    signal input enabled;
    signal input out[N];

    var total = 0;
    for (var i = 0; i < N; i++) {
        out[i] * (index - i) === 0;
        total += out[i];
    }
    total === enabled;
}

// Gated one-hot encoding of `index` (see GatedOneHotConstraints).
// `enabled` must be boolean; the caller is responsible for that.
template GatedOneHot(N) {
    signal input index;
    signal input enabled;
    signal output out[N];

    for (var i = 0; i < N; i++) {
        out[i] <-- (enabled == 1 && index == i) ? 1 : 0;
    }

    component check = GatedOneHotConstraints(N);
    check.index <== index;
    check.enabled <== enabled;
    check.out <== out;
}
