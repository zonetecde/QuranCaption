$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

$build = Join-Path $PSScriptRoot 'build'
$classes = Join-Path $build 'classes'
$dex = Join-Path $build 'dex'
$assets = Join-Path $build 'assets'
$fixture = Join-Path $PSScriptRoot '../assets'
$tools = Join-Path $env:ANDROID_HOME 'build-tools/36.0.0'
$android = Join-Path $env:ANDROID_HOME 'platforms/android-36/android.jar'
$jdk = Join-Path $env:JAVA_HOME 'bin'

New-Item -ItemType Directory -Force $build, $classes, $dex, $assets | Out-Null
$names = @('base.mp4', 'overlay.mp4', 'recitation.wav', 'ambience.wav')
$names += 0..5 | ForEach-Object { "sub$_.png" }
foreach ($name in $names) {
    Copy-Item -LiteralPath (Join-Path $fixture $name) -Destination $assets
}

$unsigned = Join-Path $build 'unsigned.apk'
$aligned = Join-Path $build 'aligned.apk'
$signed = Join-Path $build 'quran-caption-v4-export-benchmark.apk'
$keystore = Join-Path $build 'benchmark-test.p12'
$sourceFiles = Get-ChildItem (Join-Path $PSScriptRoot 'src') -Recurse -Filter '*.java'
& (Join-Path $jdk 'javac.exe') --release 8 -encoding UTF-8 -classpath $android -d $classes $sourceFiles.FullName
$classFiles = Get-ChildItem $classes -Recurse -Filter '*.class'
& (Join-Path $tools 'd8.bat') --release --min-api 29 --lib $android --output $dex $classFiles.FullName

& (Join-Path $tools 'aapt2.exe') link -o $unsigned -I $android -A $assets `
    --manifest (Join-Path $PSScriptRoot 'AndroidManifest.xml') --min-sdk-version 29 `
    --target-sdk-version 34 --version-code 1 --version-name 0.1
Push-Location $dex
try {
    & (Join-Path $tools 'aapt.exe') add $unsigned classes.dex
} finally {
    Pop-Location
}

if (-not (Test-Path -LiteralPath $keystore)) {
    & (Join-Path $jdk 'keytool.exe') -genkeypair -storetype PKCS12 -keystore $keystore `
        -storepass android -keypass android -alias qcexporttest -dname 'CN=Quran Caption Export Test' `
        -keyalg RSA -keysize 2048 -validity 3650 -noprompt
}
& (Join-Path $tools 'zipalign.exe') -f 4 $unsigned $aligned
& (Join-Path $tools 'apksigner.bat') sign --ks $keystore --ks-pass pass:android --out $signed $aligned
& (Join-Path $tools 'zipalign.exe') -c 4 $signed
& (Join-Path $tools 'apksigner.bat') verify --verbose --print-certs $signed
& (Join-Path $tools 'aapt.exe') dump badging $signed
Get-Item -LiteralPath $signed | Select-Object FullName, Length
Get-FileHash -LiteralPath $signed -Algorithm SHA256
