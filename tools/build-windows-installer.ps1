# Builds dist\LUTrep-Setup-Windows.exe with Inno Setup 6. Run `npm run build` first.
# Needs Inno Setup (choco install innosetup, or https://jrsoftware.org/isdl.php).
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$v = node -p "require('./package.json').version"
$iscc = @("$env:ProgramFiles(x86)\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { $iscc = (Get-Command iscc -ErrorAction SilentlyContinue).Source }
if (-not $iscc) { throw 'Inno Setup 6 (ISCC.exe) not found' }
$dist = (Resolve-Path dist).Path
& $iscc "/DAppVersion=$v" "/DDistDir=$dist" installers\windows\LUTrep.iss
if ($LASTEXITCODE -ne 0) { throw "ISCC failed ($LASTEXITCODE)" }
Write-Host "Built dist\LUTrep-Setup-Windows.exe (LUTrep $v)"
