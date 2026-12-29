#!/usr/bin/env bash
# Mêmes sources, correctifs hors ligne et bibliothèque ONNX que le moteur de bureau.
set -euo pipefail
tmp=$(mktemp -d)
root=$PWD
out="$root/src-tauri/binaries/qrtt"
rev=4bd4ac3376b21d75f2c62ab97b0fabd731f5faf8
git init -q "$tmp/qrtt"
git -C "$tmp/qrtt" fetch -q --depth=1 https://github.com/hussein12347/qrtt-rust.git "$rev"
git -C "$tmp/qrtt" checkout -q FETCH_HEAD
git -C "$tmp/qrtt" apply --ignore-space-change "$root/scripts/qrtt/"{offline,word-alignment}.patch
cp scripts/qrtt/word_alignment.rs "$tmp/qrtt/src/"
cargo build --locked --manifest-path "$tmp/qrtt/Cargo.toml" --release --bin qrtt_vad
cd "$tmp"
curl -fsSL --retry 3 https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/1.23.2/microsoft.ml.onnxruntime.1.23.2.nupkg -o ort.zip
echo "25fe172f7fcdf34f2b5b02c8b997f6b88abc282956849d4af4335af23d0c4e4a  ort.zip" | sha256sum -c -
mkdir -p "$out"
unzip -oj ort.zip LICENSE ThirdPartyNotices.txt runtimes/linux-x64/native/libonnxruntime.so -d "$out"
install -m 755 qrtt/target/release/qrtt_vad "$out/"
cp qrtt/LICENSE "$out/QRTT-LICENSE"
ORT_DYLIB_PATH="$out/libonnxruntime.so" "$out/qrtt_vad" --word-alignment-version

# Les extraits ciblés continuent à utiliser qrtt_vad.
git init -q "$tmp/letters"
git -C "$tmp/letters" fetch -q --depth=1 https://github.com/hussein12347/qrtt-rust.git 6e1d2186f58a39ba60324d2027f706375e977ecb
git -C "$tmp/letters" checkout -q FETCH_HEAD
git -C "$tmp/letters" apply --ignore-space-change "$root/scripts/qrtt/letters.patch"
cargo build --locked --manifest-path "$tmp/letters/Cargo.toml" --release --bin qrtt_vad
install -m 755 "$tmp/letters/target/release/qrtt_vad" "$out/qrtt_letters"
