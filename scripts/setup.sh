#!/usr/bin/env bash
# Groth16 trusted setup for one circuit: proving key, verification key and a
# Solidity verifier in build/<name>/.
#
#   scripts/setup.sh <pagerank|sybil_check>
#
# Phase 1 uses a Powers of Tau file with 2^PTAU_POWER >= the circuit's
# constraints (2^16 covers both circuits). Choose it with PTAU:
#   PTAU unset       download the Hermez ceremony file powersOfTau28_hez_final_16.ptau
#   PTAU=/path.ptau  use an existing file
#   PTAU=local       generate a single-contributor file locally (insecure, for development)
#
# The phase 2 contribution made here is a single random one, so the keys are
# fine for testing but a production deployment needs its own phase 2 ceremony.
set -euo pipefail
cd "$(dirname "$0")/.."

name="${1:?usage: scripts/setup.sh <pagerank|sybil_check>}"
power="${PTAU_POWER:-16}"
snarkjs="node_modules/.bin/snarkjs"
out="build/${name}"
mkdir -p build/ptau

case "${PTAU:-}" in
  "")
    ptau="build/ptau/powersOfTau28_hez_final_${power}.ptau"
    if [ ! -f "$ptau" ]; then
      echo "==> downloading Hermez powers of tau (2^${power})"
      curl -fL --retry 3 -o "${ptau}.part" "https://circom.info/powersOfTau28_hez_final_${power}.ptau"
      mv "${ptau}.part" "$ptau"
    fi
    ;;
  local)
    ptau="build/ptau/local_${power}.ptau"
    if [ ! -f "$ptau" ]; then
      echo "==> generating a local, single-contributor powers of tau (2^${power}); this takes a while"
      "$snarkjs" powersoftau new bn128 "$power" "build/ptau/local_${power}_0.ptau"
      "$snarkjs" powersoftau contribute "build/ptau/local_${power}_0.ptau" "build/ptau/local_${power}_1.ptau" \
        --name="local development" -e="$(head -c 64 /dev/urandom | od -An -tx1 | tr -d ' \n')"
      "$snarkjs" powersoftau prepare phase2 "build/ptau/local_${power}_1.ptau" "$ptau"
      rm -f "build/ptau/local_${power}_0.ptau" "build/ptau/local_${power}_1.ptau"
    fi
    ;;
  *)
    ptau="$PTAU"
    [ -f "$ptau" ] || { echo "error: PTAU file $ptau not found" >&2; exit 1; }
    ;;
esac

[ -f "${out}/${name}.r1cs" ] || bash scripts/compile.sh "$name"

echo "==> groth16 setup for ${name}"
"$snarkjs" groth16 setup "${out}/${name}.r1cs" "$ptau" "${out}/${name}_0000.zkey"
"$snarkjs" zkey contribute "${out}/${name}_0000.zkey" "${out}/${name}.zkey" \
  --name="syb-circuits setup" -e="$(head -c 64 /dev/urandom | od -An -tx1 | tr -d ' \n')" > /dev/null
rm -f "${out}/${name}_0000.zkey"
"$snarkjs" zkey verify "${out}/${name}.r1cs" "$ptau" "${out}/${name}.zkey"

"$snarkjs" zkey export verificationkey "${out}/${name}.zkey" "${out}/verification_key.json"
"$snarkjs" zkey export solidityverifier "${out}/${name}.zkey" "${out}/Verifier.sol"
echo "==> wrote ${out}/${name}.zkey, ${out}/verification_key.json and ${out}/Verifier.sol"
