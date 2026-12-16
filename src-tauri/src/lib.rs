use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, State,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Target logical window size for compact vs. takeover mode.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WindowDimensions {
    pub width: u32,
    pub height: u32,
}

/// Persistent runtime state for restoring the pet's exact position after takeover.
pub struct PetRuntimeState {
    pub saved_position: Mutex<Option<PhysicalPosition<i32>>>,
    pub is_takeover: Mutex<bool>,
}

impl Default for PetRuntimeState {
    fn default() -> Self {
        Self {
            saved_position: Mutex::new(None),
            is_takeover: Mutex::new(false),
        }
    }
}

/// Computes target window dimensions given a mode string and optional monitor logical size.
pub fn compute_window_dimensions(
    mode: &str,
    monitor_size: Option<(u32, u32)>,
) -> WindowDimensions {
    match mode {
        "takeover" => {
            if let Some((mw, mh)) = monitor_size {
                WindowDimensions {
                    width: mw.max(640),
                    height: mh.max(480),
                }
            } else {
                WindowDimensions {
                    width: 1080,
                    height: 720,
                }
            }
        }
        _ => WindowDimensions {
            width: 260,
            height: 295,
        },
    }
}

/// Places the compact pet window comfortably in the bottom-right corner on first launch.
fn position_pet_bottom_right(window: &WebviewWindow) {
    if let Ok(Some(monitor)) = window.current_monitor() {
        let scale = monitor.scale_factor();
        let m_pos = monitor.position();
        let m_size = monitor.size();
        let logical_w = m_size.width as f64 / scale;
        let logical_h = m_size.height as f64 / scale;
        let origin_x = m_pos.x as f64 / scale;
        let origin_y = m_pos.y as f64 / scale;

        let compact = compute_window_dimensions("compact", None);
        let target_x = origin_x + (logical_w - compact.width as f64 - 48.0).max(16.0);
        let target_y = origin_y + (logical_h - compact.height as f64 - 64.0).max(16.0);
        let _ = window.set_position(LogicalPosition::new(target_x, target_y));
    }
}

/// Shows the pre-created Studio window (instant, zero WebView2 COM deadlock on Windows).
/// Falls back to async-safe creation if somehow missing.
fn show_studio_window(app: &AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("studio") {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    WebviewWindowBuilder::new(app, "studio", WebviewUrl::App("studio.html".into()))
        .title("PawPause 萌爪歇 · 宠物工坊与设置")
        .inner_size(1060.0, 720.0)
        .min_inner_size(820.0, 580.0)
        .resizable(true)
        .decorations(true)
        .center()
        .build()
        .map_err(|e| format!("failed to open studio window: {e}"))?;

    Ok(())
}

/// Async command avoids blocking Windows WebView2 main STA thread.
#[tauri::command]
async fn open_studio_window(app: AppHandle) -> Result<(), String> {
    show_studio_window(&app)
}

#[tauri::command]
fn notify_state_sync(app: AppHandle, reason: String) -> Result<(), String> {
    app.emit("pawpause://state-sync", reason)
        .map_err(|e| format!("failed to emit state sync: {e}"))
}

#[tauri::command]
fn request_break_preview(app: AppHandle, mode_id: Option<String>) -> Result<(), String> {
    if let Some(pet_win) = app.get_webview_window("main") {
        let _ = pet_win.show();
    }
    app.emit(
        "pawpause://trigger-break-preview",
        mode_id.unwrap_or_default(),
    )
    .map_err(|e| format!("failed to emit break preview: {e}"))
}

#[tauri::command]
fn set_click_through(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(enabled)
        .map_err(|e| format!("failed to toggle click-through: {e}"))
}

#[tauri::command]
fn set_window_mode(
    window: WebviewWindow,
    state: State<'_, PetRuntimeState>,
    mode: String,
) -> Result<(), String> {
    let mut is_takeover_guard = state
        .is_takeover
        .lock()
        .map_err(|_| "runtime state lock poisoned".to_string())?;

    if mode == "takeover" {
        if !*is_takeover_guard {
            if let Ok(pos) = window.outer_position() {
                if let Ok(mut saved) = state.saved_position.lock() {
                    *saved = Some(pos);
                }
            }
        }
        *is_takeover_guard = true;

        let monitor_info = window.current_monitor().ok().flatten().map(|m| {
            let scale = m.scale_factor();
            let pos = m.position();
            let size = m.size();
            (
                (pos.x as f64 / scale).round(),
                (pos.y as f64 / scale).round(),
                (size.width as f64 / scale).round() as u32,
                (size.height as f64 / scale).round() as u32,
            )
        });

        let dims = compute_window_dimensions(
            "takeover",
            monitor_info.map(|(_, _, w, h)| (w, h)),
        );
        let _ = window.set_ignore_cursor_events(false);
        let _ = window.set_always_on_top(true);
        window
            .set_size(LogicalSize::new(dims.width as f64, dims.height as f64))
            .map_err(|e| format!("failed to resize takeover window: {e}"))?;

        if let Some((ox, oy, _, _)) = monitor_info {
            let _ = window.set_position(LogicalPosition::new(ox, oy));
        } else {
            let _ = window.center();
        }
        let _ = window.show();
    } else {
        let was_takeover = *is_takeover_guard;
        *is_takeover_guard = false;

        let compact = compute_window_dimensions("compact", None);
        window
            .set_size(LogicalSize::new(compact.width as f64, compact.height as f64))
            .map_err(|e| format!("failed to restore compact window: {e}"))?;

        if was_takeover {
            if let Ok(mut saved) = state.saved_position.lock() {
                if let Some(pos) = saved.take() {
                    let _ = window.set_position(pos);
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn emergency_hide(
    window: WebviewWindow,
    state: State<'_, PetRuntimeState>,
) -> Result<(), String> {
    let _ = window.set_ignore_cursor_events(false);
    if let Ok(mut takeover) = state.is_takeover.lock() {
        *takeover = false;
    }
    let compact = compute_window_dimensions("compact", None);
    let _ = window.set_size(LogicalSize::new(compact.width as f64, compact.height as f64));
    if let Ok(mut saved) = state.saved_position.lock() {
        if let Some(pos) = saved.take() {
            let _ = window.set_position(pos);
        }
    }
    window
        .hide()
        .map_err(|e| format!("failed to hide window: {e}"))
}

fn toggle_boss_key(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let is_visible = window.is_visible().unwrap_or(true);
        if is_visible {
            let _ = window.hide();
        } else {
            let _ = window.show();
        }
        let _ = app.emit("pawpause://boss-key", ());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(PetRuntimeState::default())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        let boss = Shortcut::new(
                            Some(Modifiers::CONTROL | Modifiers::ALT),
                            Code::KeyH,
                        );
                        if shortcut == &boss {
                            toggle_boss_key(app);
                        }
                    }
                })
                .build(),
        )
        .on_window_event(|window, event| {
            // Hide studio window on close instead of destroying it, keeping reopen instant & deadlock-free
            if window.label() == "studio" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            // Place desktop pet comfortably near bottom-right on startup
            if let Some(pet_win) = app.get_webview_window("main") {
                position_pet_bottom_right(&pet_win);
            }

            // Register global Boss Key: Ctrl+Alt+H
            let boss_shortcut = Shortcut::new(
                Some(Modifiers::CONTROL | Modifiers::ALT),
                Code::KeyH,
            );
            let _ = app.global_shortcut().register(boss_shortcut);

            // System tray with full pet controls & emergency escape
            let studio_item =
                MenuItem::with_id(app, "studio", "打开宠物工坊 / AI 抠图", true, None::<&str>)?;
            let preview_m1_item =
                MenuItem::with_id(app, "preview_m1", "试玩模式 1：巨宠霸屏", true, None::<&str>)?;
            let preview_m2_item =
                MenuItem::with_id(app, "preview_m2", "试玩模式 2：捣蛋抢鼠标", true, None::<&str>)?;
            let toggle_item =
                MenuItem::with_id(app, "toggle", "显示 / 隐藏桌宠 (Ctrl+Alt+H)", true, None::<&str>)?;
            let exit_break_item =
                MenuItem::with_id(app, "exit_break", "紧急结束当前休息", true, None::<&str>)?;
            let quit_item =
                MenuItem::with_id(app, "quit", "退出 PawPause", true, None::<&str>)?;
            let menu = Menu::with_items(
                app,
                &[
                    &studio_item,
                    &preview_m1_item,
                    &preview_m2_item,
                    &toggle_item,
                    &exit_break_item,
                    &quit_item,
                ],
            )?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("PawPause 萌爪歇 — 左键打开工坊，右键菜单");
            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            tray_builder
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let _ = show_studio_window(tray.app_handle());
                    }
                })
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "studio" => {
                        let _ = show_studio_window(app);
                    }
                    "preview_m1" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                        }
                        let _ = app.emit("pawpause://trigger-break-preview", "giant-takeover");
                    }
                    "preview_m2" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                        }
                        let _ = app.emit("pawpause://trigger-break-preview", "mischief-grab");
                    }
                    "toggle" => toggle_boss_key(app),
                    "exit_break" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let compact = compute_window_dimensions("compact", None);
                            let _ = win.set_size(LogicalSize::new(
                                compact.width as f64,
                                compact.height as f64,
                            ));
                            let _ = win.show();
                        }
                        let _ = app.emit("pawpause://emergency-exit-break", ());
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_studio_window,
            notify_state_sync,
            request_break_preview,
            set_click_through,
            set_window_mode,
            emergency_hide
        ])
        .run(tauri::generate_context!())
        .expect("error while running PawPause");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compact_mode_uses_fixed_pet_box() {
        let dims = compute_window_dimensions("compact", Some((1920, 1080)));
        assert_eq!(dims, WindowDimensions { width: 260, height: 295 });
    }

    #[test]
    fn takeover_mode_adapts_to_monitor_logical_size() {
        let dims = compute_window_dimensions("takeover", Some((1536, 864)));
        assert_eq!(dims, WindowDimensions { width: 1536, height: 864 });
    }

    #[test]
    fn takeover_mode_enforces_minimum_fallback_dimensions() {
        let dims = compute_window_dimensions("takeover", None);
        assert_eq!(dims, WindowDimensions { width: 1080, height: 720 });
    }
}
