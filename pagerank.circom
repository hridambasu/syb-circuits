pragma circom 2.1.4;

// PageRank Iteration Circuit
template PageRank(N, MAX_EDGES, PRECISION) {
    // Inputs
    signal input edgeStart[MAX_EDGES];    // Start nodes of edges
    signal input edgeEnd[MAX_EDGES];      // End nodes of edges
    signal input edgeWeight[MAX_EDGES];   // Weights for each edge
    signal input numEdges;                // Actual number of edges
    signal input prevRank[N];             // Previous rank vector
    signal input dampingFactor;           // Damping factor

    // Outputs
    signal output newRank[N];             // Updated rank vector

    // Internal signals
    signal intermediateRank[N];
    signal rankSum;

    // Temporary signals
    signal contrib[MAX_EDGES];  // Precompute contributions for each edge
    signal dampenedRank[N];
    signal baseRank[N];

    // Initialize intermediateRank to zero
    for (var i = 0; i < N; i++) {
        intermediateRank[i] <== 0;
    }

    // Precompute the contributions for each edge
    for (var i = 0; i < MAX_EDGES; i++) {
        contrib[i] <== 0; // Initialize contributions to 0
    }

    // Now compute contributions for each edge using the edge data
    for (var i = 0; i < numEdges; i++) {
        contrib[i] <== edgeWeight[i] * prevRank[edgeStart[i]] / PRECISION;
    }

    // Sparse Matrix Multiplication (Using precomputed contributions)
    for (var i = 0; i < MAX_EDGES; i++) {
        if (i < numEdges) {
            intermediateRank[edgeEnd[i]] <== intermediateRank[edgeEnd[i]] + contrib[i];
        }
    }

    // Compute rankSum for normalization
    rankSum <== 0;
    for (var i = 0; i < N; i++) {
        rankSum <== rankSum + intermediateRank[i];
    }

    // Compute new ranks with damping
    for (var i = 0; i < N; i++) {
        dampenedRank[i] <== (dampingFactor * intermediateRank[i]) / PRECISION;
        baseRank[i] <== ((PRECISION - dampingFactor) * (PRECISION / N)) / PRECISION;
        newRank[i] <== dampenedRank[i] + baseRank[i];
    }
}

// Main template
template Main {
    // Instantiate the PageRank circuit with specific constants
    component pr = PageRank(4, 6, 1000000); // Replace 4, 6, and 1000000 with your parameters

    // Inputs
    signal input edgeStart[6];
    signal input edgeEnd[6];
    signal input edgeWeight[6];
    signal input numEdges;
    signal input prevRank[4];
    signal input dampingFactor;

    // Outputs
    signal output newRank[4];

    // Connect inputs and outputs
    for (var i = 0; i < 6; i++) {
        pr.edgeStart[i] <== edgeStart[i];
        pr.edgeEnd[i] <== edgeEnd[i];
        pr.edgeWeight[i] <== edgeWeight[i];
    }
    pr.numEdges <== numEdges;
    for (var i = 0; i < 4; i++) {
        pr.prevRank[i] <== prevRank[i];
    }
    pr.dampingFactor <== dampingFactor;

    for (var i = 0; i < 4; i++) {
        newRank[i] <== pr.newRank[i];
    }
}

component main = Main();
