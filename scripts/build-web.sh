#!/usr/bin/env bash
# Builds the game rules to WebAssembly and puts them next to the page.
set -euo pipefail
cd "$(dirname "$0")/.."
rustup target add wasm32-unknown-unknown >/dev/null 2>&1 || true
cargo build --release --target wasm32-unknown-unknown -p snowball-wasm
cp target/wasm32-unknown-unknown/release/snowball_wasm.wasm web/snowball.wasm
ls -lh web/snowball.wasm
