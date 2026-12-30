#!/bin/sh
# Zig 0.14.1, run from the project root.
set -eu
"${ZIG:-zig}" cc -target wasm32-freestanding -nostdlib -Wl,--no-entry \
  -Wl,--export-dynamic -Wl,--export=__heap_base -Wl,--strip-all -msimd128 \
  -O3 -ffast-math -mbulk-memory tools/browser-stems/kernels.c -o src/stems/cpu.wasm
