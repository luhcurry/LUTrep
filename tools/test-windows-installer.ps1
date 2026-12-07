# CI smoke test (Windows runner, no Resolve/Premiere installed): fakes a Resolve install so the component shows,
# runs the installer silently, checks the panel files, then uninstalls and checks they're gone.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
function Fail($m) { Write-Host "::error::$m"; exit 1 }
$fake = "$env:ProgramFiles\Blackmagic Design\DaVinci Resolve"
New-Item -ItemType Directory -Force $fake | Out-Null
Set-Content "$fake\Resolve.exe" 'fake'
$log = "$env:TEMP\lutrep-setup.log"
# run a copy: the installer moves itself to the Recycle Bin when done (and the artifact upload needs dist\)
Copy-Item dist\LUTrep-Setup-Windows.exe "$env:TEMP\LUTrep-Setup-Windows.exe"
$p = Start-Process "$env:TEMP\LUTrep-Setup-Windows.exe" -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/COMPONENTS=resolve',"/LOG=$log" -PassThru
# wait for setup itself only (not the tidy-up helper it starts), with a time limit
if (-not $p.WaitForExit(180000)) { Get-Content $log -Tail 60 -ErrorAction SilentlyContinue; $p | Stop-Process -Force; Fail 'installer did not finish within 3 minutes' }
Get-Content $log -Tail 40
if ($p.ExitCode -ne 0) { Fail "installer exit code $($p.ExitCode)" }
$plug = "$env:ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\com.lutrep.resolve"
foreach ($f in 'manifest.xml','main.js','preload.js','index.html','js\lutrep-core.js') {
  if (-not (Test-Path "$plug\$f")) { Fail "missing after install: $f" }
}
if (-not (Test-Path "$env:ProgramData\Blackmagic Design\DaVinci Resolve\Support\LUT\LUTrep")) { Fail 'LUT folder not created' }
$key = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{6E0C3D52-7B1A-4F3C-9C2E-4C55A1E7B0A1}_is1'
if (-not (Test-Path $key)) { Fail 'no Apps & Features entry' }
Start-Sleep 6
if (Test-Path "$env:TEMP\LUTrep-Setup-Windows.exe") { Write-Host '::warning::installer copy was not moved to the Recycle Bin' } else { Write-Host 'installer cleaned up' }
Write-Host 'install OK'
$un = (Get-ItemProperty $key).UninstallString.Trim('"')
$p = Start-Process $un -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART' -PassThru
if (-not $p.WaitForExit(180000)) { Fail 'uninstaller did not finish within 3 minutes' }
Start-Sleep 8  # the uninstaller hands off to a temporary copy of itself
if (Test-Path $plug) { Fail 'panel still present after uninstall' }
if (-not (Test-Path "$env:ProgramData\Blackmagic Design\DaVinci Resolve\Support\LUT\LUTrep")) { Fail 'uninstall should keep the LUT folder' }
Write-Host 'uninstall OK'
