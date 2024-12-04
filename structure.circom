template PageRankIteration(N) {
    signal input transitionMatrix[N][N]; // Transition matrix
    signal input prevRank[N];           // Previous rank vector
    signal input dampingFactor;         // Damping factor
    signal output newRank[N];           // Updated rank vector

    signal intermediateRank[N];
    signal rankSum;

    // Matrix multiplication: M * R
    for (var i = 0; i < N; i++) {
        intermediateRank[i] <== 0;
        for (var j = 0; j < N; j++) {
            intermediateRank[i] += transitionMatrix[i][j] * prevRank[j];
        }
    }

    // Compute normalization sum
    rankSum <== 0;
    for (var i = 0; i < N; i++) {
        rankSum += intermediateRank[i];
    }

    // Compute new ranks with damping factor
    for (var i = 0; i < N; i++) {
        newRank[i] <== dampingFactor * intermediateRank[i] +
                       (1 - dampingFactor) * (1 / N);
    }
}
