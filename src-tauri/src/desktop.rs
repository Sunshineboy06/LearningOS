use crate::{hfut_helper, study_browser, study_browser_view};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, DragDropEvent, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager,
    PhysicalPosition, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const DEFAULT_DATA_PORT: u16 = 5181;
const DEFAULT_GATEWAY_PORT: u16 = 5180;
// Beta builds run alongside the stable install without sharing ports, data or config.
const BETA_DATA_PORT: u16 = 5191;
const BETA_GATEWAY_PORT: u16 = 5190;
const DEV_IDENTIFIER: &str = "com.learningos.desktop.dev";
const BETA_IDENTIFIER: &str = "com.learningos.desktop.beta";
// Keep in sync with MAX_IMPORT_BYTES in src/lib/import/limits.ts.
const MAX_DROPPED_FILE_BYTES: u64 = 200 * 1024 * 1024;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopConfig {
    pub data_port: u16,
    pub gateway_port: u16,
    pub token: String,
    pub data_dir: String,
    pub shortcut_registered: bool,
}

struct Sidecars {
    data_child: Option<Child>,
    gateway_child: Option<Child>,
    #[cfg(windows)]
    _job: Option<win::JobObject>,
}

struct DesktopState {
    config: DesktopConfig,
    dropped_paths: Mutex<HashSet<PathBuf>>,
    sidecars: Mutex<Sidecars>,
}

const PET_WINDOW: &str = "ice-pet";
const PANEL_WINDOW: &str = "ice-panel";
const PET_WIDTH: f64 = 164.0;
const PET_HEIGHT: f64 = 224.0;
const PET_SCALE_MIN: f64 = 0.5;
const PET_SCALE_MAX: f64 = 2.0;
const PET_SCALE_DEFAULT: f64 = 1.0;
const PANEL_WIDTH: f64 = 420.0;
const PANEL_HEIGHT: f64 = 660.0;
const PANEL_MIN_WIDTH: f64 = 320.0;
const PANEL_MIN_HEIGHT: f64 = 420.0;
const PANEL_MAX_WIDTH: f64 = 720.0;
const PANEL_MAX_HEIGHT: f64 = 1080.0;

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct IceDeskPrefs {
    hidden: bool,
    pet_x: Option<f64>,
    pet_y: Option<f64>,
    pet_scale: Option<f64>,
    panel_width: Option<f64>,
    panel_height: Option<f64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct IceDeskStateView {
    hidden: bool,
    pet_x: Option<f64>,
    pet_y: Option<f64>,
    pet_scale: f64,
    pet_window_scale: f64,
    pet_anchor_offset_x: f64,
    pet_anchor_offset_y: f64,
    panel_open: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct PetScaleBounds {
    target_x: f64,
    target_y: f64,
    new_w: f64,
    new_h: f64,
    anchor_offset_x: f64,
    anchor_offset_y: f64,
    logical_pet_x: f64,
    logical_pet_y: f64,
}

fn compute_pet_scale_bounds(
    cur_x: f64,
    cur_y: f64,
    cur_w: f64,
    cur_h: f64,
    prev_offset_x: f64,
    prev_offset_y: f64,
    next_scale: f64,
    window_scale: f64,
    monitor_bounds: Option<(f64, f64, f64, f64)>,
) -> PetScaleBounds {
    let next = next_scale.clamp(PET_SCALE_MIN, PET_SCALE_MAX);
    let win_scale = window_scale.clamp(next, PET_SCALE_MAX);
    let anchor_r = cur_x + cur_w - prev_offset_x;
    let anchor_b = cur_y + cur_h - prev_offset_y;
    let new_w = PET_WIDTH * win_scale;
    let new_h = PET_HEIGHT * win_scale;
    let mut target_x = anchor_r - new_w;
    let mut target_y = anchor_b - new_h;
    if let Some((left, top, width, height)) = monitor_bounds {
        let max_x = (left + width - new_w - 8.0).max(left);
        let max_y = (top + height - new_h - 8.0).max(top);
        target_x = target_x.clamp(left, max_x);
        target_y = target_y.clamp(top, max_y);
    }
    let pet_w = PET_WIDTH * next;
    let pet_h = PET_HEIGHT * next;
    let settled = (win_scale - next).abs() < 1e-4;
    let (anchor_offset_x, anchor_offset_y) = if settled {
        (0.0, 0.0)
    } else {
        let max_pad_x = (new_w - pet_w).max(0.0);
        let max_pad_y = (new_h - pet_h).max(0.0);
        (
            ((target_x + new_w) - anchor_r).clamp(0.0, max_pad_x),
            ((target_y + new_h) - anchor_b).clamp(0.0, max_pad_y),
        )
    };
    let logical_pet_x = if settled {
        target_x
    } else {
        target_x + new_w - anchor_offset_x - pet_w
    };
    let logical_pet_y = if settled {
        target_y
    } else {
        target_y + new_h - anchor_offset_y - pet_h
    };
    PetScaleBounds {
        target_x,
        target_y,
        new_w,
        new_h,
        anchor_offset_x,
        anchor_offset_y,
        logical_pet_x,
        logical_pet_y,
    }
}

fn normalized_pet_scale(prefs: &IceDeskPrefs) -> f64 {
    prefs
        .pet_scale
        .filter(|scale| scale.is_finite())
        .map(|scale| scale.clamp(PET_SCALE_MIN, PET_SCALE_MAX))
        .unwrap_or(PET_SCALE_DEFAULT)
}

fn pet_logical_size(prefs: &IceDeskPrefs) -> (f64, f64) {
    let scale = normalized_pet_scale(prefs);
    (PET_WIDTH * scale, PET_HEIGHT * scale)
}

fn panel_logical_size(prefs: &IceDeskPrefs) -> (f64, f64) {
    let width = prefs
        .panel_width
        .filter(|v| v.is_finite())
        .map(|v| v.clamp(PANEL_MIN_WIDTH, PANEL_MAX_WIDTH))
        .unwrap_or(PANEL_WIDTH);
    let height = prefs
        .panel_height
        .filter(|v| v.is_finite())
        .map(|v| v.clamp(PANEL_MIN_HEIGHT, PANEL_MAX_HEIGHT))
        .unwrap_or(PANEL_HEIGHT);
    (width, height)
}

fn desk_state_view(app: &AppHandle, state: &IceDeskState, prefs: &IceDeskPrefs) -> IceDeskStateView {
    let panel_open = app
        .get_webview_window(PANEL_WINDOW)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    let pet_scale = normalized_pet_scale(prefs);
    let pet_window_scale = state
        .pet_window_scale
        .lock()
        .map(|s| s.clamp(pet_scale, PET_SCALE_MAX))
        .unwrap_or(pet_scale);
    let (pet_anchor_offset_x, pet_anchor_offset_y) = state
        .pet_anchor_offset
        .lock()
        .map(|o| *o)
        .unwrap_or((0.0, 0.0));
    IceDeskStateView {
        hidden: prefs.hidden,
        pet_x: prefs.pet_x,
        pet_y: prefs.pet_y,
        pet_scale,
        pet_window_scale,
        pet_anchor_offset_x,
        pet_anchor_offset_y,
        panel_open,
    }
}

#[derive(Clone, Copy, Serialize, Deserialize, Debug, PartialEq)]
struct IceHitRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl IceHitRect {
    const MAX_COORD: f64 = 4096.0;
    const CONTAIN_SLOP: f64 = 1.5;

    fn sanitized(self) -> Option<Self> {
        if ![self.x, self.y, self.width, self.height]
            .iter()
            .all(|value| value.is_finite())
            || self.width <= 0.0
            || self.height <= 0.0
        {
            return None;
        }
        Some(Self {
            x: self.x.clamp(-Self::MAX_COORD, Self::MAX_COORD),
            y: self.y.clamp(-Self::MAX_COORD, Self::MAX_COORD),
            width: self.width.min(Self::MAX_COORD),
            height: self.height.min(Self::MAX_COORD),
        })
    }

    fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x - Self::CONTAIN_SLOP
            && x <= self.x + self.width + Self::CONTAIN_SLOP
            && y >= self.y - Self::CONTAIN_SLOP
            && y <= self.y + self.height + Self::CONTAIN_SLOP
    }
}

const MAX_PET_HIT_RECTS: usize = 12;

fn sanitize_hit_rects(rects: Vec<IceHitRect>) -> Vec<IceHitRect> {
    rects
        .into_iter()
        .filter_map(IceHitRect::sanitized)
        .take(MAX_PET_HIT_RECTS)
        .collect()
}

fn pet_hit_test(
    cursor_x: f64,
    cursor_y: f64,
    window_x: f64,
    window_y: f64,
    scale: f64,
    rects: &[IceHitRect],
) -> bool {
    let scale = if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    };
    let local_x = (cursor_x - window_x) / scale;
    let local_y = (cursor_y - window_y) / scale;
    rects.iter().any(|rect| rect.contains(local_x, local_y))
}

struct IceDeskState {
    prefs: Mutex<IceDeskPrefs>,
    snapshot: Mutex<Option<Value>>,
    hit_rects: Mutex<Vec<IceHitRect>>,
    path: PathBuf,
    last_position_save: Mutex<Instant>,
    last_panel_size_save: Mutex<Instant>,
    pet_dragging: AtomicBool,
    pet_drag_seq: AtomicU64,
    pet_scale_preview: AtomicBool,
    pet_window_scale: Mutex<f64>,
    pet_anchor_offset: Mutex<(f64, f64)>,
}

const BOGUS_POSITION_THRESHOLD: f64 = -10_000.0;

fn is_bogus_pet_position(x: f64, y: f64) -> bool {
    !x.is_finite()
        || !y.is_finite()
        || x <= BOGUS_POSITION_THRESHOLD
        || y <= BOGUS_POSITION_THRESHOLD
        || x >= 100_000.0
        || y >= 100_000.0
}

fn clamp_pet_rect_to_bounds(
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    bounds: &[(f64, f64, f64, f64)],
) -> (f64, f64) {
    if bounds.is_empty() {
        return (x, y);
    }
    let cx = x + width * 0.5;
    let cy = y + height * 0.5;
    let mut best = bounds[0];
    let mut best_dist_sq = f64::INFINITY;
    for &(bx, by, bw, bh) in bounds {
        let right = bx + bw;
        let bottom = by + bh;
        let dx = if cx < bx {
            bx - cx
        } else if cx > right {
            cx - right
        } else {
            0.0
        };
        let dy = if cy < by {
            by - cy
        } else if cy > bottom {
            cy - bottom
        } else {
            0.0
        };
        let dist_sq = dx * dx + dy * dy;
        if dist_sq < best_dist_sq {
            best_dist_sq = dist_sq;
            best = (bx, by, bw, bh);
            if dist_sq == 0.0 {
                break;
            }
        }
    }
    let (bx, by, bw, bh) = best;
    let max_x = (bx + bw - width).max(bx);
    let max_y = (by + bh - height).max(by);
    (x.clamp(bx, max_x), y.clamp(by, max_y))
}

fn clamp_pet_physical_position(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    areas: &[(i32, i32, i32, i32)],
) -> (i32, i32) {
    if areas.is_empty() {
        return (x, y);
    }
    let bounds: Vec<(f64, f64, f64, f64)> = areas
        .iter()
        .map(|&(ax, ay, aw, ah)| (ax as f64, ay as f64, aw as f64, ah as f64))
        .collect();
    let (cx, cy) = clamp_pet_rect_to_bounds(x as f64, y as f64, width as f64, height as f64, &bounds);
    (cx.round() as i32, cy.round() as i32)
}

fn monitor_logical_work_areas(app: &AppHandle) -> Vec<(f64, f64, f64, f64)> {
    let Ok(monitors) = app.available_monitors() else {
        return Vec::new();
    };
    monitors
        .into_iter()
        .filter_map(|monitor| {
            let scale = monitor.scale_factor().max(0.5);
            let area = monitor.work_area();
            let w = area.size.width as f64 / scale;
            let h = area.size.height as f64 / scale;
            if w <= 0.0 || h <= 0.0 {
                return None;
            }
            Some((
                area.position.x as f64 / scale,
                area.position.y as f64 / scale,
                w,
                h,
            ))
        })
        .collect()
}

fn monitor_physical_work_areas(app: &AppHandle) -> Vec<(i32, i32, i32, i32)> {
    let Ok(monitors) = app.available_monitors() else {
        return Vec::new();
    };
    monitors
        .into_iter()
        .filter_map(|monitor| {
            let area = monitor.work_area();
            let w = area.size.width as i32;
            let h = area.size.height as i32;
            if w <= 0 || h <= 0 {
                return None;
            }
            Some((area.position.x, area.position.y, w, h))
        })
        .collect()
}

fn pet_hwnd_ptr(pet: &tauri::WebviewWindow) -> *mut std::ffi::c_void {
    #[cfg(windows)]
    {
        pet.hwnd()
            .map(|handle| handle.0 as *mut std::ffi::c_void)
            .unwrap_or(std::ptr::null_mut())
    }
    #[cfg(not(windows))]
    {
        let _ = pet;
        std::ptr::null_mut()
    }
}

fn ensure_pet_on_screen(app: &AppHandle, pet: &tauri::WebviewWindow) {
    let areas = monitor_physical_work_areas(app);
    if areas.is_empty() {
        return;
    }
    let Ok(pos) = pet.outer_position() else {
        return;
    };
    let Ok(size) = pet.outer_size() else {
        return;
    };
    let (nx, ny) = clamp_pet_physical_position(
        pos.x,
        pos.y,
        size.width as i32,
        size.height as i32,
        &areas,
    );
    if (nx - pos.x).abs() > 2 || (ny - pos.y).abs() > 2 {
        let _ = pet.set_position(PhysicalPosition::new(nx, ny));
    }
}

fn keep_pet_topmost_if_polite(pet: &tauri::WebviewWindow) {
    let hwnd = pet_hwnd_ptr(pet);
    if hwnd.is_null() {
        return;
    }
    if win::is_fullscreen_app_active(hwnd) {
        return;
    }
    win::ensure_topmost_noactivate(hwnd);
}

fn load_ice_prefs(path: &Path) -> IceDeskPrefs {
    let raw = match fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(_) => return IceDeskPrefs::default(),
    };
    let trimmed = raw.trim_start_matches('\u{feff}');
    serde_json::from_str::<IceDeskPrefs>(trimmed).unwrap_or_default()
}

fn persist_ice_prefs(state: &IceDeskState) {
    let prefs = match state.prefs.lock() {
        Ok(guard) => guard.clone(),
        Err(_) => return,
    };
    if let Some(parent) = state.path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(body) = serde_json::to_string_pretty(&prefs) {
        let _ = fs::write(&state.path, body);
    }
}

fn detached_position_for_pet(app: &AppHandle, prefs: &IceDeskPrefs) -> LogicalPosition<f64> {
    let (pet_w, pet_h) = pet_logical_size(prefs);
    let areas = monitor_logical_work_areas(app);
    if let (Some(x), Some(y)) = (prefs.pet_x, prefs.pet_y) {
        if !is_bogus_pet_position(x, y) {
            let (cx, cy) = clamp_pet_rect_to_bounds(x, y, pet_w, pet_h, &areas);
            return LogicalPosition::new(cx, cy);
        }
    }
    if let Some(monitor) = app
        .get_window("main")
        .and_then(|win| win.primary_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())
    {
        let scale = monitor.scale_factor().max(0.5);
        let area = monitor.work_area();
        let left = area.position.x as f64 / scale;
        let top = area.position.y as f64 / scale;
        let width = area.size.width as f64 / scale;
        let height = area.size.height as f64 / scale;
        return LogicalPosition::new(
            (left + width - pet_w - 24.0).max(left + 12.0),
            (top + height * 0.68).clamp(top + 12.0, (top + height - pet_h - 12.0).max(top + 12.0)),
        );
    }
    LogicalPosition::new(1120.0, 560.0)
}

fn local_desk_url(url: &tauri::Url) -> bool {
    let host_ok = matches!(
        url.host_str(),
        Some("tauri.localhost") | Some("localhost") | Some("127.0.0.1")
    );
    let scheme_ok = matches!(url.scheme(), "tauri" | "http" | "https");
    scheme_ok && host_ok && url.username().is_empty() && url.password().is_none()
}

fn ensure_ice_windows(app: &AppHandle, state: &IceDeskState) {
    let prefs = state.prefs.lock().map(|p| p.clone()).unwrap_or_default();
    if app.get_webview_window(PET_WINDOW).is_none() {
        let position = detached_position_for_pet(app, &prefs);
        let (pet_w, pet_h) = pet_logical_size(&prefs);
        let pet = WebviewWindowBuilder::new(app, PET_WINDOW, WebviewUrl::App("pet.html".into()))
            .title("Ice")
            .inner_size(pet_w, pet_h)
            .position(position.x, position.y)
            .transparent(true)
            .decorations(false)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .focusable(false)
            .focused(false)
            .visible(!prefs.hidden)
            .on_navigation(local_desk_url)
            .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
            .build();
        if let Err(error) = pet {
            eprintln!("创建 Ice 桌宠窗口失败：{error}");
        } else if let Some(pet) = app.get_webview_window(PET_WINDOW) {
            win::apply_tool_window_style(pet_hwnd_ptr(&pet));
            // Start click-through until the page reports its interactive rects.
            let _ = pet.set_ignore_cursor_events(true);
            if !prefs.hidden {
                keep_pet_topmost_if_polite(&pet);
            }
        }
    }
    if app.get_webview_window(PANEL_WINDOW).is_none() {
        let panel_position = detached_position_for_pet(app, &prefs);
        let (panel_w, panel_h) = panel_logical_size(&prefs);
        let panel = WebviewWindowBuilder::new(app, PANEL_WINDOW, WebviewUrl::App("panel.html".into()))
            .title("Ice 快捷对话")
            .inner_size(panel_w, panel_h)
            .min_inner_size(PANEL_MIN_WIDTH, PANEL_MIN_HEIGHT)
            .max_inner_size(PANEL_MAX_WIDTH, PANEL_MAX_HEIGHT)
            .position((panel_position.x - panel_w - 12.0).max(8.0), panel_position.y)
            .transparent(true)
            .decorations(false)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(true)
            .maximizable(false)
            .minimizable(false)
            .visible(false)
            .on_navigation(local_desk_url)
            .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
            .build();
        if let Err(error) = panel {
            eprintln!("创建 Ice 浮动对话窗口失败：{error}");
        }
    }
}

fn cached_snapshot(state: &IceDeskState) -> Option<Value> {
    state.snapshot.lock().ok().and_then(|guard| guard.clone())
}

fn position_panel_near_pet(app: &AppHandle) {
    let Some(panel) = app.get_webview_window(PANEL_WINDOW) else {
        return;
    };
    let Some(pet) = app.get_webview_window(PET_WINDOW) else {
        return;
    };
    let scale = pet.scale_factor().unwrap_or(1.0).max(0.5);
    let pet_pos = match pet.outer_position() {
        Ok(pos) => pos,
        Err(_) => return,
    };
    let pet_x = pet_pos.x as f64 / scale;
    let pet_y = pet_pos.y as f64 / scale;
    let (pet_w, pet_h) = pet
        .outer_size()
        .ok()
        .map(|size| (size.width as f64 / scale, size.height as f64 / scale))
        .unwrap_or((PET_WIDTH, PET_HEIGHT));
    let (panel_w, panel_h) = panel
        .outer_size()
        .ok()
        .map(|size| {
            let panel_scale = panel.scale_factor().unwrap_or(1.0).max(0.5);
            (
                (size.width as f64 / panel_scale).clamp(PANEL_MIN_WIDTH, PANEL_MAX_WIDTH),
                (size.height as f64 / panel_scale).clamp(PANEL_MIN_HEIGHT, PANEL_MAX_HEIGHT),
            )
        })
        .unwrap_or((PANEL_WIDTH, PANEL_HEIGHT));
    let mut target_x = pet_x - panel_w - 10.0;
    let mut target_y = pet_y + pet_h - panel_h;
    if let Ok(Some(monitor)) = pet.current_monitor() {
        let m_scale = monitor.scale_factor().max(0.5);
        let left = monitor.position().x as f64 / m_scale + 8.0;
        let top = monitor.position().y as f64 / m_scale + 8.0;
        let width = monitor.size().width as f64 / m_scale;
        let height = monitor.size().height as f64 / m_scale;
        let right_panel = pet_x + pet_w + 10.0;
        let fits_left = pet_x - panel_w - 10.0 >= left;
        let fits_right = right_panel + panel_w <= left + width - 8.0;
        if !fits_left && fits_right {
            target_x = right_panel;
        } else if !fits_left && !fits_right {
            target_x = (pet_x + pet_w / 2.0 - panel_w / 2.0)
                .clamp(left, (left + width - panel_w - 8.0).max(left));
        }
        target_x = target_x.clamp(left, (left + width - panel_w - 8.0).max(left));
        target_y = target_y.clamp(top, (top + height - panel_h - 8.0).max(top));
    }
    let _ = panel.set_position(LogicalPosition::new(target_x, target_y));
}

fn update_panel_size_prefs(state: &IceDeskState, logical_w: f64, logical_h: f64) -> bool {
    if !logical_w.is_finite() || !logical_h.is_finite() {
        return false;
    }
    let w = logical_w.clamp(PANEL_MIN_WIDTH, PANEL_MAX_WIDTH);
    let h = logical_h.clamp(PANEL_MIN_HEIGHT, PANEL_MAX_HEIGHT);
    if let Ok(mut prefs) = state.prefs.lock() {
        let changed = prefs
            .panel_width
            .map(|v| (v - w).abs() > 0.5)
            .unwrap_or(true)
            || prefs
                .panel_height
                .map(|v| (v - h).abs() > 0.5)
                .unwrap_or(true);
        if !changed {
            return false;
        }
        prefs.panel_width = Some(w);
        prefs.panel_height = Some(h);
        return true;
    }
    false
}

fn persist_panel_size_now(app: &AppHandle) {
    let (Some(state), Some(panel)) = (
        app.try_state::<IceDeskState>(),
        app.get_webview_window(PANEL_WINDOW),
    ) else {
        return;
    };
    let Ok(size) = panel.outer_size() else {
        return;
    };
    let scale = panel.scale_factor().unwrap_or(1.0).max(0.5);
    update_panel_size_prefs(&state, size.width as f64 / scale, size.height as f64 / scale);
    persist_ice_prefs(&state);
}

fn snapshot_as_patch(snapshot: &Value) -> Value {
    let epoch = snapshot.get("epoch").and_then(Value::as_u64).unwrap_or(0);
    let seq = snapshot.get("seq").and_then(Value::as_u64).unwrap_or(0);
    json!({ "epoch": epoch, "seq": seq, "kind": "snapshot", "snapshot": snapshot })
}

fn pet_safe_snapshot(snapshot: &Value) -> Value {
    let mut safe = snapshot.clone();
    if let Some(snap) = safe.as_object_mut() {
        snap.remove("pendingApproval");
        snap.remove("messages");
        snap.remove("history");
        if let Some(turn) = snap.get_mut("activeTurn").and_then(Value::as_object_mut) {
            turn.insert("assistantText".into(), Value::String(String::new()));
            turn.remove("reasoning");
            turn.remove("steps");
        }
    }
    safe
}

fn show_panel(app: &AppHandle, focus: bool) {
    position_panel_near_pet(app);
    if let Some(panel) = app.get_webview_window(PANEL_WINDOW) {
        let _ = panel.show();
        if focus {
            let _ = panel.set_focus();
        }
        if let Some(snapshot) = app.try_state::<IceDeskState>().and_then(|s| cached_snapshot(&s)) {
            let _ = app.emit_to(
                EventTarget::webview_window(PANEL_WINDOW),
                "ice-desk:patch",
                snapshot_as_patch(&snapshot),
            );
        }
    }
}

fn hide_panel(app: &AppHandle) {
    persist_panel_size_now(app);
    if let Some(panel) = app.get_webview_window(PANEL_WINDOW) {
        let _ = panel.hide();
    }
}

fn show_pet(app: &AppHandle, hidden: bool) {
    if let Some(pet) = app.get_webview_window(PET_WINDOW) {
        if hidden {
            let _ = pet.hide();
        } else {
            let _ = pet.unminimize();
            ensure_pet_on_screen(app, &pet);
            let _ = pet.show();
            keep_pet_topmost_if_polite(&pet);
            if let Some(snapshot) = app.try_state::<IceDeskState>().and_then(|s| cached_snapshot(&s)) {
                let _ = app.emit_to(
                    EventTarget::webview_window(PET_WINDOW),
                    "ice-desk:patch",
                    snapshot_as_patch(&pet_safe_snapshot(&snapshot)),
                );
            }
        }
    }
}

fn save_pet_position_from_window(window: &tauri::Window, position: &tauri::PhysicalPosition<i32>) {
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let app = window.app_handle();
    let Some(state) = app.try_state::<IceDeskState>() else {
        return;
    };
    if state.pet_scale_preview.load(Ordering::Acquire) {
        return;
    }
    let scale = window.scale_factor().unwrap_or(1.0).max(0.5);
    let x = position.x as f64 / scale;
    let y = position.y as f64 / scale;
    if is_bogus_pet_position(x, y) {
        return;
    }
    if let Ok(mut prefs) = state.prefs.lock() {
        prefs.pet_x = Some(x);
        prefs.pet_y = Some(y);
    }
    let mut should_write = false;
    if let Ok(mut last) = state.last_position_save.lock() {
        if last.elapsed() >= Duration::from_millis(300) {
            *last = Instant::now();
            should_write = true;
        }
    }
    if should_write {
        persist_ice_prefs(&state);
    }
}

fn save_pet_position_immediate(app: &AppHandle, pet: &tauri::WebviewWindow) {
    if pet.is_minimized().unwrap_or(false) {
        return;
    }
    let Ok(position) = pet.outer_position() else {
        return;
    };
    let scale = pet.scale_factor().unwrap_or(1.0).max(0.5);
    let x = position.x as f64 / scale;
    let y = position.y as f64 / scale;
    if is_bogus_pet_position(x, y) {
        return;
    }
    if let Some(state) = app.try_state::<IceDeskState>() {
        if let Ok(mut prefs) = state.prefs.lock() {
            prefs.pet_x = Some(x);
            prefs.pet_y = Some(y);
        }
        if let Ok(mut last) = state.last_position_save.lock() {
            *last = Instant::now();
        }
        persist_ice_prefs(&state);
    }
}

fn spawn_pet_hit_test_loop(app: AppHandle) {
    let _ = std::thread::Builder::new()
        .name("ice-pet-hit-test".into())
        .spawn(move || {
            let mut ignore_cursor: Option<bool> = None;
            let mut last_position: Option<(i32, i32)> = None;
            let mut last_hover: Option<bool> = None;
            let mut last_health_check = Instant::now();
            loop {
                std::thread::sleep(Duration::from_millis(30));
                let Some(state) = app.try_state::<IceDeskState>() else {
                    continue;
                };
                let hidden = state.prefs.lock().map(|prefs| prefs.hidden).unwrap_or(true);
                let Some(pet) = app.get_webview_window(PET_WINDOW) else {
                    continue;
                };
                if hidden {
                    last_position = None;
                    last_hover = None;
                    continue;
                }
                if state.pet_dragging.load(Ordering::Acquire) {
                    if ignore_cursor != Some(false) && pet.set_ignore_cursor_events(false).is_ok() {
                        ignore_cursor = Some(false);
                    }
                    last_position = pet.outer_position().ok().map(|p| (p.x, p.y));
                    continue;
                }
                if last_health_check.elapsed() >= Duration::from_secs(2) {
                    last_health_check = Instant::now();
                    if pet.is_minimized().unwrap_or(false) {
                        let _ = pet.unminimize();
                    }
                    if !pet.is_visible().unwrap_or(false) {
                        let _ = pet.show();
                    }
                    ensure_pet_on_screen(&app, &pet);
                    keep_pet_topmost_if_polite(&pet);
                }
                if !pet.is_visible().unwrap_or(false) {
                    last_position = None;
                    last_hover = None;
                    continue;
                }
                let Ok(position) = pet.outer_position() else {
                    continue;
                };
                let current = (position.x, position.y);
                if last_position.is_some_and(|previous| previous != current) {
                    // The window is being dragged: keep its current hit-test state mid-gesture.
                    last_position = Some(current);
                    continue;
                }
                last_position = Some(current);
                let Ok(cursor) = app.cursor_position() else {
                    continue;
                };
                let scale = pet.scale_factor().unwrap_or(1.0).max(0.5);
                let interactive = state
                    .hit_rects
                    .lock()
                    .map(|rects| {
                        pet_hit_test(
                            cursor.x,
                            cursor.y,
                            position.x as f64,
                            position.y as f64,
                            scale,
                            &rects,
                        )
                    })
                    .unwrap_or(false);
                if last_hover != Some(interactive) {
                    last_hover = Some(interactive);
                    let _ = app.emit_to(
                        EventTarget::webview_window(PET_WINDOW),
                        "ice-desk:pet-hover",
                        interactive,
                    );
                }
                let ignore = !interactive;
                if ignore_cursor != Some(ignore) && pet.set_ignore_cursor_events(ignore).is_ok() {
                    ignore_cursor = Some(ignore);
                }
            }
        });
}

fn set_ice_desk_hidden(app: &AppHandle, state: &IceDeskState, hidden: bool) -> IceDeskStateView {
    if let Ok(mut prefs) = state.prefs.lock() {
        prefs.hidden = hidden;
    }
    persist_ice_prefs(state);
    show_pet(app, hidden);
    if hidden {
        let was_visible = app
            .get_webview_window(PANEL_WINDOW)
            .and_then(|w| w.is_visible().ok())
            .unwrap_or(false);
        hide_panel(app);
        if was_visible {
            let _ = app.emit_to(
                EventTarget::webview_window("main"),
                "ice-desk:intent",
                json!({ "type": "close_panel" }),
            );
        }
    }
    let prefs = state.prefs.lock().map(|p| p.clone()).unwrap_or_default();
    let view = desk_state_view(app, state, &prefs);
    let _ = app.emit("ice-desk:state", &view);
    view
}

fn valid_desk_intent(intent: &Value) -> bool {
    let Some(kind) = intent.get("type").and_then(Value::as_str) else {
        return false;
    };
    let short = |key: &str, max: usize| {
        intent
            .get(key)
            .and_then(Value::as_str)
            .map(|s| !s.is_empty() && s.len() <= max)
            .unwrap_or(false)
    };
    match kind {
        "open_panel" | "close_panel" | "new_session" => true,
        "select_session" => short("sessionId", 128),
        "send" => {
            let text_ok = intent
                .get("text")
                .and_then(Value::as_str)
                .map(|s| !s.trim().is_empty() && s.chars().count() <= 16_000)
                .unwrap_or(false);
            let request_ok = short("clientRequestId", 128);
            let session_ok = intent
                .get("sessionId")
                .map(|v| v.is_null() || v.as_str().map(|s| s.len() <= 128).unwrap_or(false))
                .unwrap_or(true);
            text_ok && request_ok && session_ok
        }
        "stop" | "retry" => short("sessionId", 128) && short("turnId", 128),
        "resolve_approval" => {
            let ids_ok = short("approvalId", 128) && short("requestId", 128) && short("sessionId", 128);
            let turn_ok = intent
                .get("turnId")
                .map(|v| v.is_null() || v.as_str().map(|s| s.len() <= 128).unwrap_or(false))
                .unwrap_or(true);
            let decision_ok = intent
                .get("decision")
                .and_then(Value::as_object)
                .map(|decision| match decision.get("approved").and_then(Value::as_bool) {
                    Some(true) => matches!(
                        decision.get("scope").and_then(Value::as_str),
                        Some("once") | Some("session")
                    ),
                    Some(false) => decision
                        .get("message")
                        .map(|v| v.as_str().map(|s| s.chars().count() <= 500).unwrap_or(false))
                        .unwrap_or(true),
                    None => false,
                })
                .unwrap_or(false);
            ids_ok && turn_ok && decision_ok
        }
        _ => false,
    }
}

#[tauri::command]
fn ice_desk_get_state(
    webview: tauri::Webview,
    app: AppHandle,
    state: tauri::State<IceDeskState>,
) -> Result<IceDeskStateView, String> {
    if !matches!(webview.label(), "main" | PET_WINDOW | PANEL_WINDOW) {
        return Err("当前窗口不能读取 Ice 桌面状态".into());
    }
    let prefs = state.prefs.lock().map(|p| p.clone()).map_err(|_| "状态不可用")?;
    Ok(desk_state_view(&app, &state, &prefs))
}

#[tauri::command]
fn ice_desk_snapshot(
    webview: tauri::Webview,
    state: tauri::State<IceDeskState>,
) -> Result<Option<Value>, String> {
    if !matches!(webview.label(), "main" | PET_WINDOW | PANEL_WINDOW) {
        return Err("当前窗口不能读取 Ice 快照".into());
    }
    Ok(cached_snapshot(&state))
}

fn desk_can_open_main(label: &str) -> bool {
    matches!(label, PET_WINDOW | PANEL_WINDOW)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DeskMainToggle {
    Show,
    Hide,
}

fn desk_main_toggle(visible: bool, minimized: bool) -> DeskMainToggle {
    if visible && !minimized {
        DeskMainToggle::Hide
    } else {
        DeskMainToggle::Show
    }
}

fn show_main_window(app: &AppHandle) -> Result<(), String> {
    let Some(main) = app.get_window("main") else {
        return Err("主窗口不可用".into());
    };
    let _ = main.unminimize();
    let _ = main.show();
    let _ = main.set_focus();
    Ok(())
}

/// Right-clicking the desktop pet toggles the full Learning OS window: hide it when it is
/// visible, otherwise restore it from hidden or minimized. Hiding keeps the pet and app alive.
#[tauri::command]
fn ice_desk_toggle_main(webview: tauri::Webview, app: AppHandle) -> Result<(), String> {
    if !desk_can_open_main(webview.label()) {
        return Err("当前窗口不能切换主窗口".into());
    }
    let Some(main) = app.get_window("main") else {
        return Err("主窗口不可用".into());
    };
    let visible = main.is_visible().unwrap_or(false);
    let minimized = main.is_minimized().unwrap_or(false);
    match desk_main_toggle(visible, minimized) {
        DeskMainToggle::Hide => {
            let _ = main.hide();
        }
        DeskMainToggle::Show => show_main_window(&app)?,
    }
    Ok(())
}

/// Legacy open-only command, kept for callers that explicitly bring the main window back.
#[tauri::command]
fn ice_desk_open_main(webview: tauri::Webview, app: AppHandle) -> Result<(), String> {
    if !desk_can_open_main(webview.label()) {
        return Err("当前窗口不能打开主窗口".into());
    }
    show_main_window(&app)
}

fn pet_safe_patch(patch: &Value) -> Option<Value> {
    let kind = patch.get("kind").and_then(Value::as_str).unwrap_or("");
    if kind == "turn_text" || kind == "turn_reasoning" {
        return None;
    }
    let mut safe = patch.clone();
    if kind == "snapshot" {
        if let Some(snapshot) = safe.get_mut("snapshot") {
            *snapshot = pet_safe_snapshot(snapshot);
        }
    }
    Some(safe)
}

#[tauri::command]
fn ice_desk_publish(
    webview: tauri::Webview,
    app: AppHandle,
    state: tauri::State<IceDeskState>,
    patch: Value,
) -> Result<(), String> {
    if webview.label() != "main" {
        return Err("只有主窗口可以发布 Ice 状态".into());
    }
    let Some(obj) = patch.as_object() else {
        return Err("Ice 状态格式无效".into());
    };
    let kind = obj.get("kind").and_then(Value::as_str).unwrap_or("");
    if !matches!(
        kind,
        "snapshot" | "turn_text" | "turn_reasoning" | "turn_phase" | "approval" | "panel" | "motion"
    ) {
        return Err("Ice 状态类型无效".into());
    }
    if !obj.get("epoch").and_then(Value::as_u64).is_some()
        || !obj.get("seq").and_then(Value::as_u64).is_some()
    {
        return Err("Ice 状态序号无效".into());
    }
    let encoded = serde_json::to_string(&patch).map_err(|_| "Ice 状态无法序列化")?;
    if encoded.len() > 2 * 1024 * 1024 {
        return Err("Ice 状态过大".into());
    }

    if kind == "snapshot" {
        let Some(snapshot) = patch.get("snapshot").cloned() else {
            return Err("Ice 快照缺失".into());
        };
        if !snapshot.is_object() {
            return Err("Ice 快照格式无效".into());
        }
        if let Ok(mut guard) = state.snapshot.lock() {
            *guard = Some(snapshot);
        }
    }

    let panel_target = if kind == "snapshot" {
        patch
            .pointer("/snapshot/panelOpen")
            .and_then(Value::as_bool)
    } else if kind == "panel" {
        patch.get("panelOpen").and_then(Value::as_bool)
    } else {
        None
    };

    if app
        .get_webview_window(PET_WINDOW)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false)
    {
        if let Some(safe) = pet_safe_patch(&patch) {
            let _ = app.emit_to(
                EventTarget::webview_window(PET_WINDOW),
                "ice-desk:patch",
                safe,
            );
        }
    }

    match panel_target {
        Some(true) => {
            let was_visible = app
                .get_webview_window(PANEL_WINDOW)
                .and_then(|w| w.is_visible().ok())
                .unwrap_or(false);
            if was_visible {
                let _ = app.emit_to(
                    EventTarget::webview_window(PANEL_WINDOW),
                    "ice-desk:patch",
                    &patch,
                );
            } else {
                show_panel(&app, true);
            }
        }
        Some(false) => hide_panel(&app),
        None => {
            if app
                .get_webview_window(PANEL_WINDOW)
                .and_then(|w| w.is_visible().ok())
                .unwrap_or(false)
            {
                let _ = app.emit_to(
                    EventTarget::webview_window(PANEL_WINDOW),
                    "ice-desk:patch",
                    &patch,
                );
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn ice_desk_intent(
    webview: tauri::Webview,
    app: AppHandle,
    intent: Value,
) -> Result<(), String> {
    if !matches!(webview.label(), PET_WINDOW | PANEL_WINDOW) {
        return Err("只有 Ice 桌宠和浮窗可以发送意图".into());
    }
    if !valid_desk_intent(&intent) {
        return Err("Ice 意图格式无效".into());
    }
    match intent.get("type").and_then(Value::as_str) {
        Some("open_panel") => show_panel(&app, true),
        Some("close_panel") => hide_panel(&app),
        _ => {}
    }
    app.emit_to(
        EventTarget::webview_window("main"),
        "ice-desk:intent",
        &intent,
    )
    .map_err(|e| format!("无法发送 Ice 意图：{e}"))
}

#[tauri::command]
fn ice_desk_set_hidden(
    webview: tauri::Webview,
    app: AppHandle,
    state: tauri::State<IceDeskState>,
    hidden: bool,
) -> Result<IceDeskStateView, String> {
    if !matches!(webview.label(), "main" | PET_WINDOW) {
        return Err("当前窗口不能切换 Ice 桌宠显示".into());
    }
    Ok(set_ice_desk_hidden(&app, &state, hidden))
}

#[tauri::command]
fn ice_desk_set_hit_rects(
    webview: tauri::Webview,
    state: tauri::State<IceDeskState>,
    rects: Vec<IceHitRect>,
) -> Result<(), String> {
    if webview.label() != PET_WINDOW {
        return Err("只有 Ice 桌宠可以上报可交互区域".into());
    }
    let cleaned = sanitize_hit_rects(rects);
    if let Ok(mut guard) = state.hit_rects.lock() {
        *guard = cleaned;
    }
    Ok(())
}

/// Native pet drag that tracks physical cursor delta while the primary button is held.
///
/// Tauri's default `start_dragging()` relies on tao's `window_state.dragging` lock, which is
/// only cleared on `WM_EXITSIZEMOVE`; on a click-through, non-focusable pet window a quick
/// release or hit-test toggle can skip the modal move loop and permanently deadlock dragging.
#[tauri::command]
fn ice_desk_start_pet_drag(
    webview: tauri::Webview,
    app: AppHandle,
    state: tauri::State<IceDeskState>,
) -> Result<bool, String> {
    if webview.label() != PET_WINDOW {
        return Err("只有 Ice 桌宠可以触发拖动".into());
    }
    let Some(pet) = app.get_webview_window(PET_WINDOW) else {
        return Ok(false);
    };
    #[cfg(not(windows))]
    {
        let _ = state;
        pet.start_dragging().map_err(|e| format!("无法拖动 Ice：{e}"))?;
        return Ok(true);
    }
    #[cfg(windows)]
    {
        if !win::is_primary_mouse_down() {
            return Ok(false);
        }
        let Ok(start_cursor) = app.cursor_position() else {
            return Ok(false);
        };
        let Ok(start_pos) = pet.outer_position() else {
            return Ok(false);
        };
        let Ok(size) = pet.outer_size() else {
            return Ok(false);
        };
        let win_w = size.width as i32;
        let win_h = size.height as i32;
        let seq = state.pet_drag_seq.fetch_add(1, Ordering::AcqRel) + 1;
        state.pet_dragging.store(true, Ordering::Release);
        let _ = pet.set_ignore_cursor_events(false);
        win::release_capture();

        let app_handle = app.clone();
        let spawned = std::thread::Builder::new()
            .name("ice-pet-drag".into())
            .spawn(move || {
                struct DragFinish {
                    app: AppHandle,
                    seq: u64,
                }
                impl Drop for DragFinish {
                    fn drop(&mut self) {
                        if let Some(desk) = self.app.try_state::<IceDeskState>() {
                            if desk.pet_drag_seq.load(Ordering::Acquire) == self.seq {
                                desk.pet_dragging.store(false, Ordering::Release);
                            }
                        }
                        if let Some(pet) = self.app.get_webview_window(PET_WINDOW) {
                            save_pet_position_immediate(&self.app, &pet);
                            keep_pet_topmost_if_polite(&pet);
                        }
                        let _ = self.app.emit_to(
                            EventTarget::webview_window(PET_WINDOW),
                            "ice-desk:pet-drag-end",
                            (),
                        );
                    }
                }
                let _guard = DragFinish {
                    app: app_handle.clone(),
                    seq,
                };
                let areas = monitor_physical_work_areas(&app_handle);
                let mut last_x = start_pos.x;
                let mut last_y = start_pos.y;
                loop {
                    if !win::is_primary_mouse_down() {
                        break;
                    }
                    let Some(desk) = app_handle.try_state::<IceDeskState>() else {
                        break;
                    };
                    if desk.pet_drag_seq.load(Ordering::Acquire) != seq {
                        break;
                    }
                    if desk.prefs.lock().map(|p| p.hidden).unwrap_or(true) {
                        break;
                    }
                    let Some(pet) = app_handle.get_webview_window(PET_WINDOW) else {
                        break;
                    };
                    if !pet.is_visible().unwrap_or(false) {
                        break;
                    }
                    if let Ok(cursor) = app_handle.cursor_position() {
                        let dx = (cursor.x - start_cursor.x).round() as i32;
                        let dy = (cursor.y - start_cursor.y).round() as i32;
                        let (nx, ny) = clamp_pet_physical_position(
                            start_pos.x + dx,
                            start_pos.y + dy,
                            win_w,
                            win_h,
                            &areas,
                        );
                        if nx != last_x || ny != last_y {
                            if pet.set_position(PhysicalPosition::new(nx, ny)).is_ok() {
                                last_x = nx;
                                last_y = ny;
                            }
                        }
                    }
                    std::thread::sleep(Duration::from_millis(8));
                }
            });
        if spawned.is_err() {
            if state.pet_drag_seq.load(Ordering::Acquire) == seq {
                state.pet_dragging.store(false, Ordering::Release);
            }
            return Ok(false);
        }
        Ok(true)
    }
}

#[tauri::command]
fn ice_desk_set_pet_scale(
    webview: tauri::Webview,
    app: AppHandle,
    state: tauri::State<IceDeskState>,
    scale: f64,
    window_scale: Option<f64>,
    persist: Option<bool>,
) -> Result<IceDeskStateView, String> {
    if !matches!(webview.label(), "main" | PET_WINDOW | PANEL_WINDOW) {
        return Err("当前窗口不能调整 Ice 桌宠大小".into());
    }
    if !scale.is_finite() {
        return Err("Ice 桌宠大小无效".into());
    }
    let next = scale.clamp(PET_SCALE_MIN, PET_SCALE_MAX);
    let requested_win_scale = window_scale
        .filter(|s| s.is_finite())
        .unwrap_or(next)
        .clamp(next, PET_SCALE_MAX);
    let should_persist = persist.unwrap_or(true);
    let is_preview = (requested_win_scale - next).abs() >= 1e-4 || !should_persist;
    state.pet_scale_preview.store(is_preview, Ordering::Release);
    if let Ok(mut prefs) = state.prefs.lock() {
        prefs.pet_scale = Some(next);
    }
    if let Some(pet) = app.get_webview_window(PET_WINDOW) {
        let scale_factor = pet.scale_factor().unwrap_or(1.0).max(0.5);
        let old_pos = pet.outer_position().ok();
        let old_size = pet.outer_size().ok();
        if let (Some(old_pos), Some(old_size)) = (old_pos, old_size) {
            let cur_x = old_pos.x as f64 / scale_factor;
            let cur_y = old_pos.y as f64 / scale_factor;
            let cur_w = old_size.width as f64 / scale_factor;
            let cur_h = old_size.height as f64 / scale_factor;
            let (prev_ox, prev_oy) = state
                .pet_anchor_offset
                .lock()
                .map(|o| *o)
                .unwrap_or((0.0, 0.0));
            let monitor_bounds = pet.current_monitor().ok().flatten().map(|monitor| {
                let m_scale = monitor.scale_factor().max(0.5);
                (
                    monitor.position().x as f64 / m_scale + 8.0,
                    monitor.position().y as f64 / m_scale + 8.0,
                    monitor.size().width as f64 / m_scale,
                    monitor.size().height as f64 / m_scale,
                )
            });
            let bounds = compute_pet_scale_bounds(
                cur_x,
                cur_y,
                cur_w,
                cur_h,
                prev_ox,
                prev_oy,
                next,
                requested_win_scale,
                monitor_bounds,
            );
            let phys_x = (bounds.target_x * scale_factor).round() as i32;
            let phys_y = (bounds.target_y * scale_factor).round() as i32;
            let phys_w = (bounds.new_w * scale_factor).round().max(1.0) as i32;
            let phys_h = (bounds.new_h * scale_factor).round().max(1.0) as i32;
            let needs_bounds_update = (phys_x - old_pos.x).abs() >= 1
                || (phys_y - old_pos.y).abs() >= 1
                || (phys_w - old_size.width as i32).abs() >= 1
                || (phys_h - old_size.height as i32).abs() >= 1;
            if needs_bounds_update {
                let atomic_ok = win::set_window_bounds(
                    pet_hwnd_ptr(&pet),
                    phys_x,
                    phys_y,
                    phys_w,
                    phys_h,
                );
                if !atomic_ok {
                    let _ = pet.set_size(LogicalSize::new(bounds.new_w, bounds.new_h));
                    let _ = pet.set_position(LogicalPosition::new(bounds.target_x, bounds.target_y));
                }
            }
            if let Ok(mut ws) = state.pet_window_scale.lock() {
                *ws = requested_win_scale;
            }
            if let Ok(mut off) = state.pet_anchor_offset.lock() {
                *off = (bounds.anchor_offset_x, bounds.anchor_offset_y);
            }
            if let Ok(mut prefs) = state.prefs.lock() {
                prefs.pet_x = Some(bounds.logical_pet_x);
                prefs.pet_y = Some(bounds.logical_pet_y);
            }
        } else {
            let _ = pet.set_size(LogicalSize::new(
                PET_WIDTH * requested_win_scale,
                PET_HEIGHT * requested_win_scale,
            ));
            if let Ok(mut ws) = state.pet_window_scale.lock() {
                *ws = requested_win_scale;
            }
            if let Ok(mut off) = state.pet_anchor_offset.lock() {
                *off = (0.0, 0.0);
            }
        }
    }
    if should_persist {
        persist_ice_prefs(&state);
    }
    let view = {
        let prefs = state.prefs.lock().map(|p| p.clone()).unwrap_or_default();
        desk_state_view(&app, &state, &prefs)
    };
    let _ = app.emit("ice-desk:state", &view);
    Ok(view)
}

#[cfg(windows)]
mod win {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;

    pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;
    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: u32 = 9;
    const MB_OK: u32 = 0x0000_0000;
    const MB_ICONERROR: u32 = 0x0000_0010;
    const MB_SETFOREGROUND: u32 = 0x0001_0000;

    #[repr(C)]
    #[derive(Default)]
    struct JobObjectBasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct IoCounters {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    #[derive(Default)]
    struct JobObjectExtendedLimitInformation {
        basic_limit_information: JobObjectBasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(lp_job_attributes: *const c_void, lp_name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(
            h_job: *mut c_void,
            job_object_information_class: u32,
            lp_job_object_information: *const c_void,
            cb_job_object_information_length: u32,
        ) -> i32;
        fn AssignProcessToJobObject(h_job: *mut c_void, h_process: *mut c_void) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    struct MonitorInfo {
        cb_size: u32,
        rc_monitor: Rect,
        rc_work: Rect,
        dw_flags: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(
            h_wnd: *mut c_void,
            lp_text: *const u16,
            lp_caption: *const u16,
            u_type: u32,
        ) -> i32;
        fn GetAsyncKeyState(v_key: i32) -> i16;
        fn GetSystemMetrics(n_index: i32) -> i32;
        fn ReleaseCapture() -> i32;
        fn GetWindowLongW(h_wnd: *mut c_void, n_index: i32) -> i32;
        fn SetWindowLongW(h_wnd: *mut c_void, n_index: i32, dw_new_long: i32) -> i32;
        fn SetWindowPos(
            h_wnd: *mut c_void,
            h_wnd_insert_after: *mut c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
        fn GetForegroundWindow() -> *mut c_void;
        fn GetWindowRect(h_wnd: *mut c_void, lp_rect: *mut Rect) -> i32;
        fn GetClassNameW(h_wnd: *mut c_void, lp_class_name: *mut u16, n_max_count: i32) -> i32;
        fn MonitorFromWindow(h_wnd: *mut c_void, dw_flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(h_monitor: *mut c_void, lpmi: *mut MonitorInfo) -> i32;
    }

    pub fn is_primary_mouse_down() -> bool {
        const SM_SWAPBUTTON: i32 = 23;
        const VK_LBUTTON: i32 = 0x01;
        const VK_RBUTTON: i32 = 0x02;
        unsafe {
            let vk = if GetSystemMetrics(SM_SWAPBUTTON) != 0 {
                VK_RBUTTON
            } else {
                VK_LBUTTON
            };
            GetAsyncKeyState(vk) < 0
        }
    }

    pub fn release_capture() {
        unsafe {
            let _ = ReleaseCapture();
        }
    }

    pub fn apply_tool_window_style(hwnd: *mut c_void) {
        if hwnd.is_null() {
            return;
        }
        const GWL_EXSTYLE: i32 = -20;
        const WS_EX_TOOLWINDOW: i32 = 0x0000_0080;
        const WS_EX_APPWINDOW: i32 = 0x0004_0000;
        const SWP_NOSIZE: u32 = 0x0001;
        const SWP_NOMOVE: u32 = 0x0002;
        const SWP_NOZORDER: u32 = 0x0004;
        const SWP_NOACTIVATE: u32 = 0x0010;
        const SWP_FRAMECHANGED: u32 = 0x0020;
        unsafe {
            let ex = GetWindowLongW(hwnd, GWL_EXSTYLE);
            let next = (ex | WS_EX_TOOLWINDOW) & !WS_EX_APPWINDOW;
            if next != ex {
                let _ = SetWindowLongW(hwnd, GWL_EXSTYLE, next);
                let _ = SetWindowPos(
                    hwnd,
                    std::ptr::null_mut(),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
        }
    }

    pub fn set_window_bounds(hwnd: *mut c_void, x: i32, y: i32, width: i32, height: i32) -> bool {
        if hwnd.is_null() || width <= 0 || height <= 0 {
            return false;
        }
        const SWP_NOZORDER: u32 = 0x0004;
        const SWP_NOACTIVATE: u32 = 0x0010;
        const SWP_NOOWNERZORDER: u32 = 0x0200;
        unsafe {
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                x,
                y,
                width,
                height,
                SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
            ) != 0
        }
    }

    pub fn ensure_topmost_noactivate(hwnd: *mut c_void) {
        if hwnd.is_null() {
            return;
        }
        const GWL_EXSTYLE: i32 = -20;
        const WS_EX_TOPMOST: i32 = 0x0000_0008;
        const SWP_NOSIZE: u32 = 0x0001;
        const SWP_NOMOVE: u32 = 0x0002;
        const SWP_NOACTIVATE: u32 = 0x0010;
        const SWP_NOOWNERZORDER: u32 = 0x0200;
        let hwnd_topmost = (-1isize) as *mut c_void;
        unsafe {
            let ex = GetWindowLongW(hwnd, GWL_EXSTYLE);
            if (ex & WS_EX_TOPMOST) == 0 {
                let _ = SetWindowPos(
                    hwnd,
                    hwnd_topmost,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                );
            }
        }
    }

    pub fn is_fullscreen_app_active(pet_hwnd: *mut c_void) -> bool {
        const MONITOR_DEFAULTTONEAREST: u32 = 2;
        unsafe {
            let fg = GetForegroundWindow();
            if fg.is_null() || fg == pet_hwnd {
                return false;
            }
            let mut class_buf = [0u16; 64];
            let len = GetClassNameW(fg, class_buf.as_mut_ptr(), class_buf.len() as i32);
            if len > 0 {
                let class_name = String::from_utf16_lossy(&class_buf[..len as usize]);
                if matches!(
                    class_name.as_str(),
                    "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
                ) {
                    return false;
                }
            }
            let fg_mon = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
            let pet_mon = MonitorFromWindow(pet_hwnd, MONITOR_DEFAULTTONEAREST);
            if fg_mon.is_null() || fg_mon != pet_mon {
                return false;
            }
            let mut fg_rect = Rect::default();
            if GetWindowRect(fg, &mut fg_rect) == 0 {
                return false;
            }
            let mut info = MonitorInfo {
                cb_size: std::mem::size_of::<MonitorInfo>() as u32,
                rc_monitor: Rect::default(),
                rc_work: Rect::default(),
                dw_flags: 0,
            };
            if GetMonitorInfoW(fg_mon, &mut info) == 0 {
                return false;
            }
            fg_rect.left <= info.rc_monitor.left
                && fg_rect.top <= info.rc_monitor.top
                && fg_rect.right >= info.rc_monitor.right
                && fg_rect.bottom >= info.rc_monitor.bottom
        }
    }

    #[repr(C)]
    struct OpenFileNameW {
        l_struct_size: u32,
        hwnd_owner: *mut c_void,
        h_instance: *mut c_void,
        lpstr_filter: *const u16,
        lpstr_custom_filter: *mut u16,
        n_max_cust_filter: u32,
        n_filter_index: u32,
        lpstr_file: *mut u16,
        n_max_file: u32,
        lpstr_file_title: *mut u16,
        n_max_file_title: u32,
        lpstr_initial_dir: *const u16,
        lpstr_title: *const u16,
        flags: u32,
        n_file_offset: u16,
        n_file_extension: u16,
        lpstr_def_ext: *const u16,
        l_cust_data: isize,
        lpfn_hook: *mut c_void,
        lp_template_name: *const u16,
        pv_reserved: *mut c_void,
        dw_reserved: u32,
        flags_ex: u32,
    }

    #[link(name = "comdlg32")]
    extern "system" {
        fn GetSaveFileNameW(lpofn: *mut OpenFileNameW) -> i32;
    }

    /// Shows the native Windows "Save As" dialog and returns the chosen path (None = cancelled).
    pub fn pick_save_path(owner: *mut c_void, suggested_name: &str) -> Result<Option<String>, String> {
        const OFN_OVERWRITEPROMPT: u32 = 0x0000_0002;
        const OFN_HIDEREADONLY: u32 = 0x0000_0004;
        const OFN_NOCHANGEDIR: u32 = 0x0000_0008;
        const OFN_PATHMUSTEXIST: u32 = 0x0000_0800;
        const OFN_EXPLORER: u32 = 0x0008_0000;
        const BUFFER_LEN: usize = 32768;

        let title: Vec<u16> = "另存为"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let filter: Vec<u16> = "所有文件\0*.*\0\0".encode_utf16().collect();
        let mut buffer: Vec<u16> = vec![0; BUFFER_LEN];
        let clean: String = suggested_name
            .chars()
            .filter(|c| !c.is_control() && *c != '<' && *c != '>' && *c != ':' && *c != '"' && *c != '/' && *c != '\\' && *c != '|' && *c != '?' && *c != '*')
            .take(120)
            .collect();
        let initial = if clean.trim().is_empty() { "导出文件".to_string() } else { clean.trim().to_string() };
        for (i, unit) in initial.encode_utf16().take(BUFFER_LEN - 2).enumerate() {
            buffer[i] = unit;
        }

        let mut ofn = OpenFileNameW {
            l_struct_size: std::mem::size_of::<OpenFileNameW>() as u32,
            hwnd_owner: owner,
            h_instance: std::ptr::null_mut(),
            lpstr_filter: filter.as_ptr(),
            lpstr_custom_filter: std::ptr::null_mut(),
            n_max_cust_filter: 0,
            n_filter_index: 1,
            lpstr_file: buffer.as_mut_ptr(),
            n_max_file: BUFFER_LEN as u32,
            lpstr_file_title: std::ptr::null_mut(),
            n_max_file_title: 0,
            lpstr_initial_dir: std::ptr::null(),
            lpstr_title: title.as_ptr(),
            flags: OFN_EXPLORER | OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_HIDEREADONLY,
            n_file_offset: 0,
            n_file_extension: 0,
            lpstr_def_ext: std::ptr::null(),
            l_cust_data: 0,
            lpfn_hook: std::ptr::null_mut(),
            lp_template_name: std::ptr::null(),
            pv_reserved: std::ptr::null_mut(),
            dw_reserved: 0,
            flags_ex: 0,
        };
        let ok = unsafe { GetSaveFileNameW(&mut ofn) };
        if ok == 0 {
            return Ok(None);
        }
        let len = buffer.iter().position(|&unit| unit == 0).unwrap_or(0);
        let chosen = String::from_utf16_lossy(&buffer[..len]);
        if chosen.is_empty() {
            Ok(None)
        } else {
            Ok(Some(chosen))
        }
    }

    pub struct JobObject {
        handle: *mut c_void,
    }

    unsafe impl Send for JobObject {}
    unsafe impl Sync for JobObject {}

    impl JobObject {
        pub fn new_kill_on_close() -> Option<Self> {
            unsafe {
                let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if handle.is_null() {
                    return None;
                }
                let mut info = JobObjectExtendedLimitInformation::default();
                info.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let ok = SetInformationJobObject(
                    handle,
                    JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
                    (&info as *const JobObjectExtendedLimitInformation).cast::<c_void>(),
                    std::mem::size_of::<JobObjectExtendedLimitInformation>() as u32,
                );
                if ok == 0 {
                    CloseHandle(handle);
                    return None;
                }
                Some(Self { handle })
            }
        }

        pub fn assign(&self, child: &Child) {
            unsafe {
                let _ = AssignProcessToJobObject(self.handle, child.as_raw_handle());
            }
        }
    }

    impl Drop for JobObject {
        fn drop(&mut self) {
            if !self.handle.is_null() {
                unsafe {
                    CloseHandle(self.handle);
                }
                self.handle = std::ptr::null_mut();
            }
        }
    }

    pub fn show_error_dialog(title: &str, message: &str) {
        let wide_title: Vec<u16> = std::ffi::OsStr::new(title)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let wide_msg: Vec<u16> = std::ffi::OsStr::new(message)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                wide_msg.as_ptr(),
                wide_title.as_ptr(),
                MB_OK | MB_ICONERROR | MB_SETFOREGROUND,
            );
        }
    }
}

#[cfg(not(windows))]
mod win {
    pub fn show_error_dialog(title: &str, message: &str) {
        eprintln!("{title}: {message}");
    }

    pub fn pick_save_path(_owner: *mut std::ffi::c_void, _suggested_name: &str) -> Result<Option<String>, String> {
        Err("当前系统不支持系统另存为对话框".into())
    }

    pub fn apply_tool_window_style(_hwnd: *mut std::ffi::c_void) {}
    pub fn set_window_bounds(
        _hwnd: *mut std::ffi::c_void,
        _x: i32,
        _y: i32,
        _width: i32,
        _height: i32,
    ) -> bool {
        false
    }
    pub fn ensure_topmost_noactivate(_hwnd: *mut std::ffi::c_void) {}
    pub fn is_fullscreen_app_active(_pet_hwnd: *mut std::ffi::c_void) -> bool {
        false
    }
}

#[tauri::command]
fn get_desktop_config(
    webview: tauri::Webview,
    state: tauri::State<DesktopState>,
) -> Result<DesktopConfig, String> {
    if webview.label() != "main" {
        return Err("仅主窗口可以读取配置".into());
    }
    Ok(state.config.clone())
}

fn book_origin(url: &tauri::Url) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some("zh.z-library.sk")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
}

#[test]
fn book_window_navigation_is_scoped() {
    let allowed = |s: &str| book_origin(&tauri::Url::parse(s).unwrap());
    assert!(allowed("https://zh.z-library.sk/s/math"));
    for address in [
        "http://zh.z-library.sk/",
        "https://zh.z-library.sk.example.org/",
        "https://name@zh.z-library.sk/",
        "https://zh.z-library.sk:8443/",
        "http://127.0.0.1:5181/",
        "https://tauri.localhost/",
        "file:///example.txt",
    ] {
        assert!(!allowed(address));
    }
}

pub(crate) const STUDY_BROWSER_WINDOW: &str = "study-browser";

// One persistent window for books, articles and videos: no incognito, so WebView2 keeps
// cookies and logins across restarts; navigation is limited to public web origins.
fn open_study_browser_window(
    app: &tauri::AppHandle,
    target: tauri::Url,
    title: &str,
    background: bool,
) -> Result<(), String> {
    study_browser_view::open_shell(app, target, title, background)
}

#[tauri::command]
async fn open_book_browser(webview: tauri::Webview, url: String) -> Result<(), String> {
    let target = tauri::Url::parse(&url).map_err(|_| "地址无效")?;
    if webview.label() != "main"
        || !book_origin(&target)
        || url.len() > 1200
        || !(target.path() == "/" || target.path().starts_with("/s/"))
    {
        return Err("仅允许从主窗口打开找书入口".into());
    }
    open_study_browser_window(webview.app_handle(), target, "找书 · 学习浏览器", false)
}

pub(crate) fn reading_web_origin(url: &tauri::Url) -> bool {
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.as_str().len() > 2048
    {
        return false;
    }
    if let Some(port) = url.port() {
        let standard = (url.scheme() == "http" && port == 80) || (url.scheme() == "https" && port == 443);
        if !standard {
            return false;
        }
    }
    let Some(raw_host) = url.host_str() else {
        return false;
    };
    let host = raw_host.trim_end_matches('.').to_ascii_lowercase();
    if host.is_empty() || host.len() > 253 || host.starts_with('[') {
        return false;
    }
    // Direct IP literals make SSRF/loopback checks error-prone; reading URLs must be named hosts.
    if host.parse::<std::net::Ipv4Addr>().is_ok() {
        return false;
    }
    let labels: Vec<&str> = host.split('.').collect();
    if labels.len() < 2 {
        return false;
    }
    if labels.iter().any(|label| {
        label.is_empty()
            || label.len() > 63
            || label.starts_with('-')
            || label.ends_with('-')
            || !label.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    }) {
        return false;
    }
    if labels.iter().any(|label| {
        matches!(
            *label,
            "localhost"
                | "localdomain"
                | "loopback"
                | "local"
                | "lan"
                | "internal"
                | "home"
                | "arpa"
                | "corp"
                | "intranet"
                | "private"
                | "localnet"
                | "onion"
                | "invalid"
        )
    }) {
        return false;
    }
    let Some(tld) = labels.last() else {
        return false;
    };
    if tld.len() < 2
        || !(tld.chars().all(|c| c.is_ascii_alphabetic())
            || (tld.starts_with("xn--") && tld.len() >= 6))
    {
        return false;
    }
    const WILDCARD_SUFFIXES: [&str; 10] = [
        "nip.io",
        "sslip.io",
        "xip.io",
        "localtest.me",
        "lvh.me",
        "localhost.direct",
        "vcap.me",
        "local.gd",
        "traefik.me",
        "deploy.local",
    ];
    !WILDCARD_SUFFIXES
        .iter()
        .any(|suffix| host == *suffix || host.ends_with(&format!(".{suffix}")))
}

#[test]
fn desk_intent_validation_is_strict() {
    assert!(valid_desk_intent(&json!({ "type": "open_panel" })));
    assert!(valid_desk_intent(&json!({
        "type": "send", "text": "帮我复习", "clientRequestId": "req-1"
    })));
    assert!(valid_desk_intent(&json!({
        "type": "resolve_approval",
        "approvalId": "approval-1",
        "requestId": "request-1",
        "sessionId": "session-1",
        "decision": { "approved": true, "scope": "once" }
    })));
    assert!(valid_desk_intent(&json!({
        "type": "resolve_approval",
        "approvalId": "approval-1",
        "requestId": "request-1",
        "sessionId": "session-1",
        "decision": { "approved": false, "message": "不要写入" }
    })));

    for bad in [
        json!({ "type": "delete_everything" }),
        json!({ "type": "send", "text": "   ", "clientRequestId": "req-1" }),
        json!({ "type": "send", "text": "hi" }),
        json!({ "type": "send", "text": "hi", "clientRequestId": "req-1", "sessionId": 5 }),
        json!({ "type": "stop", "sessionId": "s" }),
        json!({ "type": "retry", "sessionId": "", "turnId": "t" }),
        json!({ "type": "resolve_approval", "approvalId": "a", "requestId": "r", "sessionId": "s",
                "decision": { "approved": true, "scope": "forever" } }),
        json!({ "type": "resolve_approval", "approvalId": "a", "requestId": "r", "sessionId": "s",
                "decision": { "approved": false, "message": 42 } }),
        json!({ "type": "resolve_approval", "approvalId": "a", "requestId": "r", "sessionId": "s",
                "decision": { "approved": "yes" } }),
    ] {
        assert!(!valid_desk_intent(&bad), "should reject {bad}");
    }
}

#[test]
fn only_desk_windows_can_toggle_the_main_window() {
    assert!(desk_can_open_main(PET_WINDOW));
    assert!(desk_can_open_main(PANEL_WINDOW));
    assert!(!desk_can_open_main("main"));
    assert!(!desk_can_open_main("study-browser"));
}

#[test]
fn main_window_toggle_hides_only_when_visible_and_not_minimized() {
    assert_eq!(desk_main_toggle(true, false), DeskMainToggle::Hide);
    assert_eq!(desk_main_toggle(false, false), DeskMainToggle::Show);
    assert_eq!(desk_main_toggle(true, true), DeskMainToggle::Show);
    assert_eq!(desk_main_toggle(false, true), DeskMainToggle::Show);
}

#[test]
fn pet_scale_defaults_to_one_and_clamps_to_supported_range() {
    let mut prefs = IceDeskPrefs::default();
    assert_eq!(normalized_pet_scale(&prefs), 1.0);
    prefs.pet_scale = Some(9.0);
    assert_eq!(normalized_pet_scale(&prefs), PET_SCALE_MAX);
    prefs.pet_scale = Some(0.1);
    assert_eq!(normalized_pet_scale(&prefs), PET_SCALE_MIN);
    prefs.pet_scale = Some(f64::NAN);
    assert_eq!(normalized_pet_scale(&prefs), 1.0);
    prefs.pet_scale = Some(1.25);
    assert_eq!(normalized_pet_scale(&prefs), 1.25);
    assert_eq!(pet_logical_size(&prefs), (PET_WIDTH * 1.25, PET_HEIGHT * 1.25));
}

#[test]
fn pet_scale_bounds_keep_bottom_right_anchor_and_settle_cleanly() {
    let monitor = Some((8.0, 8.0, 1920.0, 1040.0));
    // Pre-expand from 1.0x to 2.0x while scaling to 1.05x: bottom-right stays at (1764, 924).
    let expanded = compute_pet_scale_bounds(1600.0, 700.0, PET_WIDTH, PET_HEIGHT, 0.0, 0.0, 1.05, 2.0, monitor);
    assert!((expanded.target_x + expanded.new_w - 1764.0).abs() < 1e-6);
    assert!((expanded.target_y + expanded.new_h - 924.0).abs() < 1e-6);
    assert_eq!(expanded.anchor_offset_x, 0.0);
    assert_eq!(expanded.anchor_offset_y, 0.0);

    // Settling to 1.3x tightens the window while preserving the exact same bottom-right anchor.
    let settled = compute_pet_scale_bounds(
        expanded.target_x,
        expanded.target_y,
        expanded.new_w,
        expanded.new_h,
        expanded.anchor_offset_x,
        expanded.anchor_offset_y,
        1.3,
        1.3,
        monitor,
    );
    assert!((settled.target_x + settled.new_w - 1764.0).abs() < 1e-6);
    assert!((settled.target_y + settled.new_h - 924.0).abs() < 1e-6);
    assert_eq!(settled.anchor_offset_x, 0.0);
    assert_eq!(settled.anchor_offset_y, 0.0);

    // Near top-left corner, pre-expansion compensates clamped edges via anchor offset instead of jumping.
    let corner = compute_pet_scale_bounds(8.0, 8.0, PET_WIDTH, PET_HEIGHT, 0.0, 0.0, 1.05, 2.0, monitor);
    assert_eq!(corner.target_x, 8.0);
    assert_eq!(corner.target_y, 8.0);
    assert!(corner.anchor_offset_x > 100.0);
    assert!(corner.anchor_offset_y > 100.0);
}

#[test]
fn pet_hit_rects_cover_only_interactive_parts() {
    let button = IceHitRect {
        x: 40.0,
        y: 54.0,
        width: 84.0,
        height: 160.0,
    };
    let rects = vec![button];
    assert!(pet_hit_test(180.0, 250.0, 100.0, 100.0, 1.0, &rects));
    assert!(!pet_hit_test(110.0, 120.0, 100.0, 100.0, 1.0, &rects));
    assert!(!pet_hit_test(250.0, 320.0, 100.0, 100.0, 1.0, &rects));
    // DPI scale converts physical cursor/window offsets to CSS pixels.
    assert!(pet_hit_test(220.0, 325.0, 100.0, 100.0, 1.5, &rects));
    assert!(!pet_hit_test(115.0, 130.0, 100.0, 100.0, 1.5, &rects));
    assert!(!pet_hit_test(180.0, 250.0, 100.0, 100.0, 1.0, &[]));
}

#[test]
fn pet_hit_rect_sanitizer_drops_invalid_and_caps_count() {
    let valid = IceHitRect {
        x: 10.0,
        y: 12.0,
        width: 84.0,
        height: 160.0,
    };
    let invalid = [
        IceHitRect { x: f64::NAN, ..valid },
        IceHitRect { y: f64::INFINITY, ..valid },
        IceHitRect { width: 0.0, ..valid },
        IceHitRect { height: -4.0, ..valid },
    ];
    for rect in invalid {
        assert!(rect.sanitized().is_none(), "should reject {rect:?}");
    }
    let clamped = IceHitRect {
        x: -99_999.0,
        y: 0.0,
        width: 99_999.0,
        height: 5.0,
    }
    .sanitized()
    .unwrap();
    assert_eq!(clamped.x, -IceHitRect::MAX_COORD);
    assert_eq!(clamped.width, IceHitRect::MAX_COORD);

    let many = (0..20).map(|i| IceHitRect { x: i as f64, ..valid }).collect();
    assert_eq!(sanitize_hit_rects(many).len(), MAX_PET_HIT_RECTS);
}

#[test]
fn pet_snapshots_never_carry_answer_bodies_or_approval_params() {
    let snapshot = json!({
        "epoch": 7,
        "seq": 3,
        "surface": "float",
        "panelOpen": true,
        "motion": "talk",
        "activeTurn": {
            "sessionId": "s",
            "turnId": "t",
            "userText": "问题",
            "assistantText": "完整回答正文",
            "phase": "streaming"
        },
        "pendingApproval": {
            "approvalId": "a",
            "requestId": "r",
            "sessionId": "s",
            "capability": "files.request_permission",
            "title": "确认文件操作",
            "params": { "preview": "敏感文件预览" }
        },
        "notice": "approval"
    });

    let safe = pet_safe_snapshot(&snapshot);
    assert_eq!(safe.pointer("/activeTurn/assistantText").and_then(Value::as_str), Some(""));
    assert_eq!(safe.pointer("/activeTurn/userText").and_then(Value::as_str), Some("问题"));
    assert!(safe.get("pendingApproval").is_none());
    assert_eq!(safe.get("notice").and_then(Value::as_str), Some("approval"));

    let patch = json!({ "epoch": 7, "seq": 4, "kind": "turn_text", "sessionId": "s", "turnId": "t", "text": "正文" });
    assert!(pet_safe_patch(&patch).is_none());
    let snapshot_patch = json!({ "epoch": 7, "seq": 5, "kind": "snapshot", "snapshot": snapshot });
    let safe_patch = pet_safe_patch(&snapshot_patch).unwrap();
    assert_eq!(safe_patch.pointer("/snapshot/activeTurn/assistantText").and_then(Value::as_str), Some(""));
    assert!(safe_patch.pointer("/snapshot/pendingApproval").is_none());
    assert_eq!(safe_patch.pointer("/snapshot/seq").and_then(Value::as_u64), Some(3));
}

#[test]
fn reading_window_origin_is_public_only() {
    let allowed = |s: &str| reading_web_origin(&tauri::Url::parse(s).unwrap());
    assert!(allowed("https://www.ruanyifeng.com/blog/2026/12/post.html"));
    assert!(allowed("http://language.chinadaily.com.cn/a/202612/22/WS.html"));
    assert!(allowed("https://sspai.com/post/12345?utm_source=feed"));
    assert!(allowed("https://zh.z-library.sk/s/%E7%BA%BF%E6%80%A7%E4%BB%A3%E6%95%B0"));
    assert!(allowed("https://www.bilibili.com/video/BV1xx411c7mD?t=30"));
    assert!(allowed("https://www.icourse163.org/course/WHUT-1002927001"));
    for address in [
        "http://127.0.0.1:5181/",
        "http://localhost:5191/web-import",
        "http://192.168.1.20/article",
        "http://10.0.0.2/",
        "http://169.254.169.254/latest/meta-data",
        "http://[::1]/",
        "http://2130706433/",
        "file:///C:/Windows/win.ini",
        "javascript:alert(1)",
        "ftp://example.com/file",
        "https://user@example.com/",
        "https://example.com:8443/",
        "https://foo.localhost.direct/",
        "https://thing.internal/",
    ] {
        assert!(!allowed(address), "should reject {address}");
    }
}

fn sanitize_reading_title(title: Option<String>) -> String {
    let cleaned: String = title
        .unwrap_or_default()
        .chars()
        .filter(|ch| !ch.is_control())
        .collect::<String>()
        .trim()
        .chars()
        .take(80)
        .collect();
    if cleaned.is_empty() {
        "学习浏览器".into()
    } else {
        format!("{cleaned} · 学习浏览器")
    }
}

#[tauri::command]
async fn open_reading_browser(
    webview: tauri::Webview,
    url: String,
    title: Option<String>,
    background: Option<bool>,
) -> Result<(), String> {
    let target = tauri::Url::parse(&url).map_err(|_| "地址无效")?;
    if webview.label() != "main" || !reading_web_origin(&target) {
        return Err("仅允许打开公开网页地址".into());
    }
    let window_title = sanitize_reading_title(title);
    open_study_browser_window(
        webview.app_handle(),
        target,
        &window_title,
        background.unwrap_or(false),
    )
}

/// True only for release builds whose updater endpoint is actually configured (not the
/// repo placeholder and not a dev/test build). The frontend asks this before every check so
/// builds without a real update address never touch the network.
#[tauri::command]
fn updater_configured(app: tauri::AppHandle) -> bool {
    if cfg!(debug_assertions) {
        return false;
    }
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|cfg| cfg.get("endpoints"))
        .and_then(|endpoints| endpoints.as_array())
        .map(|list| {
            list.iter().filter_map(|v| v.as_str()).any(|endpoint| {
                let url = endpoint.trim();
                !url.is_empty() && !url.contains("example.invalid")
            })
        })
        .unwrap_or(false)
}

fn workspace_file_source(data_dir: &str, relative: &str) -> Result<PathBuf, String> {
    let raw = relative.trim().replace('\\', "/");
    if raw.is_empty() || raw.len() > 500 || raw.starts_with('/') || raw.contains('\0') {
        return Err("文件路径无效".into());
    }
    let parts: Vec<&str> = raw.split('/').collect();
    if parts.len() > 16 {
        return Err("文件路径无效".into());
    }
    let mut clean = PathBuf::new();
    for part in parts {
        if part.is_empty()
            || part == "."
            || part == ".."
            || part == ".trash"
            || part.ends_with('.')
            || part.ends_with(' ')
            || part
                .chars()
                .any(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') || (c as u32) < 0x20)
        {
            return Err("文件路径无效".into());
        }
        clean.push(part);
    }
    let base = fs::canonicalize(Path::new(data_dir).join("files"))
        .map_err(|_| "Ice 工作区不可用".to_string())?;
    let source = fs::canonicalize(base.join(&clean)).map_err(|_| "文件不存在或已被删除".to_string())?;
    if !source.starts_with(&base) || !fs::metadata(&source).map(|m| m.is_file()).unwrap_or(false) {
        return Err("文件不在 Ice 工作区中".into());
    }
    Ok(source)
}

#[tauri::command]
fn save_workspace_file_as(
    webview: tauri::Webview,
    state: tauri::State<DesktopState>,
    path: String,
    suggested_name: Option<String>,
) -> Result<Option<String>, String> {
    if !matches!(webview.label(), "main" | PANEL_WINDOW) {
        return Err("当前窗口不能保存文件".into());
    }
    let source = workspace_file_source(&state.config.data_dir, &path)?;
    let size = fs::metadata(&source).map(|m| m.len()).unwrap_or(0);
    if size > 25 * 1024 * 1024 {
        return Err("文件超过 25 MB，无法另存".into());
    }
    let name = suggested_name
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| path.rsplit('/').next().unwrap_or("导出文件").to_string());
    #[cfg(windows)]
    let owner = webview
        .window()
        .hwnd()
        .map(|handle| handle.0 as *mut std::ffi::c_void)
        .unwrap_or(std::ptr::null_mut());
    #[cfg(not(windows))]
    let owner = std::ptr::null_mut();
    match win::pick_save_path(owner, &name)? {
        None => Ok(None),
        Some(destination) => {
            fs::copy(&source, &destination).map_err(|e| format!("保存文件失败：{e}"))?;
            Ok(Some(destination))
        }
    }
}

#[tauri::command]
fn read_dropped_file(
    webview: tauri::Webview,
    path: String,
    state: tauri::State<DesktopState>,
) -> Result<tauri::ipc::Response, String> {
    if webview.label() != "main" {
        return Err("仅主窗口可以读取拖入文件".into());
    }
    let raw = PathBuf::from(&path);
    let canonical = fs::canonicalize(&raw).map_err(|_| "无法访问拖入的文件".to_string())?;
    let allowed = state
        .dropped_paths
        .lock()
        .map(|set| set.contains(&canonical))
        .unwrap_or(false);
    if !allowed {
        return Err("只能读取通过窗口拖入的文件".to_string());
    }
    let meta = fs::metadata(&canonical).map_err(|_| "无法读取文件信息".to_string())?;
    if !meta.is_file() {
        return Err("不支持直接拖入文件夹，请拖入具体文件".to_string());
    }
    if meta.len() > MAX_DROPPED_FILE_BYTES {
        return Err("文件超过 200 MB，请压缩或拆分后再导入".to_string());
    }
    let bytes = fs::read(&canonical).map_err(|_| "读取文件内容失败".to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

fn default_data_dir(folder: &str) -> PathBuf {
    if let Ok(profile) = std::env::var("USERPROFILE") {
        return PathBuf::from(profile).join("Documents").join(folder);
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("Documents").join(folder);
    }
    PathBuf::from(folder)
}

struct ChannelProfile {
    data_folder: &'static str,
    data_port: u16,
    gateway_port: u16,
    config_folder: &'static str,
    accounts_folder: Option<&'static str>,
}

fn channel_profile(identifier: &str) -> ChannelProfile {
    if identifier == DEV_IDENTIFIER {
        ChannelProfile {
            data_folder: "LearningOS-Dev-Data",
            data_port: 5201,
            gateway_port: 5200,
            config_folder: "LearningOS-Dev",
            accounts_folder: Some("LearningOS-Dev"),
        }
    } else if identifier == BETA_IDENTIFIER {
        ChannelProfile {
            data_folder: "LearningOS-Beta-Data",
            data_port: BETA_DATA_PORT,
            gateway_port: BETA_GATEWAY_PORT,
            config_folder: "LearningOS-Beta",
            accounts_folder: Some("LearningOS-Beta"),
        }
    } else {
        ChannelProfile {
            data_folder: "LearningOS-Data",
            data_port: DEFAULT_DATA_PORT,
            gateway_port: DEFAULT_GATEWAY_PORT,
            config_folder: "LearningOS",
            accounts_folder: None,
        }
    }
}

fn resolve_data_settings(app: &AppHandle) -> (PathBuf, u16, u16, Option<PathBuf>) {
    let profile = channel_profile(&app.config().identifier);
    let mut data_dir = default_data_dir(profile.data_folder);
    // Dev must never inherit a production port or a custom data directory.
    if app.config().identifier == DEV_IDENTIFIER {
        let accounts = data_dir.join("dev-accounts");
        return (data_dir, profile.data_port, profile.gateway_port, Some(accounts));
    }
    let mut data_port = profile.data_port;
    let gateway_port = std::env::var("LO_GATEWAY_PORT")
        .ok()
        .and_then(|v| v.parse::<u16>().ok())
        .filter(|&p| p > 0)
        .unwrap_or(profile.gateway_port);

    if let Ok(appdata) = std::env::var("APPDATA") {
        let config_path = PathBuf::from(appdata)
            .join(profile.config_folder)
            .join("config.json");
        if let Ok(raw) = fs::read_to_string(&config_path) {
            let trimmed = raw.trim_start_matches('\u{feff}');
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
                if let Some(dir) = val.get("dataDir").and_then(|v| v.as_str()) {
                    let clean = dir.trim();
                    if !clean.is_empty() {
                        data_dir = PathBuf::from(clean);
                    }
                }
                if let Some(port) = val.get("port").and_then(|v| v.as_u64()) {
                    if (1..=65535).contains(&port) {
                        data_port = port as u16;
                    }
                }
            }
        }
    }

    let accounts_dir = profile.accounts_folder.and_then(|folder| {
        std::env::var_os("LOCALAPPDATA").map(|base| PathBuf::from(base).join(folder))
    });
    (data_dir, data_port, gateway_port, accounts_dir)
}

fn companion_shortcut(app: &AppHandle) -> Shortcut {
    if app.config().identifier == BETA_IDENTIFIER {
        Shortcut::new(
            Some(Modifiers::CONTROL | Modifiers::SHIFT | Modifiers::ALT),
            Code::KeyJ,
        )
    } else {
        Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyJ)
    }
}

fn ensure_port_available(port: u16, label: &str) -> Result<(), String> {
    match TcpListener::bind(("127.0.0.1", port)) {
        Ok(listener) => {
            drop(listener);
            Ok(())
        }
        Err(_) => Err(format!(
            "Learning OS 无法启动：{label}端口 {port} 已被占用。\n\n可能已有另一个 Learning OS 正在运行，或被其他程序占用了该端口。为避免学习数据分家，程序不会自动切换端口。\n\n请先关闭已有窗口或释放端口 {port} 后重试。"
        )),
    }
}

fn strip_unc_prefix(path: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        if let Some(s) = path.to_str() {
            if let Some(stripped) = s.strip_prefix(r"\\?\UNC\") {
                return PathBuf::from(format!(r"\\{stripped}"));
            }
            if let Some(stripped) = s.strip_prefix(r"\\?\") {
                return PathBuf::from(stripped);
            }
        }
    }
    path
}

pub(crate) fn find_sidecar_exe(exe_dir: &Path, base_name: &str) -> Option<PathBuf> {
    let candidates = [
        exe_dir.join(format!("{base_name}.exe")),
        exe_dir.join(format!("{base_name}-x86_64-pc-windows-msvc.exe")),
        exe_dir
            .join("binaries")
            .join(format!("{base_name}-x86_64-pc-windows-msvc.exe")),
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(format!("{base_name}-x86_64-pc-windows-msvc.exe")),
    ];
    candidates.into_iter().find(|p| p.is_file()).map(strip_unc_prefix)
}

fn find_server_entry(app: &AppHandle, exe_dir: &Path) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        let dir = strip_unc_prefix(resource_dir);
        candidates.push(dir.join("server").join("index.mjs"));
        candidates.push(dir.join("resources").join("server").join("index.mjs"));
    }
    candidates.push(exe_dir.join("server").join("index.mjs"));
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("server")
            .join("index.mjs"),
    );
    candidates.into_iter().find(|p| p.is_file()).map(strip_unc_prefix)
}

fn port_ready(port: u16) -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    TcpStream::connect_timeout(&addr, Duration::from_millis(80)).is_ok()
}

fn read_valid_token(data_dir: &Path) -> Option<String> {
    let raw = fs::read_to_string(data_dir.join(".token")).ok()?;
    let trimmed = raw.trim();
    if trimmed.len() == 64 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(trimmed.to_string())
    } else {
        None
    }
}

pub(crate) fn spawn_hidden_command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(win::CREATE_NO_WINDOW);
    }
    cmd
}

fn start_sidecars(
    app: &AppHandle,
    data_dir: &Path,
    data_port: u16,
    gateway_port: u16,
    accounts_dir: Option<&Path>,
) -> Result<(Sidecars, String), String> {
    if data_port == gateway_port {
        return Err(format!(
            "Learning OS 配置错误：本地数据端口与网关端口同为 {data_port}，请修改应用配置文件中的端口配置。"
        ));
    }

    ensure_port_available(data_port, "本地数据服务")?;
    ensure_port_available(gateway_port, "本地模型网关")?;

    let exe_path = std::env::current_exe().map_err(|_| "无法定位当前程序路径".to_string())?;
    let exe_dir = exe_path
        .parent()
        .ok_or_else(|| "无法定位程序所在目录".to_string())?;

    let node_exe = find_sidecar_exe(exe_dir, "node")
        .ok_or_else(|| "缺少便携 Node 运行时（node.exe），请重新安装 Learning OS。".to_string())?;
    let gateway_exe = find_sidecar_exe(exe_dir, "LearningOS")
        .ok_or_else(|| "缺少模型网关程序（LearningOS.exe），请重新安装 Learning OS。".to_string())?;
    let server_entry = find_server_entry(app, exe_dir)
        .ok_or_else(|| "缺少本地数据服务脚本（server/index.mjs），请重新安装 Learning OS。".to_string())?;

    let gateway_serve_root = data_dir.join("cache").join("temporary");
    fs::create_dir_all(&gateway_serve_root)
        .map_err(|e| format!("无法创建数据目录 {}：{e}", data_dir.display()))?;

    #[cfg(windows)]
    let job = win::JobObject::new_kill_on_close();

    let mut gateway_cmd = spawn_hidden_command(&gateway_exe);
    gateway_cmd
        .arg("--port")
        .arg(gateway_port.to_string())
        .arg("--gateway-port")
        .arg(gateway_port.to_string())
        .arg("--serve")
        .arg(&gateway_serve_root)
        .arg("--no-browser");
    if let Some(dir) = accounts_dir {
        gateway_cmd.env("LO_ACCOUNT_DIR", dir);
    }
    let mut gateway_child = gateway_cmd
        .spawn()
        .map_err(|e| format!("启动本地模型网关失败：{e}"))?;
    #[cfg(windows)]
    if let Some(ref j) = job {
        j.assign(&gateway_child);
    }

    let mut data_cmd = spawn_hidden_command(&node_exe);
    data_cmd
        .arg(&server_entry)
        .arg("--data")
        .arg(data_dir)
        .arg("--port")
        .arg(data_port.to_string())
        .env("LO_GATEWAY_PORT", gateway_port.to_string());
    // Dev desktop serves the WebView from Vite (5373), not tauri.localhost; let its local
    // service accept that exact origin so AI requests can use the same /ai-forward proxy.
    if app.config().identifier == DEV_IDENTIFIER {
        data_cmd.env("LO_DEV_ORIGIN", "http://127.0.0.1:5373");
    }
    let mut data_child = match data_cmd.spawn() {
        Ok(child) => child,
        Err(e) => {
            let _ = gateway_child.kill();
            let _ = gateway_child.wait();
            return Err(format!("启动本地数据服务失败：{e}"));
        }
    };
    #[cfg(windows)]
    if let Some(ref j) = job {
        j.assign(&data_child);
    }

    let deadline = Instant::now() + Duration::from_secs(8);
    let token = loop {
        if let Ok(Some(status)) = data_child.try_wait() {
            let _ = gateway_child.kill();
            let _ = gateway_child.wait();
            return Err(format!(
                "本地数据服务启动后意外退出（退出码：{}）。请检查端口 {data_port} 与数据目录 {}。",
                status.code().map_or_else(|| "未知".to_string(), |c| c.to_string()),
                data_dir.display()
            ));
        }
        if let Ok(Some(status)) = gateway_child.try_wait() {
            let _ = data_child.kill();
            let _ = data_child.wait();
            return Err(format!(
                "本地模型网关启动后意外退出（退出码：{}）。请检查端口 {gateway_port} 是否可用。",
                status.code().map_or_else(|| "未知".to_string(), |c| c.to_string())
            ));
        }
        if port_ready(data_port) && port_ready(gateway_port) {
            if let Some(tok) = read_valid_token(data_dir) {
                break tok;
            }
        }
        if Instant::now() >= deadline {
            let _ = data_child.kill();
            let _ = data_child.wait();
            let _ = gateway_child.kill();
            let _ = gateway_child.wait();
            return Err(format!(
                "等待本地数据服务（端口 {data_port}）与网关（端口 {gateway_port}）就绪超时，请检查安全软件拦截或端口占用情况。"
            ));
        }
        std::thread::sleep(Duration::from_millis(25));
    };

    Ok((
        Sidecars {
            data_child: Some(data_child),
            gateway_child: Some(gateway_child),
            #[cfg(windows)]
            _job: job,
        },
        token,
    ))
}

fn terminate_child(child: Option<Child>) {
    if let Some(mut child) = child {
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn stop_sidecars_locked(sidecars: &mut Sidecars) {
    terminate_child(sidecars.data_child.take());
    terminate_child(sidecars.gateway_child.take());
    #[cfg(windows)]
    {
        // Closing the kill-on-close job also ends any grandchild processes of the sidecars.
        sidecars._job = None;
    }
}

fn stop_sidecars(state: &DesktopState) {
    if let Ok(mut guard) = state.sidecars.lock() {
        stop_sidecars_locked(&mut guard);
    }
}

fn persist_ice_desk_now(app: &AppHandle) {
    persist_panel_size_now(app);
    if let Some(pet) = app.get_webview_window(PET_WINDOW) {
        save_pet_position_immediate(app, &pet);
    }
}

/// Persist desk state and stop helper processes before the updater launches the installer.
///
/// On Windows `tauri-plugin-updater` starts the NSIS installer and exits with
/// `std::process::exit(0)`, which skips `RunEvent::Exit`; without this the node data service,
/// gateway, and study-browser worker would keep ports and files locked while the new version
/// installs and relaunches.
fn shutdown_for_update(app: &AppHandle) {
    persist_ice_desk_now(app);
    if let Some(browser) = app.try_state::<study_browser::Browser>() {
        browser.close();
    }
    study_browser_view::close_shell(app);
    if let Some(state) = app.try_state::<DesktopState>() {
        stop_sidecars(&state);
    }
}

/// Extracts the first `major.minor.patch` version triple embedded in an installer name.
fn parse_installer_semver(name: &str) -> Option<(u64, u64, u64)> {
    let bytes = name.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if !bytes[i].is_ascii_digit() {
            i += 1;
            continue;
        }
        let start = i;
        while i < bytes.len() && (bytes[i].is_ascii_digit() || bytes[i] == b'.') {
            i += 1;
        }
        let token = &name[start..i];
        let mut parts = token.split('.').filter(|p| !p.is_empty());
        if let (Some(a), Some(b), Some(c)) = (parts.next(), parts.next(), parts.next()) {
            if let (Ok(maj), Ok(min), Ok(pat)) = (a.parse::<u64>(), b.parse::<u64>(), c.parse::<u64>()) {
                return Some((maj, min, pat));
            }
        }
    }
    None
}

fn is_learning_os_installer_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    let has_ext = lower.ends_with(".exe") || lower.ends_with(".msi") || lower.ends_with(".nsis.zip");
    if !has_ext {
        return false;
    }
    lower.starts_with("learning os")
        || lower.starts_with("learningos")
        || lower.starts_with("learning-os")
        || lower.starts_with("learning_os")
        || lower.starts_with("com.learningos.desktop")
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct InstallerCleanupSummary {
    kept: usize,
    removed: usize,
}

/// Cleans up historical Learning OS update installers in the provided controlled directories:
/// keeps the single most recent previous version (for rollback safety) and removes the version
/// before that and all older installers. Unrelated files are never touched.
fn cleanup_old_update_installers_in_dirs(
    dirs: &[PathBuf],
    current_version: &str,
) -> InstallerCleanupSummary {
    let current_ver = parse_installer_semver(current_version);
    struct Candidate {
        path: PathBuf,
        is_dir: bool,
        version: Option<(u64, u64, u64)>,
        modified: std::time::SystemTime,
    }
    let mut candidates: Vec<Candidate> = Vec::new();
    let mut seen_paths: HashSet<PathBuf> = HashSet::new();

    for dir in dirs {
        let Ok(entries) = fs::read_dir(dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            if !seen_paths.insert(path.clone()) {
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            let name = entry.file_name().to_string_lossy().into_owned();
            if meta.is_file() && is_learning_os_installer_file(&name) {
                let version = parse_installer_semver(&name);
                if let (Some(v), Some(cur)) = (version, current_ver) {
                    if v >= cur {
                        continue;
                    }
                }
                let modified = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
                candidates.push(Candidate { path, is_dir: false, version, modified });
            } else if meta.is_dir() {
                let lower = name.to_ascii_lowercase();
                let looks_updater_dir = lower.starts_with("updater-")
                    || lower.starts_with("learning os")
                    || lower.starts_with("learningos")
                    || lower.starts_with("com.learningos.desktop");
                if !looks_updater_dir {
                    continue;
                }
                let Ok(sub_entries) = fs::read_dir(&path) else { continue };
                let children: Vec<_> = sub_entries.flatten().collect();
                if children.is_empty() || children.len() > 4 {
                    continue;
                }
                let matched = children.iter().find(|child| {
                    child.metadata().map(|m| m.is_file()).unwrap_or(false)
                        && is_learning_os_installer_file(&child.file_name().to_string_lossy())
                });
                let Some(installer_child) = matched else { continue };
                let child_name = installer_child.file_name().to_string_lossy().into_owned();
                let version = parse_installer_semver(&child_name).or_else(|| parse_installer_semver(&name));
                if let (Some(v), Some(cur)) = (version, current_ver) {
                    if v >= cur {
                        continue;
                    }
                }
                let modified = installer_child
                    .metadata()
                    .and_then(|m| m.modified())
                    .or_else(|_| meta.modified())
                    .unwrap_or(std::time::UNIX_EPOCH);
                candidates.push(Candidate { path, is_dir: true, version, modified });
            }
        }
    }

    candidates.sort_by(|a, b| {
        b.version
            .cmp(&a.version)
            .then_with(|| b.modified.cmp(&a.modified))
    });

    let mut kept = 0;
    let mut removed = 0;
    for (index, item) in candidates.into_iter().enumerate() {
        if index == 0 {
            kept += 1;
            continue;
        }
        let ok = if item.is_dir {
            fs::remove_dir_all(&item.path).is_ok()
        } else {
            fs::remove_file(&item.path).is_ok()
        };
        if ok {
            removed += 1;
        }
    }
    InstallerCleanupSummary { kept, removed }
}

/// Called by the frontend right before `plugin:updater|install` so the installer runs with
/// no local sidecars or helper windows holding ports and files.
#[tauri::command]
fn prepare_for_update_install(app: AppHandle, webview: tauri::Webview) -> Result<(), String> {
    if webview.label() != "main" {
        return Err("仅主窗口可以准备更新".into());
    }
    shutdown_for_update(&app);
    Ok(())
}

fn summon_companion(app: &AppHandle) {
    if let Some(state) = app.try_state::<IceDeskState>() {
        let hidden = state.prefs.lock().map(|p| p.hidden).unwrap_or(false);
        if hidden {
            set_ice_desk_hidden(app, &state, false);
        }
    }
    if let Some(win) = app.get_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        let _ = win.emit("desktop:open-companion", ());
    }
}

pub fn run() {
    let builder = tauri::Builder::default()
        .manage(study_browser::Browser::default())
        .manage(study_browser_view::ShellState::default())
        .on_permission_request(|_, kind| match kind {
            // The local app only renders Learning OS itself; microphone is requested by the
            // explicit voice-to-text button in input boxes.
            tauri::webview::PermissionKind::Microphone => tauri::webview::PermissionResponse::Allow,
            _ => tauri::webview::PermissionResponse::Default,
        })
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed
                        && shortcut == &companion_shortcut(app)
                    {
                        summon_companion(app);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let (data_dir, data_port, gateway_port, accounts_dir) =
                resolve_data_settings(app.handle());
            let (sidecars, token) = match start_sidecars(
                app.handle(),
                &data_dir,
                data_port,
                gateway_port,
                accounts_dir.as_deref(),
            ) {
                Ok(ok) => ok,
                Err(msg) => {
                    win::show_error_dialog("Learning OS 启动失败", &msg);
                    return Err(msg.into());
                }
            };

            let shortcut = companion_shortcut(app.handle());
            let is_dev = app.config().identifier == DEV_IDENTIFIER;
            let shortcut_registered = !is_dev && app.global_shortcut().register(shortcut).is_ok();
            if !is_dev && !shortcut_registered {
                eprintln!("全局快捷键注册失败，可能已被其他程序占用");
            }

            app.manage(DesktopState {
                config: DesktopConfig {
                    data_port,
                    gateway_port,
                    token,
                    data_dir: data_dir.to_string_lossy().into_owned(),
                    shortcut_registered,
                },
                dropped_paths: Mutex::new(HashSet::new()),
                sidecars: Mutex::new(sidecars),
            });

            let desk_config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| data_dir.join("config"));
            let desk_path = desk_config_dir.join("ice-desk.json");
            let desk_prefs = load_ice_prefs(&desk_path);
            let initial_pet_scale = normalized_pet_scale(&desk_prefs);
            app.manage(IceDeskState {
                prefs: Mutex::new(desk_prefs),
                snapshot: Mutex::new(None),
                hit_rects: Mutex::new(Vec::new()),
                path: desk_path,
                last_position_save: Mutex::new(Instant::now() - Duration::from_secs(5)),
                last_panel_size_save: Mutex::new(Instant::now() - Duration::from_secs(5)),
                pet_dragging: AtomicBool::new(false),
                pet_drag_seq: AtomicU64::new(0),
                pet_scale_preview: AtomicBool::new(false),
                pet_window_scale: Mutex::new(initial_pet_scale),
                pet_anchor_offset: Mutex::new((0.0, 0.0)),
            });
            let desk_state = app.state::<IceDeskState>();
            ensure_ice_windows(app.handle(), &desk_state);
            spawn_pet_hit_test_loop(app.handle().clone());

            if !is_dev {
                let updates_dir = data_dir.join("updates");
                std::thread::spawn(move || {
                    let dirs = [std::env::temp_dir(), updates_dir];
                    let _ = cleanup_old_update_installers_in_dirs(&dirs, env!("CARGO_PKG_VERSION"));
                });
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label();
            match event {
                WindowEvent::CloseRequested { api, .. } if label == "main" => {
                    // Closing the main window quits Learning OS; minimizing keeps the pet alive.
                    api.prevent_close();
                    window.app_handle().exit(0);
                }
                WindowEvent::CloseRequested { api, .. } if label == PET_WINDOW => {
                    api.prevent_close();
                    let app = window.app_handle();
                    if let Some(state) = app.try_state::<IceDeskState>() {
                        set_ice_desk_hidden(app, &state, true);
                    }
                }
                WindowEvent::CloseRequested { api, .. } if label == PANEL_WINDOW => {
                    api.prevent_close();
                    let app = window.app_handle();
                    hide_panel(app);
                    let _ = app.emit_to(
                        EventTarget::webview_window("main"),
                        "ice-desk:intent",
                        json!({ "type": "close_panel" }),
                    );
                }
                WindowEvent::Moved(position) if label == PET_WINDOW => {
                    save_pet_position_from_window(window, position);
                }
                WindowEvent::Resized(size) if label == PANEL_WINDOW => {
                    let app = window.app_handle();
                    if let Some(state) = app.try_state::<IceDeskState>() {
                        let scale = window.scale_factor().unwrap_or(1.0).max(0.5);
                        if update_panel_size_prefs(
                            &state,
                            size.width as f64 / scale,
                            size.height as f64 / scale,
                        ) {
                            let should_write = state
                                .last_panel_size_save
                                .lock()
                                .map(|mut last| {
                                    if last.elapsed() >= Duration::from_millis(250) {
                                        *last = Instant::now();
                                        true
                                    } else {
                                        false
                                    }
                                })
                                .unwrap_or(false);
                            if should_write {
                                persist_ice_prefs(&state);
                            }
                        }
                    }
                }
                WindowEvent::Destroyed if label == STUDY_BROWSER_WINDOW => {
                    study_browser_view::clear_window_state(window.app_handle());
                }
                WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) if label == "main" => {
                    let state = window.state::<DesktopState>();
                    if let Ok(mut guard) = state.dropped_paths.lock() {
                        if guard.len() > 256 {
                            guard.clear();
                        }
                        for p in paths {
                            if let Ok(canon) = fs::canonicalize(p) {
                                guard.insert(canon);
                            }
                        }
                    };
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            study_browser::study_browser_call,
            study_browser_view::study_browser_open,
            study_browser_view::study_browser_navigate,
            study_browser_view::study_browser_set_bounds,
            study_browser_view::study_browser_set_visible,
            study_browser_view::study_browser_action,
            study_browser_view::study_browser_eval,
            study_browser_view::study_browser_shell_target,
            study_browser_view::study_browser_close,
            study_browser_view::study_browser_status,
            get_desktop_config,
            hfut_helper::probe_hfut_ai4s_helper,
            open_book_browser,
            open_reading_browser,
            read_dropped_file,
            save_workspace_file_as,
            updater_configured,
            prepare_for_update_install,
            ice_desk_get_state,
            ice_desk_snapshot,
            ice_desk_publish,
            ice_desk_intent,
            ice_desk_open_main,
            ice_desk_toggle_main,
            ice_desk_set_hidden,
            ice_desk_set_hit_rects,
            ice_desk_start_pet_drag,
            ice_desk_set_pet_scale
        ]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building Learning OS");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            shutdown_for_update(app_handle);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stopping_sidecars_kills_children_and_is_idempotent() {
        #[cfg(windows)]
        fn sleeper() -> Child {
            Command::new("cmd")
                .args(["/C", "ping", "-n", "30", "127.0.0.1"])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .expect("spawn test child")
        }
        #[cfg(not(windows))]
        fn sleeper() -> Child {
            Command::new("sh")
                .args(["-c", "sleep 30"])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .expect("spawn test child")
        }

        let mut sidecars = Sidecars {
            data_child: Some(sleeper()),
            gateway_child: Some(sleeper()),
            #[cfg(windows)]
            _job: None,
        };
        let started = Instant::now();
        stop_sidecars_locked(&mut sidecars);
        stop_sidecars_locked(&mut sidecars);
        assert!(sidecars.data_child.is_none());
        assert!(sidecars.gateway_child.is_none());
        // Waiting on the killed children must not block for the full sleep.
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn workspace_file_source_only_allows_files_inside_the_workspace() {
        let base = std::env::temp_dir().join(format!(
            "learning-os-workspace-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        fs::create_dir_all(base.join("files/sub")).unwrap();
        fs::write(base.join("files/sub/a.md"), "hello").unwrap();
        fs::write(base.join("outside.md"), "secret").unwrap();
        let data = base.to_string_lossy().to_string();

        assert!(workspace_file_source(&data, "sub/a.md").is_ok());
        assert!(workspace_file_source(&data, "..\\outside.md").is_err());
        assert!(workspace_file_source(&data, "sub/../../outside.md").is_err());
        assert!(workspace_file_source(&data, "missing.md").is_err());
        assert!(workspace_file_source(&data, "sub").is_err());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn pet_position_guard_rejects_minimized_and_clamps_to_work_area() {
        assert!(is_bogus_pet_position(-32000.0, -32000.0));
        assert!(is_bogus_pet_position(f64::NAN, 100.0));
        assert!(is_bogus_pet_position(100.0, f64::INFINITY));
        assert!(!is_bogus_pet_position(-1920.0, 0.0));
        assert!(!is_bogus_pet_position(522.0, 0.0));

        // Single monitor work area (0, 0, 1920x1040)
        let single = [(0.0, 0.0, 1920.0, 1040.0)];
        assert_eq!(clamp_pet_rect_to_bounds(-120.0, -40.0, 164.0, 224.0, &single), (0.0, 0.0));
        assert_eq!(
            clamp_pet_rect_to_bounds(2200.0, 1200.0, 164.0, 224.0, &single),
            (1756.0, 816.0)
        );
        assert_eq!(clamp_pet_rect_to_bounds(522.0, 0.0, 164.0, 224.0, &single), (522.0, 0.0));

        // Multi-monitor: dragging into right monitor clamps within that monitor.
        let dual = [(0, 0, 2560, 1528), (2560, 0, 1920, 1040)];
        assert_eq!(
            clamp_pet_physical_position(2800, 1200, 246, 336, &dual),
            (2800, 704)
        );
        assert_eq!(
            clamp_pet_physical_position(4600, -50, 246, 336, &dual),
            (4234, 0)
        );
    }

    #[test]
    fn cleanup_old_update_installers_keeps_only_previous_version_and_preserves_unrelated_files() {
        let base = std::env::temp_dir().join(format!(
            "learning-os-updater-clean-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        fs::create_dir_all(&base).unwrap();
        let files = [
            "Learning OS_319.1.1_x64-setup.exe",
            "Learning OS_319.1.2_x64-setup.exe",
            "Learning OS_319.1.3_x64-setup.exe",
            "Learning OS_319.1.4_x64-setup.exe",
            "Learning OS_319.1.5_x64-setup.exe",
            "other-app-1.0.0.exe",
        ];
        for name in files {
            fs::write(base.join(name), "dummy").unwrap();
        }
        // Also simulate two updater temp subdirectories holding older versions.
        let dir_old = base.join("updater-old-a");
        let dir_older = base.join("updater-old-b");
        fs::create_dir_all(&dir_old).unwrap();
        fs::create_dir_all(&dir_older).unwrap();
        fs::write(dir_old.join("Learning OS_319.1.0_x64-setup.exe"), "dummy").unwrap();
        fs::write(dir_older.join("Learning OS_319.0.9_x64-setup.exe"), "dummy").unwrap();

        let summary = cleanup_old_update_installers_in_dirs(&[base.clone()], "319.1.5");
        assert_eq!(summary, InstallerCleanupSummary { kept: 1, removed: 5 });

        // Previous version (319.1.4), current version (319.1.5), and unrelated file stay intact.
        assert!(base.join("Learning OS_319.1.4_x64-setup.exe").exists());
        assert!(base.join("Learning OS_319.1.5_x64-setup.exe").exists());
        assert!(base.join("other-app-1.0.0.exe").exists());
        // Version before previous (319.1.3) and all older files/dirs are removed.
        assert!(!base.join("Learning OS_319.1.3_x64-setup.exe").exists());
        assert!(!base.join("Learning OS_319.1.2_x64-setup.exe").exists());
        assert!(!base.join("Learning OS_319.1.1_x64-setup.exe").exists());
        assert!(!dir_old.exists());
        assert!(!dir_older.exists());

        // Re-running with only the single previous version keeps it untouched.
        let second = cleanup_old_update_installers_in_dirs(&[base.clone()], "319.1.5");
        assert_eq!(second, InstallerCleanupSummary { kept: 1, removed: 0 });
        assert!(base.join("Learning OS_319.1.4_x64-setup.exe").exists());

        let _ = fs::remove_dir_all(&base);
    }
}
