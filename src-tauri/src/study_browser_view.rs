use crate::{reading_web_origin, STUDY_BROWSER_WINDOW};
use serde::Serialize;
use serde_json::Value;
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::Duration;
use tauri::webview::{PageLoadEvent, WebviewBuilder};
use tauri::{
    AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Rect, Size, Url,
    Webview, WebviewUrl, WebviewWindowBuilder,
};

const PANE_CHILD: &str = "reader-browser-page";
const WINDOW_CHILD: &str = "study-browser-page";
const STATE_EVENT: &str = "study-browser:state";
const OPEN_EVENT: &str = "study-browser:open";

#[derive(Clone, Debug, Serialize)]
pub(crate) struct ShellTarget {
    pub url: String,
    pub title: String,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct SurfaceLiveState {
    pub url: String,
    pub title: String,
    pub loading: bool,
    pub nav_seq: u64,
}

#[derive(Default)]
pub(crate) struct BrowserRuntimeState {
    pub target: Option<ShellTarget>,
    pub window: SurfaceLiveState,
    pub pane: SurfaceLiveState,
}

#[derive(Default)]
pub(crate) struct ShellState(pub(crate) Mutex<BrowserRuntimeState>);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BrowserStatus {
    pub window_open: bool,
    pub window_visible: bool,
    pub window_ready: bool,
    pub pane_ready: bool,
    pub loading: bool,
    pub nav_seq: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Surface {
    Pane,
    Window,
}

impl Surface {
    fn from_request(caller: &str, requested: &str) -> Result<Self, String> {
        match (caller, requested) {
            ("main", "pane") => Ok(Self::Pane),
            ("main", "window") => Ok(Self::Window),
            (STUDY_BROWSER_WINDOW, "window") => Ok(Self::Window),
            _ => Err("当前窗口无权操作这个学习浏览器".into()),
        }
    }

    fn key(self) -> &'static str {
        match self {
            Self::Pane => "pane",
            Self::Window => "window",
        }
    }

    fn child_label(self) -> &'static str {
        match self {
            Self::Pane => PANE_CHILD,
            Self::Window => WINDOW_CHILD,
        }
    }

    fn host_window(self) -> &'static str {
        match self {
            Self::Pane => "main",
            Self::Window => STUDY_BROWSER_WINDOW,
        }
    }
}

fn can_manage_window(caller: &str) -> bool {
    matches!(caller, "main" | STUDY_BROWSER_WINDOW)
}

#[derive(Clone, Serialize)]
struct StatePayload {
    surface: &'static str,
    url: String,
    loading: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
}

fn update_surface_state(
    app: &AppHandle,
    surface: Surface,
    url: Option<String>,
    loading: Option<bool>,
    title: Option<String>,
    bump_nav: bool,
) {
    let Some(state) = app.try_state::<ShellState>() else {
        return;
    };
    if let Ok(mut guard) = state.0.lock() {
        let slot = match surface {
            Surface::Window => &mut guard.window,
            Surface::Pane => &mut guard.pane,
        };
        if let Some(url) = url {
            if !url.is_empty() {
                slot.url = url;
            }
        }
        if let Some(loading) = loading {
            slot.loading = loading;
        }
        if let Some(title) = title {
            if !title.is_empty() {
                slot.title = title;
            }
        }
        if bump_nav {
            slot.nav_seq = slot.nav_seq.saturating_add(1);
        }
    };
}

pub(crate) fn clear_window_state(app: &AppHandle) {
    if let Some(state) = app.try_state::<ShellState>() {
        if let Ok(mut guard) = state.0.lock() {
            guard.target = None;
            guard.window = SurfaceLiveState::default();
        }
    }
}

/// Destroy the standalone study browser window (if open) and reset its shell state.
pub(crate) fn close_shell(app: &AppHandle) -> bool {
    let closed = if let Some(win) = app.get_window(STUDY_BROWSER_WINDOW) {
        let _ = win.destroy();
        true
    } else {
        false
    };
    clear_window_state(app);
    closed
}

fn emit_state(app: &AppHandle, window: &str, payload: StatePayload) {
    let _ = app.emit_to(
        EventTarget::webview_window(window),
        STATE_EVENT,
        payload,
    );
}

fn parse_public_url(raw: &str) -> Result<Url, String> {
    let target = Url::parse(raw.trim()).map_err(|_| "地址无效".to_string())?;
    if !reading_web_origin(&target) {
        return Err("仅允许打开公开网页地址".into());
    }
    Ok(target)
}

fn shell_page_origin(url: &Url) -> bool {
    matches!(url.scheme(), "tauri" | "http" | "https")
        && matches!(
            url.host_str(),
            Some("localhost") | Some("127.0.0.1") | Some("tauri.localhost")
        )
}

/// Create or reuse the standalone study browser shell window, forwarding `target` to it.
/// When `background` is true, a new window starts hidden and unfocused (without taskbar flash)
/// and an existing window is navigated without stealing focus or popping to the foreground.
pub(crate) fn open_shell(
    app: &AppHandle,
    target: Url,
    title: &str,
    background: bool,
) -> Result<(), String> {
    let payload = ShellTarget {
        url: target.as_str().to_string(),
        title: title.to_string(),
    };
    let state = app.state::<ShellState>();
    if let Ok(mut guard) = state.0.lock() {
        guard.target = Some(payload.clone());
        guard.window.url = payload.url.clone();
        guard.window.loading = true;
        guard.window.nav_seq = guard.window.nav_seq.saturating_add(1);
    }
    // get_window, not get_webview_window: once the child page webview is attached,
    // the window is no longer considered a single-webview WebviewWindow.
    if let Some(win) = app.get_window(STUDY_BROWSER_WINDOW) {
        win.set_title(title).map_err(|e| e.to_string())?;
        let _ = app.emit_to(
            EventTarget::webview_window(STUDY_BROWSER_WINDOW),
            OPEN_EVENT,
            payload,
        );
        if !background {
            let _ = win.set_skip_taskbar(false);
            let _ = win.show();
            win.unminimize().map_err(|e| e.to_string())?;
            win.set_focus().map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    let builder = WebviewWindowBuilder::new(
        app,
        STUDY_BROWSER_WINDOW,
        WebviewUrl::App("index.html?browserShell=1".into()),
    )
    .title(title)
    .inner_size(1120.0, 820.0)
    .visible(!background)
    .focused(!background)
    .skip_taskbar(background)
    .on_navigation(shell_page_origin)
    .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny);
    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

fn ensure_child(caller: &Webview, surface: Surface, target: Url) -> Result<(Webview, bool), String> {
    let app = caller.app_handle().clone();
    if let Some(existing) = app.get_webview(surface.child_label()) {
        return Ok((existing, false));
    }
    let event_window = surface.host_window().to_string();
    let event_surface = surface.key();
    let nav_app = app.clone();
    let nav_window = event_window.clone();
    let load_app = app.clone();
    let load_window = event_window;

    let builder = WebviewBuilder::new(
        surface.child_label(),
        WebviewUrl::External(target),
    )
    .on_navigation(move |url| {
        let allowed = reading_web_origin(url);
        if allowed {
            let next_url = url.as_str().to_string();
            update_surface_state(&nav_app, surface, Some(next_url.clone()), Some(true), None, true);
            emit_state(
                &nav_app,
                &nav_window,
                StatePayload {
                    surface: event_surface,
                    url: next_url,
                    loading: true,
                    title: None,
                },
            );
        }
        allowed
    })
    .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
    .on_page_load(move |webview, payload| {
        let url = payload.url().as_str().to_string();
        let loading = matches!(payload.event(), PageLoadEvent::Started);
        update_surface_state(&load_app, surface, Some(url.clone()), Some(loading), None, false);
        emit_state(
            &load_app,
            &load_window,
            StatePayload {
                surface: event_surface,
                url,
                loading,
                title: None,
            },
        );
        if !loading {
            let title_app = load_app.clone();
            let title_window = load_window.clone();
            let title_webview = webview.clone();
            let _ = webview.eval_with_callback(
                "(function(){try{return String(document.title||'')}catch(e){return ''}})()",
                move |raw| {
                    let title = serde_json::from_str::<Value>(&raw)
                        .ok()
                        .and_then(|value| value.as_str().map(str::to_string))
                        .unwrap_or_default();
                    if title.is_empty() {
                        return;
                    }
                    let url = title_webview
                        .url()
                        .map(|url| url.as_str().to_string())
                        .unwrap_or_default();
                    update_surface_state(
                        &title_app,
                        surface,
                        Some(url.clone()),
                        Some(false),
                        Some(title.clone()),
                        false,
                    );
                    emit_state(
                        &title_app,
                        &title_window,
                        StatePayload {
                            surface: event_surface,
                            url,
                            loading: false,
                            title: Some(title),
                        },
                    );
                },
            );
        }
    });

    let window = caller.window();
    // Give the standalone window child a real desktop viewport upfront so background/hidden
    // searches render responsive pages properly even before layout frames fire.
    let (initial_pos, initial_size) = match surface {
        Surface::Window => (LogicalPosition::new(0.0, 40.0), LogicalSize::new(1120.0, 780.0)),
        Surface::Pane => (LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0)),
    };
    let child = window
        .add_child(builder, initial_pos, initial_size)
        .map_err(|e| e.to_string())?;
    if surface == Surface::Pane {
        let _ = child.hide();
    }
    Ok((child, true))
}

#[tauri::command]
pub(crate) async fn study_browser_open(
    webview: Webview,
    surface: String,
    url: String,
) -> Result<(), String> {
    let surface = Surface::from_request(webview.label(), &surface)?;
    let target = parse_public_url(&url)?;
    update_surface_state(
        webview.app_handle(),
        surface,
        Some(target.as_str().to_string()),
        Some(true),
        None,
        true,
    );
    let (child, created) = ensure_child(&webview, surface, target.clone())?;
    if !created {
        child.navigate(target).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn study_browser_navigate(
    webview: Webview,
    surface: String,
    url: String,
) -> Result<(), String> {
    let surface = Surface::from_request(webview.label(), &surface)?;
    let target = parse_public_url(&url)?;
    let app = webview.app_handle();
    let child = app
        .get_webview(surface.child_label())
        .ok_or_else(|| "浏览器尚未打开".to_string())?;
    update_surface_state(
        app,
        surface,
        Some(target.as_str().to_string()),
        Some(true),
        None,
        true,
    );
    child.navigate(target).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn study_browser_set_bounds(
    webview: Webview,
    surface: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let surface = Surface::from_request(webview.label(), &surface)?;
    if ![x, y, width, height].iter().all(|v| v.is_finite()) {
        return Err("浏览器区域无效".into());
    }
    let Some(child) = webview.app_handle().get_webview(surface.child_label()) else {
        return Ok(());
    };
    let x = x.max(0.0);
    let y = y.max(0.0);
    let width = width.clamp(1.0, 10000.0);
    let height = height.clamp(1.0, 10000.0);
    child
        .set_bounds(Rect {
            position: LogicalPosition::new(x, y).into(),
            size: Size::Logical(LogicalSize::new(width, height)),
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn study_browser_set_visible(
    webview: Webview,
    surface: String,
    visible: bool,
) -> Result<(), String> {
    let surface = Surface::from_request(webview.label(), &surface)?;
    let Some(child) = webview.app_handle().get_webview(surface.child_label()) else {
        return Ok(());
    };
    if visible {
        child.show().map_err(|e| e.to_string())
    } else {
        child.hide().map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub(crate) async fn study_browser_action(
    webview: Webview,
    surface: String,
    action: String,
) -> Result<(), String> {
    let surface = Surface::from_request(webview.label(), &surface)?;
    let child = webview
        .app_handle()
        .get_webview(surface.child_label())
        .ok_or_else(|| "浏览器尚未打开".to_string())?;
    match action.as_str() {
        "back" => child.eval("history.back()").map_err(|e| e.to_string()),
        "forward" => child.eval("history.forward()").map_err(|e| e.to_string()),
        "reload" => {
            update_surface_state(webview.app_handle(), surface, None, Some(true), None, true);
            child.reload().map_err(|e| e.to_string())
        }
        "stop" => {
            update_surface_state(webview.app_handle(), surface, None, Some(false), None, false);
            child.eval("window.stop()").map_err(|e| e.to_string())
        }
        _ => Err("不支持的浏览器操作".into()),
    }
}

#[tauri::command]
pub(crate) async fn study_browser_eval(
    webview: Webview,
    surface: String,
    script: String,
) -> Result<Value, String> {
    let surface = Surface::from_request(webview.label(), &surface)?;
    if script.len() > 32_000 {
        return Err("脚本过长".into());
    }
    let child = webview
        .app_handle()
        .get_webview(surface.child_label())
        .ok_or_else(|| "浏览器尚未打开".to_string())?;
    let (tx, rx) = mpsc::channel::<String>();
    child
        .eval_with_callback(script, move |raw| {
            let _ = tx.send(raw);
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(Duration::from_secs(25)))
        .await
        .map_err(|_| "读取页面超时".to_string())?
        .map_err(|_| "读取页面超时".to_string())
        .map(|raw| {
            serde_json::from_str::<Value>(&raw).unwrap_or(Value::String(raw))
        })
}

#[tauri::command]
pub(crate) fn study_browser_shell_target(webview: Webview) -> Result<Option<ShellTarget>, String> {
    if webview.label() != STUDY_BROWSER_WINDOW {
        return Err("仅学习浏览器窗口可以读取初始地址".into());
    }
    let state = webview.app_handle().state::<ShellState>();
    Ok(state.0.lock().ok().and_then(|guard| guard.target.clone()))
}

#[tauri::command]
pub(crate) fn study_browser_close(webview: Webview) -> Result<bool, String> {
    if !can_manage_window(webview.label()) {
        return Err("当前窗口无权关闭学习浏览器".into());
    }
    Ok(close_shell(webview.app_handle()))
}

#[tauri::command]
pub(crate) fn study_browser_status(webview: Webview) -> Result<BrowserStatus, String> {
    if !can_manage_window(webview.label()) {
        return Err("当前窗口无权读取学习浏览器状态".into());
    }
    let app = webview.app_handle();
    let win = app.get_window(STUDY_BROWSER_WINDOW);
    let window_open = win.is_some();
    let window_visible = win
        .as_ref()
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    let window_ready = app.get_webview(WINDOW_CHILD).is_some();
    let pane_ready = app.get_webview(PANE_CHILD).is_some();
    let state = app.state::<ShellState>();
    let live = state
        .0
        .lock()
        .ok()
        .map(|guard| {
            if window_open || window_ready {
                guard.window.clone()
            } else if pane_ready {
                guard.pane.clone()
            } else {
                SurfaceLiveState::default()
            }
        })
        .unwrap_or_default();
    Ok(BrowserStatus {
        window_open,
        window_visible,
        window_ready,
        pane_ready,
        loading: live.loading,
        nav_seq: live.nav_seq,
        url: (!live.url.is_empty()).then_some(live.url),
        title: (!live.title.is_empty()).then_some(live.title),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn surfaces_are_bound_to_their_owning_window() {
        assert_eq!(Surface::from_request("main", "pane").unwrap().child_label(), PANE_CHILD);
        assert_eq!(Surface::from_request("main", "window").unwrap().child_label(), WINDOW_CHILD);
        assert_eq!(
            Surface::from_request("study-browser", "window").unwrap().child_label(),
            WINDOW_CHILD
        );
        for (caller, surface) in [
            ("study-browser", "pane"),
            ("ice-panel", "pane"),
            ("ice-panel", "window"),
            ("main", "other"),
        ] {
            assert!(Surface::from_request(caller, surface).is_err());
        }
    }

    #[test]
    fn only_main_and_study_browser_can_manage_window() {
        assert!(can_manage_window("main"));
        assert!(can_manage_window("study-browser"));
        assert!(!can_manage_window("ice-panel"));
        assert!(!can_manage_window("ice-pet"));
        assert!(!can_manage_window("other"));
    }

    #[test]
    fn public_urls_only_are_accepted() {
        assert!(parse_public_url("https://www.bilibili.com/video/BV1xx411c7mD").is_ok());
        for bad in [
            "http://127.0.0.1:5191/",
            "http://localhost:5373/",
            "file:///C:/Windows/win.ini",
            "javascript:alert(1)",
            "https://example.com:8443/",
            "",
        ] {
            assert!(parse_public_url(bad).is_err(), "should reject {bad}");
        }
    }

    #[test]
    fn shell_target_serializes_url_and_title() {
        let payload = ShellTarget {
            url: "https://www.bilibili.com/".into(),
            title: "学习浏览器".into(),
        };
        assert_eq!(
            serde_json::to_value(&payload).unwrap(),
            json!({ "url": "https://www.bilibili.com/", "title": "学习浏览器" })
        );
    }

    #[test]
    fn browser_status_serializes_camel_case() {
        let status = BrowserStatus {
            window_open: true,
            window_visible: false,
            window_ready: true,
            pane_ready: false,
            loading: false,
            nav_seq: 3,
            url: Some("https://cn.bing.com/search?q=math".into()),
            title: Some("Bing".into()),
        };
        assert_eq!(
            serde_json::to_value(&status).unwrap(),
            json!({
                "windowOpen": true,
                "windowVisible": false,
                "windowReady": true,
                "paneReady": false,
                "loading": false,
                "navSeq": 3,
                "url": "https://cn.bing.com/search?q=math",
                "title": "Bing"
            })
        );
    }
}
