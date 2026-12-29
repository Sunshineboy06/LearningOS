use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileRuntimeInfo {
    pub platform: &'static str,
    pub version: &'static str,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct P2pTunnelConfig {
    pub network_name: String,
    pub network_secret: String,
    pub client_virtual_ip: String,
    pub pc_virtual_ip: String,
    pub pc_companion_port: u16,
    pub local_forward_port: u16,
    pub peers: Vec<String>,
    #[serde(default)]
    pub hostname: Option<String>,
    #[serde(default)]
    pub force_restart: Option<bool>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct P2pTunnelStatus {
    pub available: bool,
    pub running: bool,
    pub connected: bool,
    pub forward_ready: bool,
    pub local_url: Option<String>,
    pub client_virtual_ip: Option<String>,
    pub network_name: Option<String>,
    pub binary_path: Option<String>,
    pub last_error: Option<String>,
    pub recent_logs: Vec<String>,
    pub started_at_ms: Option<u64>,
}

struct P2pState {
    child: Option<Child>,
    running: bool,
    connected: bool,
    forward_ready: bool,
    local_url: Option<String>,
    client_virtual_ip: Option<String>,
    network_name: Option<String>,
    config_signature: Option<String>,
    last_error: Option<String>,
    recent_logs: Vec<String>,
    started_at_ms: Option<u64>,
}

impl Default for P2pState {
    fn default() -> Self {
        Self {
            child: None,
            running: false,
            connected: false,
            forward_ready: false,
            local_url: None,
            client_virtual_ip: None,
            network_name: None,
            config_signature: None,
            last_error: None,
            recent_logs: Vec::new(),
            started_at_ms: None,
        }
    }
}

fn now_epoch_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn p2p_state() -> &'static Arc<Mutex<P2pState>> {
    static STATE: OnceLock<Arc<Mutex<P2pState>>> = OnceLock::new();
    STATE.get_or_init(|| Arc::new(Mutex::new(P2pState::default())))
}

/// Locate the bundled `libeasytier_core.so` executable inside Android's `nativeLibraryDir`.
/// Reading `/proc/self/maps` for our own `liblearningos_lib.so` gives the exact extracted
/// native library directory without requiring JNI boilerplate, and Android grants `exec`
/// permission on that directory under SELinux W^X rules when `extractNativeLibs="true"`.
fn find_easytier_binary() -> Option<PathBuf> {
    if let Ok(maps) = std::fs::read_to_string("/proc/self/maps") {
        for line in maps.lines() {
            if let Some(pos) = line.find('/') {
                let path_str = line[pos..].trim();
                if path_str.ends_with(".so")
                    && (path_str.ends_with("liblearning_os_lib.so")
                        || path_str.ends_with("liblearningos_lib.so")
                        || path_str.contains("/com.learningos.android"))
                {
                    let lib_path = PathBuf::from(path_str);
                    if let Some(dir) = lib_path.parent() {
                        let candidate = dir.join("libeasytier_core.so");
                        if candidate.is_file() {
                            return Some(candidate);
                        }
                    }
                }
            }
        }
    }
    // Fallback for local ADB development testing
    let dev_fallback = PathBuf::from("/data/local/tmp/easytier-core");
    if dev_fallback.is_file() {
        return Some(dev_fallback);
    }
    None
}

fn is_safe_ident(value: &str, min_len: usize, max_len: usize) -> bool {
    let len = value.len();
    len >= min_len
        && len <= max_len
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn is_valid_ipv4(value: &str) -> bool {
    value.parse::<std::net::Ipv4Addr>().is_ok()
}

fn is_valid_peer_uri(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > 200 {
        return false;
    }
    let prefixes = ["tcp://", "udp://", "wg://", "ws://", "wss://", "quic://", "faketcp://"];
    if !prefixes.iter().any(|p| trimmed.starts_with(p)) {
        return false;
    }
    trimmed
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'/' | b'.' | b'-' | b'_' | b'[' | b']'))
}

fn snapshot_status(guard: &mut P2pState) -> P2pTunnelStatus {
    // Reap exited child if it terminated on its own
    if let Some(child) = guard.child.as_mut() {
        if let Ok(Some(exit)) = child.try_wait() {
            guard.child = None;
            guard.running = false;
            guard.connected = false;
            guard.forward_ready = false;
            guard.started_at_ms = None;
            if !exit.success() && guard.last_error.is_none() {
                guard.last_error = Some(format!("P2P 进程已退出 ({exit})"));
            }
        }
    }
    let bin = find_easytier_binary();
    P2pTunnelStatus {
        available: bin.is_some(),
        running: guard.running,
        connected: guard.connected,
        forward_ready: guard.forward_ready,
        local_url: guard.local_url.clone(),
        client_virtual_ip: guard.client_virtual_ip.clone(),
        network_name: guard.network_name.clone(),
        binary_path: bin.map(|p| p.to_string_lossy().into_owned()),
        last_error: guard.last_error.clone(),
        recent_logs: guard.recent_logs.clone(),
        started_at_ms: guard.started_at_ms,
    }
}

fn stop_locked(guard: &mut P2pState) {
    if let Some(mut child) = guard.child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    guard.running = false;
    guard.connected = false;
    guard.forward_ready = false;
    guard.config_signature = None;
    guard.started_at_ms = None;
}

#[tauri::command]
fn get_mobile_runtime_info() -> MobileRuntimeInfo {
    MobileRuntimeInfo {
        platform: std::env::consts::OS,
        version: env!("CARGO_PKG_VERSION"),
    }
}

#[tauri::command]
fn get_p2p_tunnel_status() -> P2pTunnelStatus {
    let state = p2p_state();
    let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
    snapshot_status(&mut guard)
}

#[tauri::command]
fn stop_p2p_tunnel() -> P2pTunnelStatus {
    let state = p2p_state();
    let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
    stop_locked(&mut guard);
    guard.last_error = None;
    snapshot_status(&mut guard)
}

#[tauri::command]
fn start_p2p_tunnel(config: P2pTunnelConfig) -> Result<P2pTunnelStatus, String> {
    if !is_safe_ident(&config.network_name, 4, 64) {
        return Err("P2P 网络名称无效".to_string());
    }
    if !is_safe_ident(&config.network_secret, 8, 128) {
        return Err("P2P 网络密钥无效".to_string());
    }
    if !is_valid_ipv4(&config.client_virtual_ip) || !is_valid_ipv4(&config.pc_virtual_ip) {
        return Err("P2P 虚拟 IP 配置无效".to_string());
    }
    if config.pc_companion_port == 0 || config.local_forward_port == 0 {
        return Err("P2P 端口配置无效".to_string());
    }
    let clean_peers: Vec<String> = config
        .peers
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| is_valid_peer_uri(s))
        .take(8)
        .collect();
    if clean_peers.is_empty() {
        return Err("缺少有效的 P2P 打洞节点地址".to_string());
    }

    let binary = find_easytier_binary()
        .ok_or_else(|| "当前安装包未内置 EasyTier P2P 核心组件".to_string())?;

    let safe_hostname: String = config
        .hostname
        .as_deref()
        .unwrap_or("lo-android")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(32)
        .collect();
    let safe_hostname = if safe_hostname.is_empty() {
        "lo-android".to_string()
    } else {
        safe_hostname
    };

    let sig = format!(
        "{}|{}|{}|{}|{}|{}|{}|{}",
        config.network_name,
        config.network_secret,
        config.client_virtual_ip,
        config.pc_virtual_ip,
        config.pc_companion_port,
        config.local_forward_port,
        safe_hostname,
        clean_peers.join(",")
    );

    let state = p2p_state();
    let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());

    // Reuse existing live tunnel when config is unchanged unless caller requested restart
    let already_live = if let Some(child) = guard.child.as_mut() {
        matches!(child.try_wait(), Ok(None))
    } else {
        false
    };
    if already_live
        && !config.force_restart.unwrap_or(false)
        && guard.config_signature.as_deref() == Some(sig.as_str())
    {
        return Ok(snapshot_status(&mut guard));
    }

    stop_locked(&mut guard);
    guard.recent_logs.clear();

    let mut args: Vec<String> = vec![
        "--no-tun".to_string(),
        "--bind-device".to_string(),
        "false".to_string(),
        "--no-listener".to_string(),
        "--hostname".to_string(),
        safe_hostname,
        "--ipv4".to_string(),
        format!("{}/24", config.client_virtual_ip),
        "--network-name".to_string(),
        config.network_name.clone(),
        "--network-secret".to_string(),
        config.network_secret.clone(),
        "--console-log-level".to_string(),
        "info".to_string(),
        "--port-forward".to_string(),
        format!(
            "tcp://127.0.0.1:{}/{}:{}",
            config.local_forward_port, config.pc_virtual_ip, config.pc_companion_port
        ),
    ];
    for peer in &clean_peers {
        args.push("-p".to_string());
        args.push(peer.clone());
    }

    let mut child = Command::new(&binary)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("启动内置 P2P 核心失败: {e}"))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    guard.child = Some(child);
    guard.running = true;
    guard.connected = false;
    guard.forward_ready = false;
    guard.started_at_ms = Some(now_epoch_ms());
    guard.local_url = Some(format!("http://127.0.0.1:{}", config.local_forward_port));
    guard.client_virtual_ip = Some(config.client_virtual_ip);
    guard.network_name = Some(config.network_name);
    guard.config_signature = Some(sig);
    guard.last_error = None;

    let status = snapshot_status(&mut guard);
    drop(guard);

    let spawn_reader = |stream: Box<dyn std::io::Read + Send>, shared: Arc<Mutex<P2pState>>| {
        std::thread::spawn(move || {
            let reader = BufReader::new(stream);
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(mut st) = shared.lock() {
                    let trimmed: String = line.trim().chars().take(160).collect();
                    if !trimmed.is_empty() {
                        if st.recent_logs.len() >= 8 {
                            st.recent_logs.remove(0);
                        }
                        st.recent_logs.push(trimmed);
                    }
                    if line.contains("port forward added") {
                        st.forward_ready = true;
                    }
                    if line.contains("new peer connection added")
                        || line.contains("manual reconnect succeeded")
                        || line.contains("new peer added")
                    {
                        st.connected = true;
                        st.last_error = None;
                    } else if line.contains("ERROR ") && !st.connected {
                        let clipped: String = line.chars().take(180).collect();
                        st.last_error = Some(clipped);
                    }
                }
            }
        });
    };

    if let Some(out) = stdout {
        spawn_reader(Box::new(out), Arc::clone(state));
    }
    if let Some(err) = stderr {
        spawn_reader(Box::new(err), Arc::clone(state));
    }

    Ok(status)
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_mobile_runtime_info,
            start_p2p_tunnel,
            stop_p2p_tunnel,
            get_p2p_tunnel_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running Learning OS mobile");
}
