# Local-only demo media setup; optionally import SQL with installed psql.
[CmdletBinding()]
param(
    [string]$Container = 'craftbridge-login-api',
    [string]$UploadDir = '/appdata/uploads/catalog',
    [string]$LocalUploadDir = '',
    [string]$Database = '',
    [string]$DbUser = 'postgres',
    [ValidateRange(1,65535)][int]$DbPort = 5432,
    [string]$PsqlPath = 'psql'
)
$ErrorActionPreference = 'Stop'
$seed = $PSScriptRoot
if ($Database -and $Database -notmatch '(?i)(^|[_-])(test|dev|demo|local)([_-]|$)') {
    throw 'Use a private local test/dev/demo database only.'
}
if ($Database) { $null = Get-Command $PsqlPath -ErrorAction Stop }
$names = @(Get-Content (Join-Path $seed 'media_manifest.txt') | Where-Object { $_.Trim() })
if ($names.Count -ne 34) { throw 'Unexpected media manifest count.' }
$files = foreach ($name in $names) {
    if ($name -notmatch '^[a-f0-9]{32}\.(jpg|png)$') { throw "Invalid media filename: $name" }
    Get-Item -LiteralPath (Join-Path $seed "media/catalog/$name") -ErrorAction Stop
}
if (-not $LocalUploadDir) {
    if ($UploadDir -notmatch '^/[A-Za-z0-9_./-]+$' -or $UploadDir.Contains('..')) { throw 'Invalid container upload path.' }
    $null = Get-Command docker -ErrorAction Stop
    $running = & docker inspect --format '{{.State.Running}}' $Container
    if ($LASTEXITCODE -ne 0 -or $running -ne 'true') { throw "Start the correct local backend container first: $Container" }
    & docker exec $Container mkdir -p $UploadDir
    if ($LASTEXITCODE -ne 0) { throw 'Could not create catalog upload directory.' }
} else {
    $null = New-Item -ItemType Directory -Force -Path $LocalUploadDir
}
# Check all existing filenames before copying, so conflicting media is never overwritten.
$missing = @()
foreach ($file in $files) {
    $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
    if ($LocalUploadDir) {
        $dest = Join-Path $LocalUploadDir $file.Name
        if (Test-Path -LiteralPath $dest) {
            if ((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash -ne $hash) { throw "Conflicting existing media: $dest" }
        } else { $missing += $file }
    } else {
        $dest = "$UploadDir/$($file.Name)"
        & docker exec $Container test -e $dest
        $code = $LASTEXITCODE
        if ($code -eq 0) {
            $remoteHash = & docker exec $Container sha256sum $dest
            if ($LASTEXITCODE -ne 0 -or ($remoteHash -split '\s+')[0] -ne $hash) { throw "Conflicting or unreadable existing media: $dest" }
        } elseif ($code -eq 1) { $missing += $file } else { throw 'Docker file check failed.' }
    }
}
foreach ($file in $missing) {
    if ($LocalUploadDir) {
        Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $LocalUploadDir $file.Name) -ErrorAction Stop
    } else {
        & docker cp $file.FullName "${Container}:$UploadDir/$($file.Name)"
        if ($LASTEXITCODE -ne 0) { throw "Copy failed: $($file.Name)" }
        & docker exec $Container chmod 644 "$UploadDir/$($file.Name)"
        if ($LASTEXITCODE -ne 0) { throw "Permission update failed: $($file.Name)" }
    }
}
Write-Host "Media ready: $($files.Count) files; copied $($missing.Count); existing identical files preserved."
if ($Database) {
    Write-Host 'Importing only into the specified local database (127.0.0.1). Enter your local PostgreSQL password when prompted.'
    & $PsqlPath -X -h 127.0.0.1 -p $DbPort -U $DbUser -d $Database -W -v ON_ERROR_STOP=1 -f (Join-Path $seed 'demo_accounts.sql') -f (Join-Path $seed 'demo_catalog.sql')
    if ($LASTEXITCODE -ne 0) { throw 'SQL import failed. Review the error; do not rerun on a shared database. The accounts transaction may already have committed.' }
    Write-Host 'Demo setup complete. Refresh the application and sign in again.'
} else {
    Write-Host 'Media setup complete. In pgAdmin Query Tool on your migrated local test database, execute demo_accounts.sql and then demo_catalog.sql. See README.md.'
}
