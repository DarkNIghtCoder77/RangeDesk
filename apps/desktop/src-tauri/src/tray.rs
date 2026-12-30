use super::*;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
pub fn status(app: &AppHandle, engine: &Engine) {
    if let Some(tray) = app.tray_by_id("downloads") {
        let (active, speed) = engine.background_status();
        let text = if active == 0 {
            "RangeDesk · Show downloads".to_owned()
        } else {
            format!(
                "RangeDesk · {active} active or queued · {:.2} MiB/s",
                speed as f64 / 1048576.0
            )
        };
        let _ = tray.set_tooltip(Some(text));
    }
}
pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "show", "Show downloads", true, None::<&str>)?;
    let quit = MenuItem::with_id(
        app,
        "quit",
        "Exit and checkpoint downloads",
        true,
        None::<&str>,
    )?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    TrayIconBuilder::with_id("downloads")
        .icon(app.default_window_icon().unwrap().clone())
        .tooltip(app.package_info().name.clone())
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show(app),
            "quit" => app.exit(0),
            _ => (),
        })
        .on_tray_icon_event(|t, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                show(t.app_handle())
            }
        })
        .build(app)?;
    Ok(())
}
