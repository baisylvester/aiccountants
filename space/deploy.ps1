# Runs space/deploy.mjs with both secrets typed at PowerShell's masked prompts.
# The values live only in this process's environment while the deploy runs.
param([string]$Space = 'aiccountants', [switch]$SetDatabase)
$ErrorActionPreference = 'Stop'

function Read-Secret([string]$Prompt, [string]$Pattern, [string]$Hint) {
  while ($true) {
    $secure = Read-Host -Prompt $Prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $value = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim() }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    if ($value -match $Pattern) { return $value }
    # Say what arrived without revealing it.
    if ($value.Length -eq 0) { Write-Host 'Nothing was received (an extra Enter?). Try again.' -ForegroundColor Yellow }
    else { Write-Host "That was $($value.Length) characters but does not look right: $Hint Try again." -ForegroundColor Yellow }
  }
}

$state = Join-Path $HOME ".aiccountants\$Space.json"
$needDatabase = $SetDatabase -or -not (Test-Path $state) -or -not ((Get-Content $state -Raw) -match '"databaseSet":\s*true')
try {
  $env:AICC_HF_TOKEN = Read-Secret 'Paste the Hugging Face write token (hf_...) and press Enter' '^hf_[A-Za-z0-9]{20,}$' 'it should start with hf_.'
  Write-Host 'Token received.' -ForegroundColor Green
  if ($needDatabase) {
    $env:AICC_NEON_URL = Read-Secret 'Paste the Neon connection string (postgresql://...) and press Enter' '^postgres(ql)?://\S+@\S+/\S+$' 'it should start with postgresql:// and contain @.'
    Write-Host 'Connection string received.' -ForegroundColor Green
  }
  $arguments = @((Join-Path $PSScriptRoot 'deploy.mjs'), '--space', $Space)
  if ($SetDatabase) { $arguments += '--set-database' }
  Write-Host 'Deploying to Hugging Face...'
  & node @arguments
  if ($LASTEXITCODE -ne 0) { Write-Host "Deploy did not finish (exit code $LASTEXITCODE). Read the message above." -ForegroundColor Red }
} finally {
  Remove-Item Env:AICC_HF_TOKEN, Env:AICC_NEON_URL -ErrorAction SilentlyContinue
}
