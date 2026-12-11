[CmdletBinding()]
param([string]$ReportPath,[switch]$Demo)
$ErrorActionPreference='Stop'
& (Join-Path $PSScriptRoot 'Verify-Next.ps1') -Demo:$Demo
if($ReportPath){
    $taskResult=[ordered]@{status='passed';checkedAt=(Get-Date).ToUniversalTime().ToString('o');url='http://localhost:8100/';image='aiccountants-launcher:latest';stack='Next.js + PostgreSQL + Redis + worker'}
    [System.IO.File]::WriteAllText([System.IO.Path]::GetFullPath($ReportPath),($taskResult|ConvertTo-Json),[System.Text.UTF8Encoding]::new($false))
}
