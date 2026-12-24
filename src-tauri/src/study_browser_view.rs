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

#[derive(Default)]
pub(crate) struct ShellState(pub(crate) Mutex<Option<ShellTarget>>);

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

#[derive(Clone, Serialize)]
struct StatePayload {
    surface: &'static str,
    url: String,
    loading: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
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

/// Create or focus the standalone study browser shell window, forwarding `target` to it.
pub(crate) fn open_shell(app: &AppHandle, target: Url, title: &str) -> Result<(), String> {
    let payload = ShellTarget {
        url: target.as_str().to_string(),
        title: title.to_string(),
    };
    let state = app.state::<ShellState>();
    if let Ok(mut slot) = state.0.lock() {
        *slot = Some(payload.clone());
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
        win.unminimize().map_err(|e| e.to_string())?;
        return win.set_focus().map_err(|e| e.to_string());
    }
    WebviewWindowBuilder::new(
        app,
        STUDY_BROWSER_WINDOW,
        WebviewUrl::App("index.html?browserShell=1".into()),
    )
    .title(title)
    .inner_size(1120.0, 820.0)
    .on_navigation(shell_page_origin)
    .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
    .build()
    .map_err(|e| e.to_string())?;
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
            emit_state(
                &nav_app,
                &nav_window,
                StatePayload {
                    surface: event_surface,
                    url: url.as_str().to_string(),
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
    let child = window
        .add_child(
            builder,
            LogicalPosition::new(0.0, 0.0),
            LogicalSize::new(1.0, 1.0),
        )
        .map_err(|e| e.to_string())?;
    let _ = child.hide();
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
        "reload" => child.reload().map_err(|e| e.to_string()),
        "stop" => child.eval("window.stop()").map_err(|e| e.to_string()),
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
    Ok(state.0.lock().ok().and_then(|slot| slot.clone()))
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
}