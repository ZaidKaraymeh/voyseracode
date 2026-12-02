# VoyseraCode desktop shell

A Tauri v2 window around the VoyseraCode backend (the PyInstaller build of `launcher.py`).

On start the shell picks a free port on 127.0.0.1, starts `backend/VoyseraCode(.exe)` with:

- `VOYSERACODE_SIDECAR=1` (no splash, tray or browser tab from the backend),
- `VOYSERACODE_LAUNCH_TOKEN` (random per start),
- `ODYSSEUS_DATA_DIR` (the per-user app data folder),
- `APP_BIND=127.0.0.1` and `APP_PORT`.

It waits for `/api/health`, then opens `/api/voyseracode/launch?token=…`, which signs the person at
the computer in (creating the local admin on first start) without a password. `voyseracode://auth/callback`
links from the account site are forwarded to `/api/voyseracode/callback`. The backend stops with the app.

## Build locally

```powershell
powershell -ExecutionPolicy Bypass -File desktop\build-backend.ps1   # dist\VoyseraCode\
cd desktop
npx --yes @tauri-apps/cli@2 build --bundles nsis                      # Windows installer
```

macOS: `./desktop/build-backend.sh`, then `npx --yes @tauri-apps/cli@2 build --bundles app,dmg`.

## Releases

Tag `vc-v<version>` on `voyseracode`; `.github/workflows/voyseracode-release.yml` builds Windows,
macOS Apple silicon and macOS Intel, signs, uploads to https://dl.code.voysera.si and writes
`latest.json` (download page) and `updater/latest.json` (in-app updates).

One-time setup (people):

1. **Updater key:** `npx @tauri-apps/cli@2 signer generate -w voyseracode-updater.key`. Put the private
   key and its password in the `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)` secrets and the public key in the
   `TAURI_UPDATER_PUBKEY` repository variable. Never lose the private key: installed apps only accept
   updates signed with it.
2. **Windows:** an OV/EV code-signing certificate for Voysera W.L.L. as a base64 `.pfx` in
   `WINDOWS_CERTIFICATE` (+ `WINDOWS_CERTIFICATE_PASSWORD`). Unsigned builds work but SmartScreen warns.
3. **macOS:** a "Developer ID Application" certificate from the Voysera Apple developer account as a
   base64 `.p12` in `APPLE_CERTIFICATE` (+ password), `APPLE_SIGNING_IDENTITY`, and for notarization
   `APPLE_ID`, an app-specific `APPLE_PASSWORD` and `APPLE_TEAM_ID`.
4. **Downloads bucket:** S3 `voysera-code-downloads` behind CloudFront on `dl.code.voysera.si`, an
   OIDC role for this repo in `AWS_RELEASE_ROLE_ARN` and the distribution id in `CLOUDFRONT_DOWNLOADS_ID`.
