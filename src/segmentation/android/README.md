# Android local alignment

Each ARM64 or x86_64 APK includes the QRTT Rust C ABI and ONNX Runtime 1.23.2 in its Android native library
directory. Both have 16 KiB ELF load alignment. Selecting local alignment downloads the Hafs
reference data, Silero VAD and the Zipformer model into app-private storage. The next local job
verifies their SHA-256 digests and can operate offline. Other Android ABIs use cloud alignment.
Cancellation stops downloads and discards results immediately. The native ABI completes an
inference already in progress before another local inference can start.

The Rust port by hussein12347 derives from AbdAllah Muhammed’s QuranReciteToText. Its distribution
terms and dependency notices accompany the APK under `assets/notices`. The two model files retain
their upstream terms. [Rust port](https://github.com/hussein12347/qrtt-rust/tree/4bd4ac3376b21d75f2c62ab97b0fabd731f5faf8)
and [original engine](https://github.com/Iam-Muslim/QuranReciteToText).

## Rebuild the Android library

This build uses Rust 1.97.1, the committed Cargo lockfile and Android NDK 27.2.12479018 with API
28. In PowerShell, set `ANDROID_NDK_ROOT` to the NDK and run the following in a fresh checkout
of the Rust port. The example builds ARM64. For x86_64, replace each `aarch64` and `AARCH64`
target component with `x86_64` and `X86_64` respectively. The sole source adjustment excludes
the desktop HTTP server module, whose dependencies are absent from this revision's Android library.

```powershell
git checkout --detach 4bd4ac3376b21d75f2c62ab97b0fabd731f5faf8
rustup toolchain install 1.97.1 --target aarch64-linux-android
$source = Get-Content -Raw -Encoding utf8 -LiteralPath src/lib.rs
$server = '#[cfg(not(target_arch = "wasm32"))]' + [char]10 + 'pub mod serve;'
$android = '#[cfg(not(any(target_arch = "wasm32", target_os = "android")))]' + [char]10 + 'pub mod serve;'
$source = $source.Replace("`r`n", "`n").Replace($server, $android)
[IO.File]::WriteAllText((Resolve-Path src/lib.rs), $source)
$llvm = "$env:ANDROID_NDK_ROOT/toolchains/llvm/prebuilt/windows-x86_64/bin"
$env:PATH = "$llvm;$env:PATH"
$env:CC_aarch64_linux_android = "$llvm/aarch64-linux-android28-clang.cmd"
$env:CXX_aarch64_linux_android = "$llvm/aarch64-linux-android28-clang++.cmd"
$env:AR_aarch64_linux_android = "$llvm/llvm-ar.exe"
$env:CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER = $env:CC_aarch64_linux_android
cargo +1.97.1 fetch --locked --target aarch64-linux-android
$registry = (Resolve-Path "$env:USERPROFILE/.cargo/registry/src").Path
$env:CARGO_ENCODED_RUSTFLAGS = @("-C","link-arg=-Wl,-z,max-page-size=16384","-C","strip=symbols",
    "--remap-path-prefix=$registry=/cargo/registry/src","--remap-path-prefix=$(rustc +1.97.1 --print sysroot)=/rust-toolchain",
    "--remap-path-prefix=$((Get-Location).Path)=/qrtt") -join [char]31
cargo +1.97.1 build --release --locked --lib --target aarch64-linux-android
$library = "target/aarch64-linux-android/release/libqrtt_vad.so"
& "$llvm/llvm-readelf.exe" -lW $library | Select-String LOAD
Get-FileHash -Algorithm SHA256 $library
```

After verifying every LOAD alignment is `0x4000`, replace `libqrtt_vad.so` here for ARM64 or
`x86_64/libqrtt_vad.so` for x86_64 and update the corresponding SHA-256 in `AndroidRuntime.cmake`.
That file also pins the Maven Central ONNX Runtime archive and
its notices. `AndroidModels.cpp` records the sources and hashes used by the on-device installer.
