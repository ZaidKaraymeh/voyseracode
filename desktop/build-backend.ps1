#Requires -Version 5.1
<#
  Build the VoyseraCode backend (dist\VoyseraCode\VoyseraCode.exe) for the Tauri shell.
  Desktop builds use the full `chromadb` package (embedded vector store) instead of
  chromadb-client, and add DuckDuckGo search.

  Usage (from the repo root):  powershell -ExecutionPolicy Bypass -File desktop\build-backend.ps1
#>
$ErrorActionPreference = "Stop"
Set-Location -Path (Split-Path $PSScriptRoot -Parent)

$py = if (Test-Path ".\.venv-desktop\Scripts\python.exe") { ".\.venv-desktop\Scripts\python.exe" } else {
    py -3.12 -m venv .venv-desktop
    ".\.venv-desktop\Scripts\python.exe"
}
& $py -m pip install --upgrade pip
& $py -m pip install -r requirements.txt
& $py -m pip uninstall -y chromadb-client
& $py -m pip install chromadb ddgs pyinstaller
if ($LASTEXITCODE -ne 0) { throw "dependency install failed" }

Remove-Item -Recurse -Force build, dist\VoyseraCode -ErrorAction SilentlyContinue
& $py -m PyInstaller --noconfirm --clean VoyseraCode.spec
if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed" }
Write-Host "Backend ready: dist\VoyseraCode\VoyseraCode.exe" -ForegroundColor Green
