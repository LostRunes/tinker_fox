<#
  Repacks Tinker Fox's MSIX with your Partner Center identity (no rebuild: it reuses build\stage).
  Find the three values in Partner Center → your app → Product management → Product identity.

  Run in PowerShell from this folder:
    .\"Rebuild with my identity.ps1" -IdentityName "12345YourName.TinkerFox" -Publisher "CN=ABCDEF12-3456-7890-ABCD-EF1234567890" -PublisherDisplayName "Your Name"
#>
param(
  [Parameter(Mandatory)][string]$IdentityName,
  [Parameter(Mandatory)][string]$Publisher,
  [Parameter(Mandatory)][string]$PublisherDisplayName,
  [string]$Version = '0.1.0.0'
)
$ErrorActionPreference = 'Stop'
& "$PSScriptRoot\..\..\scripts\msix\package-msix.ps1" -SkipBuild -SkipStage -OutDir $PSScriptRoot `
  -IdentityName $IdentityName -Publisher $Publisher -PublisherDisplayName $PublisherDisplayName -Version $Version
