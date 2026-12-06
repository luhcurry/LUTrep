# LUTrep installer for DaVinci Resolve Studio (Windows). Run via "Install (Windows).bat".
$ErrorActionPreference = 'Stop'
$base = Join-Path $env:ProgramData 'Blackmagic Design\DaVinci Resolve\Support'
$plug = Join-Path $base 'Workflow Integration Plugins\com.lutrep.resolve'
$dev  = Join-Path $base 'Developer\Workflow Integrations'
$node = Get-ChildItem -Path $dev -Recurse -Filter 'WorkflowIntegration.node' -ErrorAction SilentlyContinue |
        Sort-Object { $_.FullName -notmatch 'SamplePlugin' } | Select-Object -First 1
if (-not $node) { Write-Host "Couldn't find Resolve's WorkflowIntegration.node. Is DaVinci Resolve Studio installed?"; exit 1 }
if (Test-Path $plug) { Remove-Item $plug -Recurse -Force }
New-Item -ItemType Directory -Force -Path $plug | Out-Null
Copy-Item -Path (Join-Path (Split-Path $PSScriptRoot -Parent) 'plugin\*') -Destination $plug -Recurse -Force
Copy-Item -Path $node.FullName -Destination $plug -Force
$lut = Join-Path $base 'LUT\LUTrep'
New-Item -ItemType Directory -Force -Path $lut | Out-Null
icacls $lut /grant '*S-1-5-32-545:(OI)(CI)M' | Out-Null   # let normal users write LUTs here
Write-Host ''
Write-Host 'Done. Restart DaVinci Resolve Studio, then open Workspace > Workflow Integrations > LUTrep.'
