use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TraySessionRequest {
    request_id: String,
    action: String,
    break_mode_id: Option<String>,
}

static TRAY_REQ_SEQ: AtomicU64 = AtomicU64::new(1);

pub fn setup_tray<FOpenStudio, FToggleVis, FToggleCt, FEmergency>(
    app: &AppHandle,
    on_open_studio: FOpenStudio,
    on_toggle_visibility: FToggleVis,
    on_toggle_click_through: FToggleCt,
    on_emergency_exit: FEmergency,
) -> tauri::Result<CheckMenuItem<tauri::Wry>>
where
    FOpenStudio: Fn(&AppHandle) + Send + Sync + Clone + 'static,
    FToggleVis: Fn(&AppHandle) + Send + Sync + Clone + 'static,
    FToggleCt: Fn(&AppHandle) -> bool + Send + Sync + Clone + 'static,
    FEmergency: Fn(&AppHandle) + Send + Sync + Clone + 'static,
{
    let studio_item = MenuItem::with_id(app, "studio", "打开宠物工坊", true, None::<&str>)?;
    let preview_item = MenuItem::with_id(app, "preview", "只看霸屏", true, None::<&str>)?;
    let toggle_item =
        MenuItem::with_id(app, "toggle", "显示 / 隐藏桌宠 (Ctrl+Alt+H)", true, None::<&str>)?;
    let click_through_item =
        CheckMenuItem::with_id(app, "click_through", "桌宠穿透", true, false, None::<&str>)?;
    let exit_break_item =
        MenuItem::with_id(app, "exit_break", "紧急结束休息", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "退出 PawPause", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &studio_item,
            &preview_item,
            &toggle_item,
            &click_through_item,
            &exit_break_item,
            &quit_item,
        ],
    )?;

    let open_studio_left = on_open_studio.clone();
    let click_through_menu_handle = click_through_item.clone();

    let mut tray_builder = TrayIconBuilder::new()
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("PawPause 萌爪歇 — 左键打开工坊，右键菜单");

    if let Some(icon) = app.default_window_icon().cloned() {
        tray_builder = tray_builder.icon(icon);
    }

    tray_builder
        .on_tray_icon_event(move |tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                open_studio_left(tray.app_handle());
            }
        })
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "studio" => on_open_studio(app),
            "preview" => {
                // Section 4.1: Tray only sends a preview request; never expands/shows directly.
                let seq = TRAY_REQ_SEQ.fetch_add(1, Ordering::Relaxed);
                let _ = app.emit_to(
                    "main",
                    "pawpause://session-request",
                    TraySessionRequest {
                        request_id: format!("tray-preview-{seq}"),
                        action: "preview".to_string(),
                        break_mode_id: Some("giant-takeover".to_string()),
                    },
                );
            }
            "toggle" => on_toggle_visibility(app),
            "click_through" => {
                let next_checked = on_toggle_click_through(app);
                let _ = click_through_menu_handle.set_checked(next_checked);
            }
            "exit_break" => on_emergency_exit(app),
            "quit" => {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
                if let Some(w) = app.get_webview_window("studio") {
                    let _ = w.hide();
                }
                app.exit(0);
            }
            _ => {}
        })
        .build(app)?;

    Ok(click_through_item)
}
