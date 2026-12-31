#!/usr/bin/env bash
set -euo pipefail

# Rust panic messages include the input filename. Keep local paths out of
# both browser assets, including when invoked from outside the repository.
cd "$(dirname "$0")/.."
OUT_DIR="public/wasm"
mkdir -p "$OUT_DIR"

flags=(
  wasm-physics/src/lib.rs
  --edition 2021
  --target wasm32-unknown-unknown
  --crate-type cdylib
  --remap-path-prefix "$PWD=."
  -C opt-level=3
  -C lto=fat
  -C panic=abort
  -C strip=debuginfo
)

# Build SIMD128 target (Baseline Widely Available since 2023-03)
rustc "${flags[@]}" \
  -C target-feature=+simd128 \
  -o "$OUT_DIR/cloth_xpbd_simd.wasm"

# Build scalar fallback target (for non-SIMD environments)
rustc "${flags[@]}" \
  -o "$OUT_DIR/cloth_xpbd_scalar.wasm"

ls -lh "$OUT_DIR"/cloth_xpbd_*.wasm
