use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, RunEvent, WindowEvent,
};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct DaemonProcess(Mutex<Option<Child>>);

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn strip_windows_verbatim_prefix(path: PathBuf) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{unc}"));
    }
    if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        return PathBuf::from(stripped);
    }
    path
}

fn resolve_sidecar_paths(app: &tauri::AppHandle) -> Option<(PathBuf, PathBuf)> {
    let node_name = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidates.push(exe_dir.join("resources"));
            candidates.push(exe_dir.to_path_buf());
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        let clean = strip_windows_verbatim_prefix(res_dir);
        candidates.push(clean.join("resources"));
        candidates.push(clean);
    }
    if let Ok(cwd) = std::env::current_dir() {
        let clean = strip_windows_verbatim_prefix(cwd);
        candidates.push(clean.join("resources"));
        candidates.push(clean.join("src-tauri").join("resources"));
    }

    for dir in candidates {
        let node_path = strip_windows_verbatim_prefix(dir.join(node_name));
        let bundle_path = strip_windows_verbatim_prefix(dir.join("telecloud-daemon.cjs"));
        if node_path.is_file() && bundle_path.is_file() {
            return Some((node_path, bundle_path));
        }
    }
    None
}

fn open_daemon_log() -> Stdio {
    #[cfg(target_os = "windows")]
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .map(|p| p.join("TeleCloud"));
    #[cfg(not(target_os = "windows"))]
    let base = std::env::var_os("HOME")
        .map(PathBuf::from)
        .map(|p| p.join(".telecloud"));

    if let Some(dir) = base {
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(file) = std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(dir.join("daemon.log"))
        {
            return Stdio::from(file);
        }
    }
    Stdio::null()
}

fn spawn_embedded_daemon(app: &tauri::AppHandle) -> Option<Child> {
    let (node_path, bundle_path) = resolve_sidecar_paths(app)?;
    let mut cmd = Command::new(&node_path);
    cmd.arg(&bundle_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(open_daemon_log());

    if let Ok(exe) = std::env::current_exe() {
        cmd.env("TELECLOUD_APP_EXE", strip_windows_verbatim_prefix(exe));
    }

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd.spawn().ok()
}

fn stop_embedded_daemon(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<DaemonProcess>() {
        if let Ok(mut guard) = state.0.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn cleanup_virtual_drive_on_exit() {
    for target in ["\\\\localhost@47821\\DavWWWRoot\\TeleCloud", "T:"] {
        let mut cmd = Command::new("net");
        cmd.args(["use", target, "/delete", "/yes"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.output();
    }
}

#[cfg(not(target_os = "windows"))]
fn cleanup_virtual_drive_on_exit() {}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(DaemonProcess(Mutex::new(None)))
        .setup(|app| {
            // Silently start the embedded local TeleCloud WebDAV daemon
            if let Some(child) = spawn_embedded_daemon(app.handle()) {
                if let Some(state) = app.try_state::<DaemonProcess>() {
                    if let Ok(mut guard) = state.0.lock() {
                        *guard = Some(child);
                    }
                }
            }

            let open_item = MenuItem::with_id(app, "open", "TeleCloud'u Aç", true, None::<&str>)?;
            let vdrive_item =
                MenuItem::with_id(app, "vdrive", "Sanal Disk (T:) Kontrolü", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &vdrive_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("TeleCloud — Sınırsız Bulut Disk")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" | "vdrive" => show_main_window(app),
                    "quit" => {
                        cleanup_virtual_drive_on_exit();
                        stop_embedded_daemon(app);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Keep TeleCloud & T: drive running silently in system tray when user closes the window
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building TeleCloud Desktop");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            cleanup_virtual_drive_on_exit();
            stop_embedded_daemon(app_handle);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::strip_windows_verbatim_prefix;
    use std::path::PathBuf;

    #[test]
    fn strips_windows_verbatim_drive_prefix() {
        let input = PathBuf::from(r"\\?\C:\Users\Asus\AppData\Local\TeleCloud\resources\telecloud-daemon.cjs");
        let expected = PathBuf::from(r"C:\Users\Asus\AppData\Local\TeleCloud\resources\telecloud-daemon.cjs");
        assert_eq!(strip_windows_verbatim_prefix(input), expected);
    }

    #[test]
    fn strips_windows_verbatim_unc_prefix() {
        let input = PathBuf::from(r"\\?\UNC\server\share\file.cjs");
        let expected = PathBuf::from(r"\\server\share\file.cjs");
        assert_eq!(strip_windows_verbatim_prefix(input), expected);
    }

    #[test]
    fn leaves_regular_paths_unchanged() {
        let input = PathBuf::from(r"C:\TeleCloud\resources\node.exe");
        assert_eq!(strip_windows_verbatim_prefix(input.clone()), input);
    }
}
