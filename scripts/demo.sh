#!/usr/bin/env bash
# Compiles sybil_check, runs its trusted setup if needed, then proves and
# verifies the classification of a few accounts of examples/social-graph.json.
# Accepts the same PTAU / PTAU_POWER settings as scripts/setup.sh.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f build/sybil_check/sybil_check.r1cs ] || bash scripts/compile.sh sybil_check
[ -f build/sybil_check/sybil_check.zkey ] || bash scripts/setup.sh sybil_check
node scripts/demo.js
