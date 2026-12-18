mod tray;
mod window_state;

use serde::Serialize;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use std::time::{Duration, Instant};
use tauri::{
    menu::CheckMenuItem, AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize,
    State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use window_state::{
    MainWindowOps, MonitorWorkArea, PhysicalRect, ShellStateSnapshot, WindowCoordinator,
    WindowMode, WindowModeRequest,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StudioVisibilityPayload {
    studio_visible: bool,
}

pub struct AppRuntime {
    pub started_at: Instant,
    pub coordinator: WindowCoordinator,
    pub shortcut_held: AtomicBool,
    pub click_through_menu: Mutex<Option<CheckMenuItem<tauri::Wry>>>,
}

impl Default for AppRuntime {
    fn default() -> Self {
        Self {
            started_at: Instant::now(),
            coordinator: WindowCoordinator::default(),
            shortcut_held: AtomicBool::new(false),
            click_through_menu: Mutex::new(None),
        }
    }
}

impl AppRuntime {
    pub fn now_ms(&self) -> u64 {
        self.started_at.elapsed().as_millis() as u64
    }
}

struct TauriMainWindowOps<'a> {
    app: &'a AppHandle,
    main: WebviewWindow,
}

impl<'a> MainWindowOps for TauriMainWindowOps<'a> {
    fn outer_rect(&self) -> Result<PhysicalRect, String> {
        let pos = self
            .main
            .outer_position()
            .map_err(|e| format!("outer_position failed: {e}"))?;
        let size = self
            .main
            .outer_size()
            .map_err(|e| format!("outer_size failed: {e}"))?;
        Ok(PhysicalRect {
            x: pos.x,
            y: pos.y,
            width: size.width,
            height: size.height,
        })
    }

    fn set_physical_rect(&self, rect: PhysicalRect) -> Result<(), String> {
        self.main
            .set_size(PhysicalSize::new(rect.width, rect.height))
            .map_err(|e| format!("set_size failed: {e}"))?;
        self.main
            .set_position(PhysicalPosition::new(rect.x, rect.y))
            .map_err(|e| format!("set_position failed: {e}"))?;
        Ok(())
    }

    fn set_ignore_cursor_events(&self, ignore: bool) -> Result<(), String> {
        self.main
            .set_ignore_cursor_events(ignore)
            .map_err(|e| format!("set_ignore_cursor_events failed: {e}"))
    }

    fn set_always_on_top(&self, on_top: bool) -> Result<(), String> {
        self.main
            .set_always_on_top(on_top)
            .map_err(|e| format!("set_always_on_top failed: {e}"))
    }

    fn show_main(&self) -> Result<(), String> {
        // Never calls set_focus so user typing/IME is never interrupted (Section 7.1).
        self.main
            .show()
            .map_err(|e| format!("show main failed: {e}"))
    }

    fn hide_main(&self) -> Result<(), String> {
        self.main
            .hide()
            .map_err(|e| format!("hide main failed: {e}"))
    }

    fn hide_studio(&self) -> Result<(), String> {
        hide_studio_internal(self.app);
        Ok(())
    }
}

fn monitor_to_work_area(monitor: &Monitor) -> MonitorWorkArea {
    let area = monitor.work_area();
    MonitorWorkArea {
        origin_x: area.position.x,
        origin_y: area.position.y,
        width: area.size.width,
        height: area.size.height,
        scale_factor: monitor.scale_factor(),
    }
}

/// Resolves target monitor work area in priority order (Section 7.2.1):
/// 1. Monitor containing pointer cursor
/// 2. Main window's current monitor
/// 3. Primary monitor
fn resolve_target_work_area(app: &AppHandle, main: &WebviewWindow) -> MonitorWorkArea {
    if let Ok(cursor) = app.cursor_position() {
        if let Ok(Some(m)) = app.monitor_from_point(cursor.x, cursor.y) {
            return monitor_to_work_area(&m);
        }
    }
    if let Ok(Some(m)) = main.current_monitor() {
        return monitor_to_work_area(&m);
    }
    if let Ok(Some(m)) = app.primary_monitor() {
        return monitor_to_work_area(&m);
    }
    MonitorWorkArea {
        origin_x: 0,
        origin_y: 0,
        width: 1280,
        height: 720,
        scale_factor: 1.0,
    }
}

fn emit_shell_state(app: &AppHandle, snapshot: &ShellStateSnapshot) {
    let _ = app.emit_to("main", "pawpause://shell-state", snapshot);
}

fn emit_studio_visibility(app: &AppHandle, visible: bool) {
    let _ = app.emit_to(
        "studio",
        "pawpause://studio-visibility",
        StudioVisibilityPayload {
            studio_visible: visible,
        },
    );
}

fn sync_click_through_menu(app: &AppHandle, enabled: bool) {
    let runtime = app.state::<AppRuntime>();
    if let Ok(guard) = runtime.click_through_menu.lock() {
        if let Some(item) = guard.as_ref() {
            let _ = item.set_checked(enabled);
        }
    };
}

fn hide_studio_internal(app: &AppHandle) {
    if let Some(studio) = app.get_webview_window("studio") {
        let _ = studio.hide();
        emit_studio_visibility(app, false);
    }
}

fn show_studio_internal(app: &AppHandle) -> Result<(), String> {
    // Section 7.1: If main pet window was hidden, restore compact main window first.
    let runtime = app.state::<AppRuntime>();
    if !runtime.coordinator.is_visible() {
        if let Some(main) = app.get_webview_window("main") {
            let wa = resolve_target_work_area(app, &main);
            let ops = TauriMainWindowOps { app, main };
            if let Ok(snap) = runtime.coordinator.set_visibility(
                &ops,
                true,
                runtime.now_ms(),
                Some(wa),
                "open_studio_restore",
            ) {
                emit_shell_state(app, &snap);
            }
        }
    }

    if let Some(existing) = app.get_webview_window("studio") {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        emit_studio_visibility(app, true);
        return Ok(());
    }

    // Fallback builder matches tauri.conf.json including disable_drag_drop_handler (Section 7.1)
    let created = WebviewWindowBuilder::new(app, "studio", WebviewUrl::App("studio.html".into()))
        .title("PawPause 萌爪歇 · 宠物工坊与设置")
        .inner_size(1060.0, 720.0)
        .min_inner_size(820.0, 580.0)
        .resizable(true)
        .decorations(true)
        .disable_drag_drop_handler()
        .center()
        .build()
        .map_err(|e| format!("failed to open studio window: {e}"))?;
    let _ = created.set_focus();
    emit_studio_visibility(app, true);
    Ok(())
}

fn toggle_visibility_internal(app: &AppHandle, reason: &str) {
    let runtime = app.state::<AppRuntime>();
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    let target_visible = !runtime.coordinator.is_visible();
    let wa = resolve_target_work_area(app, &main);
    let ops = TauriMainWindowOps { app, main };
    if let Ok(snap) =
        runtime
            .coordinator
            .set_visibility(&ops, target_visible, runtime.now_ms(), Some(wa), reason)
    {
        emit_shell_state(app, &snap);
    }
}

fn emergency_exit_internal(app: &AppHandle, reason: &str) {
    let runtime = app.state::<AppRuntime>();
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    let wa = resolve_target_work_area(app, &main);
    let ops = TauriMainWindowOps { app, main };
    if let Ok(snap) =
        runtime
            .coordinator
            .emergency_exit(&ops, runtime.now_ms(), Some(wa), reason)
    {
        sync_click_through_menu(app, snap.click_through);
        emit_shell_state(app, &snap);
    }
}

fn spawn_takeover_watchdog(app: AppHandle, run_id: u64, entry_id: u64, timeout_ms: u64) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(timeout_ms));
        let runtime = app.state::<AppRuntime>();
        let Some(main) = app.get_webview_window("main") else {
            return;
        };
        let wa = resolve_target_work_area(&app, &main);
        let ops = TauriMainWindowOps { app: &app, main };
        if let Ok(Some(snap)) = runtime.coordinator.restore_compact(
            &ops,
            runtime.now_ms(),
            Some((run_id, entry_id)),
            Some(wa),
            None,
            true,
            "watchdog_timeout",
        ) {
            sync_click_through_menu(&app, snap.click_through);
            emit_shell_state(&app, &snap);
        }
    });
}

#[tauri::command]
fn get_shell_state(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
) -> Result<ShellStateSnapshot, String> {
    let main = app
        .get_webview_window("main")
        .ok_or_else(|| "main window not found".to_string())?;
    let wa = resolve_target_work_area(&app, &main);
    let ops = TauriMainWindowOps { app: &app, main };
    let rect = ops.outer_rect().ok();
    Ok(runtime
        .coordinator
        .snapshot(runtime.now_ms(), Some(wa), rect, "query"))
}

#[tauri::command]
fn reveal_main_window(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
) -> Result<ShellStateSnapshot, String> {
    let main = app
        .get_webview_window("main")
        .ok_or_else(|| "main window not found".to_string())?;
    let wa = resolve_target_work_area(&app, &main);
    let ops = TauriMainWindowOps { app: &app, main };
    let snap = runtime
        .coordinator
        .reveal_initial(&ops, runtime.now_ms(), wa)?;
    emit_shell_state(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn set_window_mode(
    window: WebviewWindow,
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
    request: WindowModeRequest,
) -> Result<ShellStateSnapshot, String> {
    // Section 4.1: Only `main` window may request takeover expansion.
    if request.mode == WindowMode::Takeover && window.label() != "main" {
        return Err("forbidden: only main window may enter takeover".to_string());
    }

    let main = app
        .get_webview_window("main")
        .ok_or_else(|| "main window not found".to_string())?;
    let compact_scale = main
        .current_monitor()
        .ok()
        .flatten()
        .map(|m| m.scale_factor())
        .unwrap_or(1.0);
    let wa = resolve_target_work_area(&app, &main);
    let ops = TauriMainWindowOps { app: &app, main };

    match request.mode {
        WindowMode::Takeover => {
            let (snap, wd) = runtime.coordinator.enter_takeover(
                &ops,
                &request,
                runtime.now_ms(),
                wa,
                compact_scale,
            )?;
            spawn_takeover_watchdog(app.clone(), wd.run_id, wd.entry_id, wd.timeout_ms);
            Ok(snap)
        }
        WindowMode::Compact => {
            let snap = runtime
                .coordinator
                .restore_compact(
                    &ops,
                    runtime.now_ms(),
                    None,
                    Some(wa),
                    None,
                    false,
                    "mode:compact",
                )?
                .unwrap_or_else(|| {
                    runtime
                        .coordinator
                        .snapshot(runtime.now_ms(), Some(wa), None, "mode:compact")
                });
            sync_click_through_menu(&app, snap.click_through);
            Ok(snap)
        }
    }
}

#[tauri::command]
fn set_click_through(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
    enabled: bool,
) -> Result<ShellStateSnapshot, String> {
    let main = app
        .get_webview_window("main")
        .ok_or_else(|| "main window not found".to_string())?;
    let wa = resolve_target_work_area(&app, &main);
    let ops = TauriMainWindowOps { app: &app, main };
    let snap = runtime
        .coordinator
        .set_click_through(&ops, enabled, runtime.now_ms(), Some(wa))?;
    sync_click_through_menu(&app, snap.click_through);
    emit_shell_state(&app, &snap);
    Ok(snap)
}

#[tauri::command]
fn set_visibility(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
    visible: bool,
    reason: Option<String>,
) -> Result<ShellStateSnapshot, String> {
    let main = app
        .get_webview_window("main")
        .ok_or_else(|| "main window not found".to_string())?;
    let wa = resolve_target_work_area(&app, &main);
    let ops = TauriMainWindowOps { app: &app, main };
    let snap = runtime.coordinator.set_visibility(
        &ops,
        visible,
        runtime.now_ms(),
        Some(wa),
        reason.as_deref().unwrap_or("command"),
    )?;
    emit_shell_state(&app, &snap);
    Ok(snap)
}

#[tauri::command]
async fn open_studio_window(app: AppHandle) -> Result<(), String> {
    show_studio_internal(&app)
}

#[tauri::command]
async fn hide_studio_window(app: AppHandle) -> Result<(), String> {
    hide_studio_internal(&app);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppRuntime::default())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    let boss = Shortcut::new(
                        Some(Modifiers::CONTROL | Modifiers::ALT),
                        Code::KeyH,
                    );
                    if shortcut != &boss {
                        return;
                    }
                    let runtime = app.state::<AppRuntime>();
                    match event.state() {
                        ShortcutState::Pressed => {
                            // Edge-triggered only: ignore auto-repeat until released (Section 7.1)
                            if !runtime.shortcut_held.swap(true, Ordering::SeqCst) {
                                toggle_visibility_internal(app, "boss_key");
                            }
                        }
                        ShortcutState::Released => {
                            runtime.shortcut_held.store(false, Ordering::SeqCst);
                        }
                    }
                })
                .build(),
        )
        .on_window_event(|window, event| {
            if window.label() == "studio" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                    emit_studio_visibility(window.app_handle(), false);
                }
            }
        })
        .setup(|app| {
            // Register global Boss Key: Ctrl+Alt+H; report failure without breaking tray (Section 7.1)
            let boss_shortcut = Shortcut::new(
                Some(Modifiers::CONTROL | Modifiers::ALT),
                Code::KeyH,
            );
            let shortcut_ok = app.global_shortcut().register(boss_shortcut).is_ok();
            app.state::<AppRuntime>()
                .coordinator
                .set_shortcut_available(shortcut_ok);

            let ct_item = tray::setup_tray(
                app.handle(),
                |app_handle| {
                    let _ = show_studio_internal(app_handle);
                },
                |app_handle| {
                    toggle_visibility_internal(app_handle, "tray_toggle");
                },
                |app_handle| {
                    let runtime = app_handle.state::<AppRuntime>();
                    let next = !runtime.coordinator.is_click_through();
                    if let Some(main) = app_handle.get_webview_window("main") {
                        let wa = resolve_target_work_area(app_handle, &main);
                        let ops = TauriMainWindowOps {
                            app: app_handle,
                            main,
                        };
                        if let Ok(snap) = runtime.coordinator.set_click_through(
                            &ops,
                            next,
                            runtime.now_ms(),
                            Some(wa),
                        ) {
                            emit_shell_state(app_handle, &snap);
                            return snap.click_through;
                        }
                    }
                    runtime.coordinator.is_click_through()
                },
                |app_handle| {
                    emergency_exit_internal(app_handle, "tray_emergency");
                },
            )?;

            if let Ok(mut guard) = app.state::<AppRuntime>().click_through_menu.lock() {
                *guard = Some(ct_item);
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_shell_state,
            reveal_main_window,
            set_window_mode,
            set_click_through,
            set_visibility,
            open_studio_window,
            hide_studio_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running PawPause");
}
