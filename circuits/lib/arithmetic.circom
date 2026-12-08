pragma circom 2.1.6;

include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/comparators.circom";

// Number of bits needed to write x in binary (0 for x = 0). Compile-time only.
function bitLength(x) {
    var n = 0;
    var v = x;
    while (v > 0) {
        n++;
        v = v \ 2;
    }
    return n;
}

// Asserts 0 <= in < 2^n.
template RangeCheck(n) {
    signal input in;
    component bits = Num2Bits(n);
    bits.in <== in;
}

// Constrains (q, r) to be the quotient and remainder of `in` divided by the
// constant D:
//     in = q * D + r,   0 <= r < D,   0 <= q < 2^Q_BITS
// Since q * D + r < 2^(Q_BITS + bitLength(D)) is far below the field order,
// at most one pair (q, r) satisfies these constraints.
template DivRemConstConstraints(D, Q_BITS) {
    assert(D > 0);
    var R_BITS = bitLength(D);
    assert(Q_BITS + R_BITS < 252);

    signal input in;
    signal input q;
    signal input r;

    in === q * D + r;

    component qRange = RangeCheck(Q_BITS);
    qRange.in <== q;

    component rRange = RangeCheck(R_BITS);
    rRange.in <== r;

    component rLtD = LessThan(R_BITS);
    rLtD.in[0] <== r;
    rLtD.in[1] <== D;
    rLtD.out === 1;
}

// Floor division by a compile-time constant D: q = in \ D, r = in % D.
template DivRemConst(D, Q_BITS) {
    signal input in;
    signal output q;
    signal output r;

    q <-- in \ D;
    r <-- in % D;

    component check = DivRemConstConstraints(D, Q_BITS);
    check.in <== in;
    check.q <== q;
    check.r <== r;
}

// Constrains (q, r) to be the quotient and remainder of `in` divided by the
// signal d:
//     in = q * d + r,   0 <= r < d,   0 <= q < 2^Q_BITS
// The caller must guarantee 0 < d < 2^D_BITS, for example because d is a sum
// of a bounded number of boolean signals.
template DivRemVarConstraints(Q_BITS, D_BITS) {
    assert(Q_BITS + D_BITS < 252);

    signal input in;
    signal input d;
    signal input q;
    signal input r;

    in === q * d + r;

    component qRange = RangeCheck(Q_BITS);
    qRange.in <== q;

    component rRange = RangeCheck(D_BITS);
    rRange.in <== r;

    component rLtD = LessThan(D_BITS);
    rLtD.in[0] <== r;
    rLtD.in[1] <== d;
    rLtD.out === 1;
}

// Floor division by a signal d (0 < d < 2^D_BITS): q = in \ d, r = in % d.
template DivRemVar(Q_BITS, D_BITS) {
    signal input in;
    signal input d;
    signal output q;
    signal output r;

    q <-- in \ d;
    r <-- in % d;

    component check = DivRemVarConstraints(Q_BITS, D_BITS);
    check.in <== in;
    check.d <== d;
    check.q <== q;
    check.r <== r;
}

// floor(a * b / D) for a compile-time constant D.
template MulDivConst(D, Q_BITS) {
    signal input a;
    signal input b;
    signal output out;

    signal product <== a * b;

    component div = DivRemConst(D, Q_BITS);
    div.in <== product;
    out <== div.q;
}
