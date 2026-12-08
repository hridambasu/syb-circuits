#!/usr/bin/env bash
# Compiles circuits in circuits/main into build/<name>/ (R1CS, WASM witness
# generator and symbols) and prints their size.
#
#   scripts/compile.sh                 # every circuit
#   scripts/compile.sh sybil_check     # just one
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v circom >/dev/null; then
  echo "error: circom not found. Install circom 2.1.6 or later:" >&2
  echo "       https://docs.circom.io/getting-started/installation/" >&2
  exit 1
fi

circuits=("$@")
if [ ${#circuits[@]} -eq 0 ]; then
  circuits=(pagerank sybil_check)
fi

mkdir -p build
# circom emits CommonJS helpers; keep them out of this package's ESM scope.
printf '{ "type": "commonjs" }\n' > build/package.json

for name in "${circuits[@]}"; do
  src="circuits/main/${name}.circom"
  [ -f "$src" ] || { echo "error: no circuit $src" >&2; exit 1; }
  mkdir -p "build/${name}"
  echo "==> compiling ${name}"
  circom "$src" --r1cs --wasm --sym --O2 -l node_modules -o "build/${name}" | grep -E "constraints|wires|inputs|outputs" || true
done
