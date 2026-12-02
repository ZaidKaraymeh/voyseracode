#Requires -Version 5.1
<#
  Build the VoyseraCode backend (dist\VoyseraCode\VoyseraCode.exe) for the Tauri shell.
  Desktop builds use the full `chromadb` package (embedded vector store) instead of
  chromadb-client, and add DuckDuckGo search.

  Usage (from the repo root):
    powershell -ExecutionPolicy Bypass -File desktop\build-backend.ps1
    powershell -ExecutionPolicy Bypass -File desktop\build-backend.ps1 -BuiltinKeyFile $HOME\.voyseracode\builtin.json

  -BuiltinKeyFile makes a PRIVATE build: the JSON ({"key", "base"}) is copied next to the
  executable and the app uses it as its VoyseraCode model source without signing in.
  Anyone with that installer can read the key. Never publish a private build, and never
  put the key file inside this repository.
#>
param(
    [string]$BuiltinKeyFile = "",
    # Build from an existing environment (e.g. .venv) instead of creating .venv-desktop.
    [string]$Venv = ""
)
$ErrorActionPreference = "Stop"
Set-Location -Path (Split-Path $PSScriptRoot -Parent)

function Find-Python312 {
    if (Get-Command py -ErrorAction SilentlyContinue) {
        # Windows PowerShell turns a native command's stderr into an error under "Stop".
        $ErrorActionPreference = "Continue"
        $path = & py -3.12 -c "import sys; print(sys.executable)" 2>$null
        $ErrorActionPreference = "Stop"
        if ($LASTEXITCODE -eq 0 -and $path) { return "$path".Trim() }
    }
    # The dev venv's interpreter, when the launcher doesn't know a 3.12.
    if (Test-Path ".\.venv\Scripts\python.exe") {
        $base = & .\.venv\Scripts\python.exe -c "import sys; print(sys._base_executable if sys.version_info[:2] == (3, 12) else '')"
        if ($base) { return $base.Trim() }
    }
    throw "Python 3.12 is required (py -3.12 or a .venv made with 3.12)."
}

if ($Venv) {
    $py = Join-Path $Venv "Scripts\python.exe"
    # uv-made environments have no pip.
    if (Get-Command uv -ErrorAction SilentlyContinue) {
        uv pip install --python $py chromadb ddgs pyinstaller
    } else {
        & $py -m pip install chromadb ddgs pyinstaller
    }
    if ($LASTEXITCODE -ne 0) { throw "dependency install failed" }
} else {
    $py = ".\.venv-desktop\Scripts\python.exe"
    if (-not (Test-Path $py)) {
        & (Find-Python312) -m venv .venv-desktop
    }
    & $py -m pip install --upgrade pip
    & $py -m pip install -r requirements.txt
    & $py -m pip uninstall -y chromadb-client
    & $py -m pip install chromadb ddgs pyinstaller
    if ($LASTEXITCODE -ne 0) { throw "dependency install failed" }
}

Remove-Item -Recurse -Force build, dist\VoyseraCode -ErrorAction SilentlyContinue
& $py -m PyInstaller --noconfirm --clean VoyseraCode.spec
if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed" }

if ($BuiltinKeyFile) {
    $source = (Resolve-Path $BuiltinKeyFile).Path
    $repo = (Get-Location).Path
    if ($source.StartsWith($repo, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Keep the key file outside the repository."
    }
    $config = Get-Content $source -Raw | ConvertFrom-Json
    if (-not $config.key) { throw "$source has no key" }
    Copy-Item $source "dist\VoyseraCode\voyseracode-builtin.json"
    Write-Host "PRIVATE build: built-in model key included. Do not publish this installer." -ForegroundColor Yellow
}
Write-Host "Backend ready: dist\VoyseraCode\VoyseraCode.exe" -ForegroundColor Green
