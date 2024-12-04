pragma circom 2.1.4;

// PageRank Iteration Circuit
// Optimized with fixed-point arithmetic, sparse matrix representation, and normalization.

template PageRank(N, MAX_EDGES, PRECISION) {
    // Parameters:
    // N: Number of nodes
    // MAX_EDGES: Maximum number of edges (sparse graph optimization)
    // PRECISION: Fixed-point precision (e.g., 10^6)

    // Inputs
    signal input edgeStart[MAX_EDGES]; // Start nodes of edges
    signal input edgeEnd[MAX_EDGES];   // End nodes of edges
    signal input edgeWeight[MAX_EDGES]; // Weights for each edge (row-normalized)
    signal input numEdges;              // Actual number of edges
    signal input prevRank[N];           // Previous rank vector (scaled by PRECISION)
    signal input dampingFactor;         // Damping factor (scaled by PRECISION)

    // Outputs
    signal output newRank[N];           // Updated rank vector (scaled by PRECISION)

    // Internal signals
    signal intermediateRank[N];
    signal rankSum;                     // Sum of all ranks for normalization

    // Initialize intermediateRank to zero
    for (var i = 0; i < N; i++) {
        intermediateRank[i] <== 0;
    }

    // Sparse Matrix Multiplication: Calculate intermediateRank
    for (var i = 0; i < MAX_EDGES; i++) {
        if (i < numEdges) {
            signal contrib;
            contrib <== edgeWeight[i] * prevRank[edgeStart[i]] / PRECISION;
            intermediateRank[edgeEnd[i]] += contrib;
        }
    }

    // Compute rankSum for normalization
    rankSum <== 0;
    for (var i = 0; i < N; i++) {
        rankSum += intermediateRank[i];
    }

    // Compute new ranks with damping factor and normalization
    for (var i = 0; i < N; i++) {
        // Dampened rank calculation:
        // newRank[i] = alpha * intermediateRank[i] + (1 - alpha) * (1 / N)
        signal dampenedRank;
        dampenedRank <== (dampingFactor * intermediateRank[i]) / PRECISION;

        signal baseRank;
        baseRank <== ((PRECISION - dampingFactor) * (PRECISION / N)) / PRECISION;

        newRank[i] <== dampenedRank + baseRank;
    }
}

// Main template to test the PageRank circuit
template Main {
    // Parameters
    const N = 4;               // Number of nodes
    const MAX_EDGES = 6;       // Maximum number of edges
    const PRECISION = 1000000; // Fixed-point precision (10^6)

    // Inputs
    signal input edgeStart[MAX_EDGES];
    signal input edgeEnd[MAX_EDGES];
    signal input edgeWeight[MAX_EDGES];
    signal input numEdges;
    signal input prevRank[N];
    signal input dampingFactor;

    // Outputs
    signal output newRank[N];

    // Instantiate the PageRank circuit
    component pr = PageRank(N, MAX_EDGES, PRECISION);
    for (var i = 0; i < MAX_EDGES; i++) {
        pr.edgeStart[i] <== edgeStart[i];
        pr.edgeEnd[i] <== edgeEnd[i];
        pr.edgeWeight[i] <== edgeWeight[i];
    }
    pr.numEdges <== numEdges;
    for (var i = 0; i < N; i++) {
        pr.prevRank[i] <== prevRank[i];
    }
    pr.dampingFactor <== dampingFactor;

    for (var i = 0; i < N; i++) {
        newRank[i] <== pr.newRank[i];
    }
}
