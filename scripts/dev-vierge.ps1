# Lance le serveur et Tauri dans un profil de test indépendant du profil habituel.
param([switch]$Verifier, [switch]$Nouveau)
$ErrorActionPreference = 'Stop'
$originalPath = $env:Path
$temporaryConfig = $null
$tools = 'ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe', 'deno.exe'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    # Masquer tous les dossiers des outils, y compris les liens WinGet et les doublons.
    $excluded = @(Get-Command -Name $tools -All -CommandType Application -ErrorAction SilentlyContinue |
        ForEach-Object { Split-Path -Parent $_.Source })
    $paths = $originalPath -split ';' | Where-Object { $_ -and ($_.Trim('"').Replace('/','\').TrimEnd('\') -notin $excluded) }
    $env:Path = (@("$env:USERPROFILE\.cargo\bin") + $paths) -join ';'
    if (Get-Command -Name $tools -CommandType Application -ErrorAction SilentlyContinue) {
        throw 'Un outil multimédia reste visible dans le PATH de test.'
    }
    $config = Join-Path $PSScriptRoot 'dev-vierge.json'
    $profileConfig = Get-Content -LiteralPath $config -Raw | ConvertFrom-Json
    if ($Nouveau) {
        $profileConfig.identifier += '-' + [guid]::NewGuid().ToString('N')
    }
    $id = $profileConfig.identifier
    if ($Verifier) {
        Write-Output "Profil $id / Local=$(Test-Path (Join-Path $env:LOCALAPPDATA $id)) / Roaming=$(Test-Path (Join-Path $env:APPDATA $id))"
        Write-Output 'FFmpeg, FFprobe, yt-dlp, Deno absents du PATH de test'
        Get-Command npm.cmd,node.exe,cargo.exe,rustc.exe,git.exe | Select-Object -ExpandProperty Source
        return
    }
    if ($Nouveau) {
        # Un identifiant Tauri distinct isole le stockage natif et la WebView.
        $temporaryConfig = Join-Path $env:TEMP "$id.json"
        $config = $temporaryConfig
        $profileConfig | ConvertTo-Json | Set-Content -LiteralPath $config -Encoding ascii
        Write-Output "Profil de test $id"
    }
    npm.cmd run tauri dev -- --config $config
} finally {
    $env:Path = $originalPath
    Pop-Location
    if ($temporaryConfig) {
        Remove-Item -LiteralPath $temporaryConfig -ErrorAction SilentlyContinue
    }
}
