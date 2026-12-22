mod study_browser;
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const DEFAULT_DATA_PORT: u16 = 5181;
const DEFAULT_GATEWAY_PORT: u16 = 5180;
// Beta builds run alongside the stable install without sharing ports, data or config.
const BETA_DATA_PORT: u16 = 5191;
const BETA_GATEWAY_PORT: u16 = 5190;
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

    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(
            h_wnd: *mut c_void,
            lp_text: *const u16,
            lp_caption: *const u16,
            u_type: u32,
        ) -> i32;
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
    let app = webview.app_handle();
    if let Some(win) = app.get_webview_window("books") {
        win.navigate(target).map_err(|e| e.to_string())?;
        win.unminimize().map_err(|e| e.to_string())?;
        return win.set_focus().map_err(|e| e.to_string());
    }
    tauri::WebviewWindowBuilder::new(app, "books", tauri::WebviewUrl::External(target))
        .title("找书 · zh.z-library.sk")
        .inner_size(1040.0, 760.0)
        .incognito(true)
        .on_navigation(book_origin)
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn reading_web_origin(url: &tauri::Url) -> bool {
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
fn reading_window_origin_is_public_only() {
    let allowed = |s: &str| reading_web_origin(&tauri::Url::parse(s).unwrap());
    assert!(allowed("https://www.ruanyifeng.com/blog/2026/12/post.html"));
    assert!(allowed("http://language.chinadaily.com.cn/a/202612/22/WS.html"));
    assert!(allowed("https://sspai.com/post/12345?utm_source=feed"));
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
        "阅读".into()
    } else {
        format!("{cleaned} · 阅读")
    }
}

#[tauri::command]
async fn open_reading_browser(
    webview: tauri::Webview,
    url: String,
    title: Option<String>,
) -> Result<(), String> {
    let target = tauri::Url::parse(&url).map_err(|_| "地址无效")?;
    if webview.label() != "main" || !reading_web_origin(&target) {
        return Err("仅允许打开公开文章地址".into());
    }
    let window_title = sanitize_reading_title(title);
    let app = webview.app_handle();
    if let Some(win) = app.get_webview_window("reading-browser") {
        win.navigate(target).map_err(|e| e.to_string())?;
        win.set_title(&window_title).map_err(|e| e.to_string())?;
        win.unminimize().map_err(|e| e.to_string())?;
        return win.set_focus().map_err(|e| e.to_string());
    }
    tauri::WebviewWindowBuilder::new(app, "reading-browser", tauri::WebviewUrl::External(target))
        .title(window_title)
        .inner_size(1120.0, 820.0)
        .on_navigation(reading_web_origin)
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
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
    if identifier == BETA_IDENTIFIER {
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

fn find_sidecar_exe(exe_dir: &Path, base_name: &str) -> Option<PathBuf> {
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

fn spawn_hidden_command(program: &Path) -> Command {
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

fn stop_sidecars(state: &DesktopState) {
    if let Ok(mut guard) = state.sidecars.lock() {
        if let Some(mut child) = guard.data_child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        if let Some(mut child) = guard.gateway_child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn summon_companion(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        let _ = win.emit("desktop:open-companion", ());
    }
}

pub fn run() {
    let builder = tauri::Builder::default()
        .manage(study_browser::Browser::default())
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
            let shortcut_registered = app.global_shortcut().register(shortcut).is_ok();
            if !shortcut_registered {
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

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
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
        })
        .invoke_handler(tauri::generate_handler![
            study_browser::study_browser_call,
            get_desktop_config,
            open_book_browser,
            open_reading_browser,
            read_dropped_file,
            updater_configured
        ]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building Learning OS");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<DesktopState>();
            app_handle.state::<study_browser::Browser>().close();
            stop_sidecars(&state);
        }
    });
}
