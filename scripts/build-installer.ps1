<#
.SYNOPSIS
  Builds the Windows installer (.exe) for Tinker Fox with the compilers inside, to send to people directly.

.DESCRIPTION
  The compilers come from the Microsoft Store staging folder (release\microsoft-store\build\stage\tools: trimmed and
  path-length checked), so run scripts\msix\package-msix.ps1 once first.

  Tauri's NSIS installer compresses everything as one solid stream, and an NSIS installer can't read past 2 GB of
  it: with ~2.2 GB of compilers it builds fine but stops halfway when installing (exit code 2, zig missing). So the
  script Tauri generates is recompiled with per-file compression, which has no such limit.

.EXAMPLE
  .\scripts\build-installer.ps1
#>
param([switch]$SkipTauri)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..").Path
if (-not (Test-Path "$root\release\microsoft-store\build\stage\tools\zig")) { throw 'Run scripts\msix\package-msix.ps1 first (it stages the compilers).' }

if (-not $SkipTauri) {
  Write-Host '== Building the app and the installer script (tauri)'
  Push-Location $root
  & "$root\node_modules\.bin\tauri.cmd" build --bundles nsis --config src-tauri\tauri.installer.conf.json
  if ($LASTEXITCODE) { throw 'tauri build failed' }
  Pop-Location
}

$nsisDir = "$root\src-tauri\target\release\nsis\x64"
$script = "$nsisDir\installer.nsi"
$text = Get-Content -Raw $script
$text = $text -replace 'SetCompressor /SOLID "lzma"', 'SetCompressor "lzma"'
[IO.File]::WriteAllText($script, $text, (New-Object Text.UTF8Encoding $true))

$makensis = @("$env:LOCALAPPDATA\tauri\NSIS\makensis.exe", "$env:LOCALAPPDATA\tauri\NSIS-3.13\makensis.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $makensis) { throw 'makensis not found (tauri downloads it on the first installer build)' }
Write-Host '== Recompressing per file (a few minutes)'
Push-Location $nsisDir
& $makensis /V2 installer.nsi
if ($LASTEXITCODE) { throw 'makensis failed' }
Pop-Location

$version = (Get-Content -Raw "$root\src-tauri\tauri.installer.conf.json" | ConvertFrom-Json).version
$out = "$root\release\Tinker Fox_${version}_x64-setup.exe"
Move-Item -Force "$nsisDir\nsis-output.exe" $out
Write-Host "Done: $out"
