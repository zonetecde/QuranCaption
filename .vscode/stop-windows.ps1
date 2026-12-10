$ErrorActionPreference = 'Stop'
$executable = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\build\windows-debug\qurancaption.exe'))

foreach ($instance in (Get-Process -Name qurancaption -ErrorAction SilentlyContinue)) {
    if ($instance.Path -ne $executable) { continue }
    try {
        if ($instance.CloseMainWindow() -and $instance.WaitForExit(3000)) { continue }
        $instance.Kill()
        if (-not $instance.WaitForExit(5000)) { throw "Still running: $executable (PID $($instance.Id))" }
    } catch {
        if (-not $instance.HasExited) { throw }
    }
}
