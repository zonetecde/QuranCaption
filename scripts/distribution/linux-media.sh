#!/usr/bin/env bash
set -euo pipefail
mkdir -p src-tauri/binaries "$RUNNER_TEMP/ffmpeg"
curl -fsSL --retry 3 -o src-tauri/binaries/yt-dlp https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp
curl -fsSL --retry 3 -o "$RUNNER_TEMP/ffmpeg.tar.xz" \
  https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz
tar -xJf "$RUNNER_TEMP/ffmpeg.tar.xz" --strip-components=1 -C "$RUNNER_TEMP/ffmpeg"
cp "$RUNNER_TEMP/ffmpeg/bin/"{ffmpeg,ffprobe} src-tauri/binaries/
chmod +x src-tauri/binaries/{yt-dlp,ffmpeg,ffprobe}
src-tauri/binaries/ffprobe -version
src-tauri/binaries/ffmpeg -hide_banner -filters > "$RUNNER_TEMP/ffmpeg-filters"
grep -w afftdn "$RUNNER_TEMP/ffmpeg-filters"
