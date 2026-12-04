# Builds the local "aurus" chat model. Run from the repo root in PowerShell:
#   powershell -ExecutionPolicy Bypass -File ollama\setup.ps1
# Low on memory (under 8 GB RAM)? Use the smaller base model:
#   powershell -ExecutionPolicy Bypass -File ollama\setup.ps1 -Base qwen2.5:1.5b
param([string]$Base = "qwen2.5:3b")
$ErrorActionPreference = "Stop"

if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
    Write-Host "Ollama is not installed. Install it from https://ollama.com/download (or: winget install Ollama.Ollama), then run this again." -ForegroundColor Yellow
    exit 1
}
try { Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 3 | Out-Null }
catch {
    Write-Host "Starting the Ollama server..."
    Start-Process -WindowStyle Hidden ollama -ArgumentList "serve"
    Start-Sleep -Seconds 4
}

Write-Host "Downloading the base model $Base (about 1-2 GB, once)..."
ollama pull $Base
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$tmp = Join-Path $env:TEMP "aurus.Modelfile"
(Get-Content (Join-Path $here "Modelfile") -Encoding UTF8) -replace '^FROM .*', "FROM $Base" | Set-Content $tmp -Encoding UTF8
ollama create aurus -f $tmp
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`nTesting the model:"
ollama run aurus "In one sentence, what should I do if my debit card is stolen?"
Write-Host "`nDone. The backend picks up the 'aurus' model automatically (OLLAMA_MODEL=aurus)." -ForegroundColor Green
