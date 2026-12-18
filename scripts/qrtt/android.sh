#!/usr/bin/env bash
# Run in the patched QRTT checkout with NDK r27 or newer.
set -euo pipefail
bin=$(echo "$ANDROID_NDK_HOME"/toolchains/llvm/prebuilt/*/bin)
for target in aarch64-linux-android x86_64-linux-android; do
  abi=x86_64
  if [[ $target == aarch64-* ]]; then abi=arm64-v8a; fi
  rustup target add "$target"
  export QRTT_CC="$bin/$target"'24-clang'
  export CXX="$QRTT_CC++" AR="$bin/llvm-ar"
  export RUSTFLAGS="-Clink-arg=-Wl,-z,max-page-size=16384 -Clinker=$QRTT_CC"
  cargo build --locked --release --lib --target "$target"
  mkdir -p "../jni/$abi"
  cp "target/$target/release/libqrtt_vad.so" "$bin/../sysroot/usr/lib/$target/libc++_shared.so" "../jni/$abi/"
  "$bin/llvm-strip" --strip-unneeded "../jni/$abi/libqrtt_vad.so"
  for so in ../jni/"$abi"/*.so; do
    "$bin/llvm-readelf" -lW "$so" | awk '/ LOAD / { n++; if ($NF != "0x4000" && $NF != "0x10000") exit 1 } END { if (!n) exit 1 }'
  done
done
