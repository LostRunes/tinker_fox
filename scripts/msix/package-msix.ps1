<#
.SYNOPSIS
  Builds the Microsoft Store package (MSIX) for Tinker Fox.

.DESCRIPTION
  1. Builds the release app (tauri build --no-bundle), unless -SkipBuild.
  2. Stages tinker-fox.exe, the compiler toolchain (tools\: arduino-cli and its cores, zig, sdcc) and the logos.
  3. Writes AppxManifest.xml with your Partner Center identity and packs it with MakeAppx.
  Store submissions are signed by Microsoft, so the .msix is left unsigned unless -TestSign is given
  (a self-signed copy for installing on this PC; see the guide).

.EXAMPLE
  .\scripts\msix\package-msix.ps1 -IdentityName "12345YourName.TinkerFox" -Publisher "CN=ABCD1234-..." -PublisherDisplayName "Your Name"
#>
param(
  # Partner Center → your app → Product management → Product identity: Package/Identity/Name.
  [string]$IdentityName = 'TinkerFox.Placeholder',
  # Product identity: Package/Identity/Publisher (starts with CN=).
  [string]$Publisher = 'CN=00000000-0000-0000-0000-000000000000',
  # Product identity: Package/Properties/PublisherDisplayName.
  [string]$PublisherDisplayName = 'Tinker Fox',
  # Four parts; the Store requires the last to be 0.
  [string]$Version = '0.1.0.0',
  # Where the .msix and the staging folder go.
  [string]$OutDir = "$PSScriptRoot\..\..\release\microsoft-store",
  [switch]$SkipBuild,
  [switch]$SkipStage,
  # Keep the staged compilers from the last run (only the app and logos are refreshed).
  [switch]$ReuseTools,
  [switch]$TestSign
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
New-Item -ItemType Directory -Force $OutDir | Out-Null
$OutDir = (Resolve-Path $OutDir).Path
$stage = Join-Path $OutDir 'build\stage'
$sdk = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" | Sort-Object FullName -Descending | Select-Object -First 1
if (-not $sdk) { throw 'MakeAppx.exe not found: install the Windows 10/11 SDK.' }
$makeappx = $sdk.FullName
$signtool = Join-Path $sdk.DirectoryName 'signtool.exe'

if (-not $SkipBuild) {
  Write-Host '== Building the release app'
  Push-Location $root
  & "$root\node_modules\.bin\tauri.cmd" build --no-bundle
  if ($LASTEXITCODE) { throw 'tauri build failed' }
  Pop-Location
}

if (-not $SkipStage) {
  Write-Host "== Staging into $stage"
  $reuse = $ReuseTools -and (Test-Path "$stage\tools\arduino-cli.yaml")
  # rd with the \\?\ prefix also removes paths longer than 260 characters (Remove-Item can't).
  if ((Test-Path $stage) -and -not $reuse) { cmd /c rd /s /q "\\?\$stage" }
  if (Test-Path "$stage\Assets") { Remove-Item -Recurse -Force "$stage\Assets" }
  New-Item -ItemType Directory -Force "$stage\tools", "$stage\Assets" | Out-Null
  Copy-Item -Force "$root\src-tauri\target\release\tinker-fox.exe" $stage
  $tools = "$root\tools"
  # robocopy follows junctions (the wasm platform is linked into arduino-data), so real files are packaged.
  function Copy-Tree($from, $to, [string[]]$exclude = @()) {
    $a = @($from, $to, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:1', '/W:1')
    if ($exclude.Count) { $a += '/XD'; $a += $exclude }
    robocopy @a | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy $from failed ($LASTEXITCODE)" }
  }
  if (-not $reuse) {
  Copy-Tree "$tools\arduino-cli" "$stage\tools\arduino-cli"
  # Left out: download archives; chip bootloaders and firmware images (for burning chips, never compiled);
  # library examples; the RP2350 RISC-V toolchain and FreeRTOS ports and the Pico SDK's ports and tests for other
  # platforms (the boards here build for RP2040/ARM); GCC's pb_ds extension headers. Besides saving space this keeps
  # every path short enough for a Store install (C:\Program Files\WindowsApps\<package>\… stays under 260).
  $sdk = "$tools\arduino-data\packages\rp2040\hardware\rp2040"
  $skip = @("$tools\arduino-data\staging", "$tools\arduino-data\tmp", 'bootloaders', 'firmwares', 'examples', 'pqt-gcc-riscv', 'pb_ds')
  foreach ($v in Get-ChildItem $sdk -Directory -ErrorAction SilentlyContinue) {
    $skip += "$($v.FullName)\pico-sdk\lib\btstack\port", "$($v.FullName)\pico-sdk\lib\tinyusb\test",
      "$($v.FullName)\FreeRTOS-Kernel\portable\IAR", "$($v.FullName)\FreeRTOS-Kernel\portable\GCC\RISC-V"
  }
  Copy-Tree "$tools\arduino-data" "$stage\tools\arduino-data" $skip
  $long = Get-ChildItem $stage -Recurse -File | Where-Object { $_.FullName.Length - $stage.Length - 1 -gt 175 }
  if ($long) { throw "Paths too long for a Store install ($($long.Count)), e.g. $($long[0].FullName)" }
  Copy-Tree "$tools\sdcc" "$stage\tools\sdcc" @("$tools\sdcc\doc", "$tools\sdcc\man")
  $zig = Get-ChildItem $tools -Directory -Filter 'zig-*' | Select-Object -First 1
  Copy-Tree $zig.FullName "$stage\tools\zig" @("$($zig.FullName)\doc")
  Copy-Item "$tools\arduino-cli.yaml" "$stage\tools\"
  }
  python "$PSScriptRoot\make-assets.py" "$root\src-tauri\icons\app-icon-source.png" "$stage\Assets"
  if ($LASTEXITCODE) { throw 'asset generation failed' }
  New-Item -ItemType Directory -Force "$OutDir\StoreListingLogos" | Out-Null
  Copy-Item -Force "$stage\StoreListingLogos\*" "$OutDir\StoreListingLogos\"
  Remove-Item -Recurse -Force "$stage\StoreListingLogos"
}

Write-Host '== Writing AppxManifest.xml'
$manifest = (Get-Content "$PSScriptRoot\AppxManifest.template.xml" -Raw).
  Replace('{{IDENTITY_NAME}}', $IdentityName).
  Replace('{{PUBLISHER}}', [Security.SecurityElement]::Escape($Publisher)).
  Replace('{{PUBLISHER_DISPLAY_NAME}}', [Security.SecurityElement]::Escape($PublisherDisplayName)).
  Replace('{{VERSION}}', $Version)
Set-Content -Encoding utf8 "$stage\AppxManifest.xml" $manifest

$msix = Join-Path $OutDir "TinkerFox_${Version}_x64.msix"
Write-Host "== Packing $msix (a few minutes: about 3 GB of compilers)"
& $makeappx pack /d $stage /p $msix /o
if ($LASTEXITCODE) { throw 'MakeAppx failed' }

if ($TestSign) {
  # A self-signed certificate whose subject is the Publisher, for installing the package on this PC.
  $pfx = Join-Path $OutDir 'build\TinkerFox-test.pfx'
  if (-not (Test-Path $pfx)) {
    $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $Publisher -CertStoreLocation Cert:\CurrentUser\My `
      -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
    $pw = ConvertTo-SecureString -String 'tinkerfox' -Force -AsPlainText
    Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $pw | Out-Null
    Export-Certificate -Cert $cert -FilePath ($pfx -replace '\.pfx$', '.cer') | Out-Null
  }
  $signed = $msix -replace '\.msix$', '_test-signed.msix'
  Copy-Item -Force $msix $signed
  & $signtool sign /fd SHA256 /f $pfx /p tinkerfox $signed
  if ($LASTEXITCODE) { throw 'signing failed' }
  Write-Host "Test-signed copy: $signed"
}
Write-Host "Done: $msix"
