#!/bin/sh
# Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
# rustup target add wasm32-unknown-unknown
set -eu
cd "$(dirname "$0")"
"${RUSTC:-rustc}" --edition=2021 --crate-type=cdylib --target=wasm32-unknown-unknown \
  -C opt-level=s -C lto -C panic=abort -C strip=symbols \
  -C link-arg=-z -C link-arg=stack-size=16384 -C link-arg=--export=__heap_base \
  visibility.rs -o ../../web/constellation/visibility.wasm
chmod 644 ../../web/constellation/visibility.wasm
