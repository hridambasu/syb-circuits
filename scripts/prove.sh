#!/usr/bin/env bash
# Generates and verifies a Groth16 proof for one circuit.
#
#   scripts/prove.sh <pagerank|sybil_check> <input.json>
#
# Run scripts/setup.sh <name> first. Writes build/<name>/proof.json and
# build/<name>/public.json.
set -euo pipefail
cd "$(dirname "$0")/.."

name="${1:?usage: scripts/prove.sh <pagerank|sybil_check> <input.json>}"
input="${2:?usage: scripts/prove.sh <pagerank|sybil_check> <input.json>}"
snarkjs="node_modules/.bin/snarkjs"
out="build/${name}"

[ -f "${out}/${name}.zkey" ] || { echo "error: run scripts/setup.sh ${name} first" >&2; exit 1; }

"$snarkjs" wtns calculate "${out}/${name}_js/${name}.wasm" "$input" "${out}/witness.wtns"
"$snarkjs" groth16 prove "${out}/${name}.zkey" "${out}/witness.wtns" "${out}/proof.json" "${out}/public.json"
"$snarkjs" groth16 verify "${out}/verification_key.json" "${out}/public.json" "${out}/proof.json"
