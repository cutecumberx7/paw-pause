use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, LogicalSize, Manager, WebviewWindow,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Target logical window size for compact vs. takeover mode.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WindowDimensions {
    pub width: u32,
    pub height: u32,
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
                    width: 960,
                    height: 680,
                }
            }
        }
        _ => WindowDimensions {
            width: 340,
            height: 440,
        },
    }
}

#[tauri::command]
fn set_click_through(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(enabled)
        .map_err(|e| format!("failed to toggle click-through: {e}"))
}

#[tauri::command]
fn set_window_mode(window: WebviewWindow, mode: String) -> Result<(), String> {
    let monitor_logical = window.current_monitor().ok().flatten().map(|m| {
        let scale = m.scale_factor();
        let size = m.size();
        (
            (size.width as f64 / scale).round() as u32,
            (size.height as f64 / scale).round() as u32,
        )
    });

    let dims = compute_window_dimensions(&mode, monitor_logical);
    window
        .set_size(LogicalSize::new(dims.width as f64, dims.height as f64))
        .map_err(|e| format!("failed to resize window: {e}"))?;

    if mode == "takeover" {
        let _ = window.set_ignore_cursor_events(false);
        let _ = window.center();
    }
    Ok(())
}

#[tauri::command]
fn emergency_hide(window: WebviewWindow) -> Result<(), String> {
    let _ = window.set_ignore_cursor_events(false);
    let compact = compute_window_dimensions("compact", None);
    let _ = window.set_size(LogicalSize::new(compact.width as f64, compact.height as f64));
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
            let _ = window.set_focus();
        }
        let _ = app.emit("pawpause://boss-key", ());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
        .setup(|app| {
            // Register global Boss Key: Ctrl+Alt+H
            let boss_shortcut = Shortcut::new(
                Some(Modifiers::CONTROL | Modifiers::ALT),
                Code::KeyH,
            );
            let _ = app.global_shortcut().register(boss_shortcut);

            // System tray with emergency escape controls
            let toggle_item =
                MenuItem::with_id(app, "toggle", "显示 / 隐藏桌宠 (Ctrl+Alt+H)", true, None::<&str>)?;
            let exit_break_item =
                MenuItem::with_id(app, "exit_break", "紧急结束当前休息", true, None::<&str>)?;
            let quit_item =
                MenuItem::with_id(app, "quit", "退出 PawPause", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&toggle_item, &exit_break_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new().menu(&menu).tooltip("PawPause 萌爪歇");
            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            tray_builder
                .on_menu_event(|app, event| match event.id.as_ref() {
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
        assert_eq!(dims, WindowDimensions { width: 340, height: 440 });
    }

    #[test]
    fn takeover_mode_adapts_to_monitor_logical_size() {
        let dims = compute_window_dimensions("takeover", Some((1536, 864)));
        assert_eq!(dims, WindowDimensions { width: 1536, height: 864 });
    }

    #[test]
    fn takeover_mode_enforces_minimum_fallback_dimensions() {
        let dims = compute_window_dimensions("takeover", None);
        assert_eq!(dims, WindowDimensions { width: 960, height: 680 });
    }
}
