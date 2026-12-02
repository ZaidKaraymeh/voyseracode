#!/bin/bash
# Build the VoyseraCode backend (dist/VoyseraCode/VoyseraCode) for the Tauri shell.
# Desktop builds use the full `chromadb` package (embedded vector store) instead of
# chromadb-client, and add DuckDuckGo search.
#   ./desktop/build-backend.sh        (from the repo root, macOS or Linux)
set -euo pipefail
cd "$(dirname "$0")/.."

PY=${PYTHON:-python3.12}
[ -x .venv-desktop/bin/python ] || "$PY" -m venv .venv-desktop
.venv-desktop/bin/python -m pip install --upgrade pip
.venv-desktop/bin/python -m pip install -r requirements.txt
.venv-desktop/bin/python -m pip uninstall -y chromadb-client
.venv-desktop/bin/python -m pip install chromadb ddgs pyinstaller

rm -rf build dist/VoyseraCode
.venv-desktop/bin/python -m PyInstaller --noconfirm --clean VoyseraCode.spec
echo "Backend ready: dist/VoyseraCode/VoyseraCode"
