# WARP x64 redistribuable, sans symboles de débogage ni modification du système.
$ErrorActionPreference = 'Stop'
$package = New-TemporaryFile
try {
    Invoke-WebRequest 'https://api.nuget.org/v3-flatcontainer/microsoft.direct3d.warp/1.0.23/microsoft.direct3d.warp.1.0.23.nupkg' -OutFile $package.FullName
    if ((Get-FileHash $package.FullName).Hash -ne '700769C2BEEEA43561F0A0E4337532FBD712BE37DB8A005AB72F17823F34F3F5') {
        throw 'Invalid Microsoft.Direct3D.WARP 1.0.23 archive'
    }
    $dir = New-Item -ItemType Directory -Force -Path "$PSScriptRoot/../../src-tauri/resources/warp"
    tar -xf $package.FullName -C $dir.FullName --strip-components 4 build/native/bin/x64/d3d10warp.dll
    if ($LASTEXITCODE) { throw 'Failed to extract WARP' }
    tar -xf $package.FullName -C $dir.FullName LICENSE.TXT
    if ($LASTEXITCODE) { throw 'Failed to extract WARP license' }
} finally {
    Remove-Item -LiteralPath $package.FullName
}
