# -*- mode: python ; coding: utf-8 -*-
# VoyseraCode backend for the desktop shell (desktop/): `launcher.py` frozen into
# dist/VoyseraCode/, which Tauri bundles as its `backend/` resource.
# Build: desktop/build-backend.ps1 (Windows) or desktop/build-backend.sh (macOS).
from PyInstaller.utils.hooks import collect_all

datas = [
    ('licenses', 'licenses'), ('THIRD_PARTY_PROVENANCE.json', '.'), ('ACKNOWLEDGMENTS.md', '.'),
    ('LICENSE', '.'), ('static', 'static'), ('scripts', 'scripts'), ('mcp_servers', 'mcp_servers'),
    ('services/hwfit/data', 'services/hwfit/data'), ('config', 'config'), ('.env.example', '.env.example'),
]
binaries = []
hiddenimports = []
# Embedded vector store, local embeddings and DuckDuckGo search load data files and
# submodules dynamically; collect them whole.
for package in ('chromadb', 'fastembed', 'onnxruntime', 'tokenizers', 'ddgs'):
    try:
        d, b, h = collect_all(package)
    except Exception:
        continue
    datas += d
    binaries += b
    hiddenimports += h

a = Analysis(
    ['launcher.py'],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['pystray'],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='VoyseraCode',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['desktop/src-tauri/icons/icon.ico'],
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name='VoyseraCode',
)
