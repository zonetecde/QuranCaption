#!/usr/bin/env bash
# Smoke-test the same on-device ABI as Aligner.kt, without a Play account.
set -euo pipefail
sdk="$ANDROID_HOME/cmdline-tools/latest/bin"
image="system-images;android-35;google_apis_ps16k;x86_64"
export ANDROID_AVD_HOME="$HOME/.android/avd"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
mkdir -p "$ANDROID_AVD_HOME"
"$sdk/sdkmanager" --install emulator platform-tools "$image"
adb start-server
echo no | "$sdk/avdmanager" create avd --force --name qrtt --package "$image"
"$ANDROID_HOME/emulator/emulator" -list-avds | grep qrtt
"$ANDROID_HOME/emulator/emulator" -avd qrtt -no-window -no-audio -no-snapshot -gpu swiftshader_indirect >emulator.log 2>&1 &
trap 'tail -20 emulator.log; adb emu kill || true' EXIT
bin="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin"
mkdir engine
node scripts/qrtt/test.mjs --data-only
aar=com/microsoft/onnxruntime/onnxruntime-android/1.23.2/onnxruntime-android-1.23.2.aar
curl -fsSL --retry 2 "https://repo.maven.apache.org/maven2/$aar" -o ort.aar ||
  curl -fsSL --retry 2 "https://maven-central.storage-download.googleapis.com/maven2/$aar" -o ort.aar
echo "82048d1f462218adae4ba76477089ab0ba76093d84f733540066db1a8ba6b827  ort.aar" | sha256sum -c -
unzip -j ort.aar jni/x86_64/libonnxruntime.so -d engine
cp jni/x86_64/libqrtt_letters.so jni/x86_64/libqrtt_vad.so "$bin/../sysroot/usr/lib/x86_64-linux-android/libc++_shared.so" engine/
"$bin/x86_64-linux-android24-clang" scripts/qrtt/probe.c -Lengine -lqrtt_vad -Wl,-z,max-page-size=16384 -o engine/probe
"$bin/x86_64-linux-android24-clang" -DLETTERS scripts/qrtt/probe.c -Lengine -lqrtt_letters -Wl,-z,max-page-size=16384 -o engine/letters
curl -fsSL --retry 3 https://server8.mp3quran.net/afs/001.mp3 -o engine/f.mp3
ffmpeg -v error -ss 12.35 -i engine/f.mp3 -t 5.32 -ac 1 -ar 16000 engine/excerpt.wav
timeout 240 adb wait-for-device
timeout 180 adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
adb shell getconf PAGE_SIZE | grep 16384
adb push engine /data/local/tmp/
adb shell 'cd /data/local/tmp/engine && chmod +x probe && LD_LIBRARY_PATH=$PWD ORT_DYLIB_PATH=$PWD/libonnxruntime.so ./probe f.mp3 > output.json'
adb shell 'cd /data/local/tmp/engine && chmod +x letters && LD_LIBRARY_PATH=$PWD ORT_DYLIB_PATH=$PWD/libonnxruntime.so ./letters f.mp3 > letters.json'
adb pull /data/local/tmp/engine/letters.json
node -e 'const s = require("./letters.json").artifacts["qurancaption_segments.json"].segments; require("node:assert")(s.at(-1).words.at(-1).letters.length && s.at(-1).ref_to === "1:7:9")'
adb pull /data/local/tmp/engine/output.json
node -e 'const s = require("./output.json").artifacts["qurancaption_segments.json"].segments; require("node:assert")(s.at(-1).ref_to === "1:7:9"); console.log(s.length, "segments")'

adb shell "cd /data/local/tmp/engine && LD_LIBRARY_PATH=\$PWD ORT_DYLIB_PATH=\$PWD/libonnxruntime.so ./probe excerpt.wav '[\"1:2:1\",\"1:2:2\",\"1:2:3\",\"1:2:4\"]' > words.jsonl"
adb pull /data/local/tmp/engine/words.jsonl
node -e 'const lines = require("node:fs").readFileSync("words.jsonl", "utf8").trim().split("\n").map(line => JSON.parse(line)); const assert = require("node:assert/strict"); assert.equal(lines.length, 2); assert.deepEqual(lines[0], lines[1]); assert.equal(lines[0].words.map(word => word.location).join(), "1:2:1,1:2:2,1:2:3,1:2:4")'
