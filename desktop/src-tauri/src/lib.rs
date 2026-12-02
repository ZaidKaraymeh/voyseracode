//! VoyseraCode desktop shell.
//!
//! Starts the bundled backend (the PyInstaller build of `launcher.py`, under the
//! `backend/` resource folder) on a free loopback port with a fresh launch token
//! and the per-user data folder, waits for `/api/health`, then signs the person
//! at the computer in through `/api/voyseracode/launch?token=…` (no password).
//! `voyseracode://auth/callback?code=…&state=…` links (desktop sign-in approved on
//! the account site) are handed to the backend's `/api/voyseracode/callback`.
//! The backend is stopped when the app exits. Updates come from the signed
//! updater feed on dl.code.voysera.si: the page checks with `vc_update_check`
//! and installs on request with `vc_update_install` (static/js/vc-update.js).

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, RunEvent, Url};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_updater::UpdaterExt;

const HEALTH_TIMEOUT: Duration = Duration::from_secs(120);

struct Backend {
    child: Mutex<Option<Child>>,
    port: u16,
}

/// The same port every launch keeps the page origin stable, so the webview's local
/// storage (open project, theme, layout) survives restarts and updates.
const PREFERRED_PORT: u16 = 17311;

fn free_port() -> u16 {
    if TcpListener::bind(("127.0.0.1", PREFERRED_PORT)).is_ok() {
        return PREFERRED_PORT;
    }
    TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .unwrap_or(7011)
}

fn launch_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).expect("system randomness");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn backend_executable(app: &AppHandle) -> PathBuf {
    let dir = app
        .path()
        .resource_dir()
        .expect("resource dir")
        .join("backend");
    if cfg!(windows) {
        dir.join("VoyseraCode.exe")
    } else {
        dir.join("VoyseraCode")
    }
}

/// True once `GET /api/health` answers 200 (plain HTTP, so no TLS stack is needed).
fn healthy(port: u16) -> bool {
    let Ok(mut stream) = TcpStream::connect(("127.0.0.1", port)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let request = format!("GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut head = [0u8; 16];
    matches!(stream.read(&mut head), Ok(n) if n >= 12 && &head[9..12] == b"200")
}

fn wait_healthy(port: u16) -> bool {
    let started = Instant::now();
    while started.elapsed() < HEALTH_TIMEOUT {
        if healthy(port) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(400));
    }
    false
}

fn navigate(app: &AppHandle, url: &str) {
    if let (Some(window), Ok(url)) = (app.get_webview_window("main"), Url::parse(url)) {
        let _ = window.navigate(url);
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// voyseracode://auth/callback?code=…&state=… → the backend's callback on this computer.
fn handle_link(app: &AppHandle, link: &str) {
    let Ok(url) = Url::parse(link) else { return };
    if url.scheme() != "voyseracode" {
        return;
    }
    let port = app.state::<Backend>().port;
    if url.host_str() == Some("auth") && url.path() == "/callback" {
        let query = url.query().unwrap_or("");
        navigate(app, &format!("http://127.0.0.1:{port}/api/voyseracode/callback?{query}"));
    } else if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn start_backend(app: &AppHandle) -> std::io::Result<Backend> {
    let port = free_port();
    let token = launch_token();
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| std::io::Error::other(e.to_string()))?;
    std::fs::create_dir_all(&data_dir)?;
    let mut cmd = Command::new(backend_executable(app));
    cmd.env("VOYSERACODE_SIDECAR", "1")
        .env("VOYSERACODE_LAUNCH_TOKEN", &token)
        .env("VOYSERACODE_VERSION", app.package_info().version.to_string())
        .env("APP_BIND", "127.0.0.1")
        .env("APP_PORT", port.to_string())
        .env("ODYSSEUS_DATA_DIR", &data_dir);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let child = cmd.spawn()?;
    let handle = app.clone();
    std::thread::spawn(move || {
        if wait_healthy(port) {
            navigate(&handle, &format!("http://127.0.0.1:{port}/api/voyseracode/launch?token={token}"));
        } else if let Some(window) = handle.get_webview_window("main") {
            let _ = window.eval("document.body.dataset.state = 'failed'");
        }
    });
    Ok(Backend {
        child: Mutex::new(Some(child)),
        port,
    })
}

/// The update found by `vc_update_check`, installed only when the person clicks the sidebar pill.
#[derive(Default)]
struct PendingUpdate(Mutex<Option<tauri_plugin_updater::Update>>);

#[derive(serde::Serialize)]
struct UpdateInfo {
    version: String,
    current: String,
    notes: Option<String>,
}

#[derive(Clone, serde::Serialize)]
struct UpdateProgress {
    downloaded: u64,
    total: Option<u64>,
}

#[tauri::command]
async fn vc_update_check(app: AppHandle, pending: tauri::State<'_, PendingUpdate>) -> Result<Option<UpdateInfo>, String> {
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    let info = update.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        current: u.current_version.clone(),
        notes: u.body.clone(),
    });
    *pending.0.lock().unwrap() = update;
    Ok(info)
}

/// Downloads (emitting `vc-update-progress`), installs, then restarts into the new version.
#[tauri::command]
async fn vc_update_install(app: AppHandle, pending: tauri::State<'_, PendingUpdate>) -> Result<(), String> {
    let update = pending.0.lock().unwrap().take().ok_or("No update is ready")?;
    let mut downloaded: u64 = 0;
    let emitter = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ = emitter.emit("vc-update-progress", UpdateProgress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    if let Some(mut child) = app.state::<Backend>().child.lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    app.restart();
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            for arg in argv.iter().filter(|a| a.starts_with("voyseracode://")) {
                handle_link(app, arg);
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let backend = start_backend(app.handle())?;
            app.manage(backend);
            #[cfg(any(windows, target_os = "linux"))]
            {
                let _ = app.deep_link().register_all();
            }
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    handle_link(&handle, url.as_str());
                }
            });
            Ok(())
        })
        .manage(PendingUpdate::default())
        .invoke_handler(tauri::generate_handler![vc_update_check, vc_update_install])
        .build(tauri::generate_context!())
        .expect("error while building VoyseraCode");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            if let Some(mut child) = app.state::<Backend>().child.lock().unwrap().take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    });
}
