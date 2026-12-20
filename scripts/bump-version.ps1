param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^\d+\.\d+\.\d+$')]
    [string]$Version
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$utf8NoBom = New-Object System.Text.UTF8Encoding $false

# 1. package.json (UTF-8 sans BOM)
$pkgPath = Join-Path $root "package.json"
$pkg = Get-Content $pkgPath -Raw | ConvertFrom-Json
$pkg.version = $Version
[System.IO.File]::WriteAllText($pkgPath, (($pkg | ConvertTo-Json -Depth 10) + "`n"), $utf8NoBom)

# 2. src-tauri/Cargo.toml (UTF-8 sans BOM)
$cargoPath = Join-Path $root "src-tauri\Cargo.toml"
$cargoContent = Get-Content $cargoPath -Raw
$cargoContent = $cargoContent -replace '(?m)^version\s*=\s*"[^"]+"', "version = `"$Version`""
[System.IO.File]::WriteAllText($cargoPath, $cargoContent, $utf8NoBom)

# 3. src-tauri/tauri.conf.json (UTF-8 sans BOM)
$tauriPath = Join-Path $root "src-tauri\tauri.conf.json"
$tauri = Get-Content $tauriPath -Raw | ConvertFrom-Json
$tauri.version = $Version
[System.IO.File]::WriteAllText($tauriPath, (($tauri | ConvertTo-Json -Depth 10) + "`n"), $utf8NoBom)

Write-Host "Versions synchronisées sur $Version sans BOM (package.json, Cargo.toml, tauri.conf.json)." -ForegroundColor Green
