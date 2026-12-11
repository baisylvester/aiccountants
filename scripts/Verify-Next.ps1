[CmdletBinding()]
param([switch]$Demo, [switch]$NoBuild)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$taskProjectRoot = Split-Path -Parent $PSScriptRoot
$taskLocation = Get-Location
try {
    Set-Location -LiteralPath $taskProjectRoot
    if ($Demo) { & node scripts/setup-local.mjs --demo } else { & node scripts/setup-local.mjs }
    if ($LASTEXITCODE -ne 0) { throw 'Local configuration could not be prepared.' }
    if (-not $NoBuild) {
        & docker compose build
        if ($LASTEXITCODE -ne 0) { throw 'Docker build failed.' }
    }
    & docker compose up -d --wait --wait-timeout 120
    if ($LASTEXITCODE -ne 0) { throw 'Compose startup failed. Run docker compose logs to inspect the services.' }
    $taskReady = $false
    for ($taskAttempt=0; $taskAttempt -lt 30; $taskAttempt++) {
        try {
            $taskReadiness = Invoke-RestMethod -Uri 'http://localhost:8100/api/ready' -TimeoutSec 5
            if ($taskReadiness.ready) { $taskReady = $true; break }
        } catch { }
        Start-Sleep -Seconds 2
    }
    if (-not $taskReady) { throw 'The database, queue, and worker did not all become ready.' }
    $taskHealth = Invoke-WebRequest -Uri 'http://localhost:8100/healthz' -UseBasicParsing -TimeoutSec 5
    if ($taskHealth.StatusCode -ne 200 -or $taskHealth.Content.Trim() -ne 'ok') { throw 'HTTP health check failed.' }
    $taskPage = Invoke-WebRequest -Uri 'http://localhost:8100/' -UseBasicParsing -TimeoutSec 10
    if ($taskPage.StatusCode -ne 200 -or -not $taskPage.Content.Contains('AIccountants')) { throw 'Launcher page check failed.' }
    $taskBootstrap = Invoke-RestMethod -Uri 'http://localhost:8100/api/bootstrap' -TimeoutSec 5
    $taskExpectedVersion = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
    if ($taskBootstrap.version -ne $taskExpectedVersion) { throw 'An older application image is still running. Rebuild and recreate the launcher and worker.' }
    Write-Output 'Passed: page, health endpoint, database, Redis queue, and worker readiness.'
    Write-Output 'Open http://localhost:8100/ and create your owner account using APP_SETUP_TOKEN from .env.'
    Write-Output 'Existing owner accounts and database data are preserved.'
} finally { Set-Location -LiteralPath $taskLocation }
