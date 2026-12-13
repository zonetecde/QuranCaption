#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  aarch64-apple-darwin)
    arch=arm64
    package=arm64
    sha=7d22a2893ccd761c3b4214165975e306d6c85c1de188f79f7e2723070c0006e4
    ;;
  x86_64-apple-darwin)
    arch=x86_64
    package=x64
    sha=e1938c2df4024c13eeef068f5561e7782ec4003b3f40b428065147e40b92e9a0
    ;;
  *) exit 1 ;;
esac
mkdir -p src-tauri/binaries
cd src-tauri/binaries
curl -fsSL --retry 3 -o "$RUNNER_TEMP/ffmpeg.zip" \
  https://github.com/Tyrrrz/FFmpegBin/releases/download/9.0.2/ffmpeg-osx-$package.zip
echo "$sha  $RUNNER_TEMP/ffmpeg.zip" | shasum -a 256 -c -
unzip -oq "$RUNNER_TEMP/ffmpeg.zip" ffmpeg ffprobe
curl -fsSL --retry 3 -o yt-dlp https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06/yt-dlp_macos
echo "4cc85940e10e5d7f8705d1461dba87fda6d9f703fc3ea3de978349c4492c1417  yt-dlp" | shasum -a 256 -c -
chmod +x ffmpeg ffprobe yt-dlp
for bin in ffmpeg ffprobe; do
  lipo "$bin" -verify_arch "$arch"
  otool -L "$bin"
  if otool -L "$bin" | grep -E '/(opt/homebrew|usr/local)/'; then exit 1; fi
  codesign --verify "$bin" || codesign --force --sign - --timestamp=none "$bin"
  ./"$bin" -version
done
./ffmpeg -hide_banner -filters > "$RUNNER_TEMP/filters"
grep -w afftdn "$RUNNER_TEMP/filters"
./ffmpeg -hide_banner -encoders | grep -E 'libx264|videotoolbox|aac'
