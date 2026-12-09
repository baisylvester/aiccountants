[CmdletBinding()]
param([string]$ReportPath)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$originalLocation = Get-Location
$report = [ordered]@{ status = 'failed'; checkedAt = $null; url = 'http://localhost:8100/'; image = 'aiccountants-launcher:latest' }
$client = $null
try {
    Set-Location -LiteralPath $projectRoot
    & docker compose build --no-cache
    if ($LASTEXITCODE -ne 0) { throw 'Clean Docker build failed.' }
    & docker compose up -d
    if ($LASTEXITCODE -ne 0) { throw 'Docker Compose startup failed.' }

    $deadline = (Get-Date).AddSeconds(90)
    do {
        $health = & docker inspect --format '{{.State.Health.Status}}' aiccountants-launcher
        if ($LASTEXITCODE -ne 0) { throw 'Container inspection failed.' }
        if ($health -eq 'healthy') { break }
        if ($health -eq 'unhealthy') { throw 'Container health check failed.' }
        Start-Sleep -Seconds 3
    } while ((Get-Date) -lt $deadline)
    if ($health -ne 'healthy') { throw 'Container did not become healthy within 90 seconds.' }

    Add-Type -AssemblyName System.Net.Http
    $client = [System.Net.Http.HttpClient]::new()
    $client.Timeout = [TimeSpan]::FromSeconds(15)
    $response = $client.GetAsync('http://localhost:8100/').GetAwaiter().GetResult()
    if ([int]$response.StatusCode -ne 200) { throw 'The launcher did not return HTTP 200.' }
    $servedBytes = $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    $sourceBytes = [System.IO.File]::ReadAllBytes((Join-Path $projectRoot 'site\index.html'))
    if ([Convert]::ToBase64String($servedBytes) -cne [Convert]::ToBase64String($sourceBytes)) {
        throw 'The served page differs from site/index.html.'
    }
    $html = [System.Text.Encoding]::UTF8.GetString($servedBytes)
    if (-not $html.Contains('https://claude.ai/artifact/NaXtRxcQcz5fU8K1LEA5Gs')) { throw 'The Claude artifact link is missing.' }
    $healthResponse = $client.GetAsync('http://localhost:8100/healthz').GetAwaiter().GetResult()
    if ([int]$healthResponse.StatusCode -ne 200) { throw '/healthz did not return HTTP 200.' }
    if ($healthResponse.Content.ReadAsStringAsync().GetAwaiter().GetResult() -cne "ok`n") { throw '/healthz did not return the expected ok response.' }
    $report['status'] = 'passed'
    $report['pageStatus'] = 200
    $report['pageBytes'] = $servedBytes.Length
    $report['sha256'] = (Get-FileHash -LiteralPath site\index.html -Algorithm SHA256).Hash.ToLowerInvariant()
    $report['containerHealth'] = $health
    $report['healthz'] = 'ok'
    $report['claudeLinkPresent'] = $true
    Write-Output 'Passed: clean build, exact page content, /healthz ok, and healthy container.'
    Write-Output 'Local launcher: http://localhost:8100/'
} catch {
    $report['error'] = $_.Exception.Message
    throw
} finally {
    $report['checkedAt'] = (Get-Date).ToUniversalTime().ToString('o')
    if ($client) { $client.Dispose() }
    Set-Location -LiteralPath $originalLocation
    if ($ReportPath) {
        [System.IO.File]::WriteAllText([System.IO.Path]::GetFullPath($ReportPath), ($report | ConvertTo-Json), [System.Text.UTF8Encoding]::new($false))
    }
}
