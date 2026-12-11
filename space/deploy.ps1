# Runs space/deploy.mjs with both secrets typed at PowerShell's masked prompts.
# The values live only in this process's environment while the deploy runs.
param([string]$Space = 'aiccountants', [switch]$SetDatabase)
$ErrorActionPreference = 'Stop'
function Read-Secret([string]$Prompt) {
  $secure = Read-Host -Prompt $Prompt -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}
$state = Join-Path $HOME ".aiccountants\$Space.json"
$needDatabase = $SetDatabase -or -not (Test-Path $state) -or -not ((Get-Content $state -Raw) -match '"databaseSet":\s*true')
try {
  $env:AICC_HF_TOKEN = Read-Secret 'Paste the Hugging Face write token (hf_...) and press Enter'
  if ($needDatabase) { $env:AICC_NEON_URL = Read-Secret 'Paste the Neon connection string (postgresql://...) and press Enter' }
  $arguments = @((Join-Path $PSScriptRoot 'deploy.mjs'), '--space', $Space)
  if ($SetDatabase) { $arguments += '--set-database' }
  & node @arguments
} finally {
  Remove-Item Env:AICC_HF_TOKEN, Env:AICC_NEON_URL -ErrorAction SilentlyContinue
}
