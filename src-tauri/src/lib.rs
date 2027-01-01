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

fn resolve_sidecar_paths(app: &tauri::AppHandle) -> Option<(PathBuf, PathBuf)> {
    let node_name = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("resources"));
        candidates.push(res_dir);
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("resources"));
        candidates.push(cwd.join("src-tauri").join("resources"));
    }

    for dir in candidates {
        let node_path = dir.join(node_name);
        let bundle_path = dir.join("telecloud-daemon.cjs");
        if node_path.is_file() && bundle_path.is_file() {
            return Some((node_path, bundle_path));
        }
    }
    None
}

fn spawn_embedded_daemon(app: &tauri::AppHandle) -> Option<Child> {
    let (node_path, bundle_path) = resolve_sidecar_paths(app)?;
    let mut cmd = Command::new(&node_path);
    cmd.arg(&bundle_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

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
