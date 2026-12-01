// No black console window behind the app in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! The desktop app: starts the planner's own local server (Node + the bundled API) with its data
//! in the user's AppData folder, then shows it in a window. Nothing goes to the internet.

use std::fs;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

/// Fixed port, so the web app's saved settings (theme, last design) survive restarts.
const PORT: u16 = 47821;

struct Server(Mutex<Option<Child>>);

/// Windows can give paths like \\?\C:\...; plain C:\... is safer to hand to Node.
fn plain(p: &Path) -> PathBuf {
    let s = p.to_string_lossy();
    PathBuf::from(s.strip_prefix(r"\\?\").unwrap_or(&s).to_string())
}

fn pick_port() -> u16 {
    if TcpListener::bind(("127.0.0.1", PORT)).is_ok() {
        return PORT;
    }
    // another copy is open (or something else uses it): take any free port
    TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .unwrap_or(PORT + 1)
}

/// Folder of the running exe: the installer puts node.exe and the app/ resources here.
fn exe_dir() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| format!("cannot find the app's exe: {e}"))?;
    plain(&exe)
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| "the app's exe has no folder".into())
}

/// Where designs and photos are kept: %APPDATA%\com.bathroomshop.planner
fn data_dir(app: &tauri::App) -> Result<PathBuf, String> {
    if let Ok(d) = app.path().app_data_dir() {
        return Ok(plain(&d));
    }
    std::env::var_os("APPDATA")
        .map(|a| PathBuf::from(a).join("com.bathroomshop.planner"))
        .ok_or_else(|| "cannot find the AppData folder".into())
}

fn resources(app: &tauri::App) -> Result<PathBuf, String> {
    let next_to_exe = exe_dir()?.join("app");
    if next_to_exe.join("server").exists() {
        return Ok(next_to_exe);
    }
    app.path()
        .resource_dir()
        .map(|d| plain(&d).join("app"))
        .map_err(|e| format!("cannot find the app's files: {e}"))
}

fn start_server(app: &tauri::App, port: u16) -> Result<Child, String> {
    let res = resources(app)?;
    let data = data_dir(app)?;
    fs::create_dir_all(&data).map_err(|e| format!("cannot make {}: {e}", data.display()))?;
    let log = fs::File::create(data.join("server.log"))
        .map_err(|e| format!("cannot write the log in {}: {e}", data.display()))?;
    let err_log = log.try_clone().map_err(|e| e.to_string())?;
    // the Node runtime ships next to the app's exe (Tauri "externalBin")
    let node = exe_dir()?.join("node.exe");
    let server = res.join("server");
    let mut cmd = Command::new(node);
    cmd.arg(server.join("server.mjs"))
        .current_dir(&server)
        .env("PORT", port.to_string())
        .env("HOST", "127.0.0.1")
        .env("BP_DATA", &data)
        .env("BP_ASSETS", res.join("assets"))
        .env("BP_WEB", res.join("web"))
        .env("BP_SEED_DB", res.join("seed.sqlite"))
        .env("BP_MIGRATIONS", server.join("migrations"))
        .stdin(Stdio::null())
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(err_log));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn().map_err(|e| format!("cannot run the server: {e}"))
}

fn main() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let port = pick_port();
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Bathroom Planner")
                .inner_size(1400.0, 900.0)
                .min_inner_size(900.0, 600.0)
                .maximized(true)
                // Touchpad pinch reaches the page as Ctrl + mouse wheel. With this off, the
                // window swallows it and the 3D view can't zoom.
                .zoom_hotkeys_enabled(true)
                .build()?;
            match start_server(app, port) {
                Ok(child) => {
                    app.manage(Server(Mutex::new(Some(child))));
                }
                Err(e) => {
                    let msg = format!("Could not start the planner: {e}");
                    let _ = window.eval(&format!(
                        "document.getElementById('msg').innerText = {:?}",
                        msg
                    ));
                    app.manage(Server(Mutex::new(None)));
                    return Ok(());
                }
            }
            // wait for the server, then show the planner
            let log = data_dir(app).unwrap_or_default().join("server.log");
            thread::spawn(move || {
                let addr = SocketAddr::from(([127, 0, 0, 1], port));
                let start = Instant::now();
                while start.elapsed() < Duration::from_secs(60) {
                    if TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok() {
                        if let Ok(url) = format!("http://127.0.0.1:{port}/").parse() {
                            let _ = window.navigate(url);
                        }
                        return;
                    }
                    thread::sleep(Duration::from_millis(200));
                }
                let msg = format!(
                    "The planner did not start. Details are in {}",
                    log.display()
                );
                let _ = window.eval(&format!(
                    "document.getElementById('msg').innerText = {:?}",
                    msg
                ));
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building the app");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = handle.try_state::<Server>() {
                if let Some(mut child) = state.0.lock().unwrap().take() {
                    let _ = child.kill();
                }
            }
        }
    });
}
