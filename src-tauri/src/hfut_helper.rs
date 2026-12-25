use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::time::{Duration, Instant};

const HELPER_APP: &str = "hfut-ai4s-helper";
const HELPER_NAME: &str = "合肥工业大学AI4S使用助手";
const RUNTIME_DIR: &str = "cn.edu.hfut.ai4s-helper";
const FALLBACK_PORTS: std::ops::RangeInclusive<u16> = 8787..=8792;
const MAX_RESPONSE_BYTES: usize = 256 * 1024;
const TOTAL_PROBE_TIMEOUT: Duration = Duration::from_millis(1200);

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HfutHelperProbe {
    pub app: String,
    pub name: String,
    pub version: String,
    pub ready: bool,
    pub session_state: String,
    pub base_url: String,
    pub api_key: String,
    pub has_api_key: bool,
    pub default_model: String,
    pub models: Vec<String>,
    pub updated_at: String,
    pub port: u16,
}

#[derive(Debug, Default, Deserialize)]
struct RuntimeFile {
    app: Option<String>,
    sync_url: Option<String>,
    port: Option<u16>,
    base_url: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct HttpTarget {
    host: String,
    port: u16,
    path: String,
}

fn runtime_path() -> Option<PathBuf> {
    if let Some(appdata) = std::env::var_os("APPDATA") {
        return Some(
            PathBuf::from(appdata)
                .join(RUNTIME_DIR)
                .join("runtime.json"),
        );
    }
    std::env::var_os("HOME").map(|home| {
        PathBuf::from(home)
            .join(".config")
            .join(RUNTIME_DIR)
            .join("runtime.json")
    })
}

fn read_runtime_file(path: &PathBuf) -> Option<RuntimeFile> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > 64 * 1024 {
        return None;
    }
    let raw = std::fs::read_to_string(path).ok()?;
    let trimmed = raw.trim_start_matches('\u{feff}');
    serde_json::from_str::<RuntimeFile>(trimmed).ok()
}

fn parse_loopback_url(raw: &str) -> Option<HttpTarget> {
    let trimmed = raw.trim();
    let rest = trimmed.strip_prefix("http://")?;
    if rest.is_empty() || rest.len() > 512 || rest.contains('\r') || rest.contains('\n') || rest.contains(' ') {
        return None;
    }
    let (authority, path) = match rest.find('/') {
        Some(index) => (&rest[..index], &rest[index..]),
        None => (rest, "/"),
    };
    if authority.contains('@') || authority.contains('?') || authority.contains('#') {
        return None;
    }
    let (host, port) = match authority.rsplit_once(':') {
        Some((host, port)) => (host, port.parse::<u16>().ok()?),
        None => (authority, 80u16),
    };
    let host_lower = host.to_ascii_lowercase();
    if !matches!(host_lower.as_str(), "127.0.0.1" | "localhost") || port == 0 {
        return None;
    }
    Some(HttpTarget {
        host: host_lower,
        port,
        path: path.to_string(),
    })
}

fn runtime_sync_target(runtime: &RuntimeFile) -> Option<HttpTarget> {
    let app_ok = runtime
        .app
        .as_deref()
        .map_or(true, |app| app == HELPER_APP);
    if !app_ok {
        return None;
    }
    if let Some(target) = runtime.sync_url.as_deref().and_then(parse_loopback_url) {
        return Some(target);
    }
    if let Some(port) = runtime.port.filter(|&port| port > 0) {
        return Some(HttpTarget {
            host: "127.0.0.1".into(),
            port,
            path: "/local/sync".into(),
        });
    }
    runtime
        .base_url
        .as_deref()
        .and_then(parse_loopback_url)
        .map(|mut target| {
            target.path = "/local/sync".into();
            target
        })
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

fn header_block(response: &[u8]) -> Option<(String, &[u8])> {
    let split = find_subslice(response, b"\r\n\r\n")?;
    let head = String::from_utf8_lossy(&response[..split]).to_ascii_lowercase();
    Some((head, &response[split + 4..]))
}

fn header_value<'a>(head: &'a str, name: &str) -> Option<&'a str> {
    head.lines().find_map(|line| {
        let (key, value) = line.split_once(':')?;
        if key.trim() == name {
            Some(value.trim())
        } else {
            None
        }
    })
}

fn response_complete(response: &[u8]) -> bool {
    let Some((head, body)) = header_block(response) else {
        return false;
    };
    if let Some(length) = header_value(&head, "content-length").and_then(|value| value.parse::<usize>().ok()) {
        return body.len() >= length;
    }
    if header_value(&head, "transfer-encoding").is_some_and(|value| value.contains("chunked")) {
        return body.ends_with(b"0\r\n\r\n");
    }
    false
}

fn decode_chunked(mut data: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    loop {
        let line_end = find_subslice(data, b"\r\n")?;
        let size_line = std::str::from_utf8(&data[..line_end]).ok()?;
        let size_hex = size_line.split(';').next()?.trim();
        let size = usize::from_str_radix(size_hex, 16).ok()?;
        data = &data[line_end + 2..];
        if size == 0 {
            break;
        }
        if data.len() < size + 2 || out.len() + size > MAX_RESPONSE_BYTES {
            return None;
        }
        out.extend_from_slice(&data[..size]);
        data = &data[size + 2..];
    }
    Some(out)
}

fn http_get_json(target: &HttpTarget, connect_timeout: Duration, io_timeout: Duration) -> Option<Value> {
    let ip_host = if target.host == "localhost" {
        "127.0.0.1"
    } else {
        target.host.as_str()
    };
    let addr: SocketAddr = format!("{ip_host}:{}", target.port).parse().ok()?;
    let mut stream = TcpStream::connect_timeout(&addr, connect_timeout).ok()?;
    let _ = stream.set_read_timeout(Some(io_timeout));
    let _ = stream.set_write_timeout(Some(io_timeout));
    let request = format!(
        "GET {} HTTP/1.1\r\nHost: {}:{}\r\nAccept: application/json\r\nConnection: close\r\nUser-Agent: LearningOS\r\n\r\n",
        target.path, target.host, target.port
    );
    stream.write_all(request.as_bytes()).ok()?;
    let _ = stream.flush();

    let mut response = Vec::new();
    let mut buffer = [0u8; 4096];
    loop {
        match stream.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => {
                response.extend_from_slice(&buffer[..read]);
                if response.len() > MAX_RESPONSE_BYTES {
                    return None;
                }
                if response_complete(&response) {
                    break;
                }
            }
            Err(_) => break,
        }
    }

    let (head, body) = header_block(&response)?;
    let status_line = head.lines().next()?;
    let status = status_line.split_whitespace().nth(1)?.parse::<u16>().ok()?;
    if !(200..300).contains(&status) {
        return None;
    }
    let payload = if header_value(&head, "transfer-encoding").is_some_and(|value| value.contains("chunked")) {
        decode_chunked(body)?
    } else if let Some(length) = header_value(&head, "content-length").and_then(|value| value.parse::<usize>().ok()) {
        body.get(..length.min(body.len()))?.to_vec()
    } else {
        body.to_vec()
    };
    serde_json::from_str::<Value>(&String::from_utf8_lossy(&payload)).ok()
}

fn string_field(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string()
}

fn probe_from_sync(value: &Value, fallback_port: Option<u16>) -> Option<HfutHelperProbe> {
    if value.get("app").and_then(Value::as_str) != Some(HELPER_APP) {
        return None;
    }
    let api_key = string_field(value, "api_key");
    let has_api_key = value
        .get("has_api_key")
        .and_then(Value::as_bool)
        .unwrap_or_else(|| !api_key.is_empty());
    let parsed_base = parse_loopback_url(&string_field(value, "base_url"));
    let port = value
        .get("port")
        .and_then(Value::as_u64)
        .and_then(|port| u16::try_from(port).ok())
        .or(parsed_base.as_ref().map(|target| target.port))
        .or(fallback_port)?;
    let base_url = match parsed_base {
        Some(target) => format!("http://{}:{}/v1", target.host, target.port),
        None => format!("http://127.0.0.1:{port}/v1"),
    };
    let models = value
        .get("models")
        .and_then(Value::as_array)
        .map(|list| {
            let mut out: Vec<String> = Vec::new();
            for item in list {
                if let Some(model) = item.as_str() {
                    let clean = model.trim();
                    if !clean.is_empty() && !out.iter().any(|existing| existing == clean) {
                        out.push(clean.to_string());
                    }
                }
            }
            out
        })
        .unwrap_or_default();
    let name = string_field(value, "name");
    Some(HfutHelperProbe {
        app: HELPER_APP.into(),
        name: if name.is_empty() { HELPER_NAME.into() } else { name },
        version: string_field(value, "version"),
        ready: value.get("ready").and_then(Value::as_bool).unwrap_or(false),
        session_state: string_field(value, "session_state"),
        base_url,
        api_key,
        has_api_key,
        default_model: string_field(value, "default_model"),
        models,
        updated_at: string_field(value, "updated_at"),
        port,
    })
}

pub(crate) fn probe_blocking() -> Option<HfutHelperProbe> {
    let deadline = Instant::now() + TOTAL_PROBE_TIMEOUT;
    let mut targets: Vec<HttpTarget> = Vec::new();
    if let Some(path) = runtime_path() {
        if let Some(runtime) = read_runtime_file(&path) {
            if let Some(target) = runtime_sync_target(&runtime) {
                targets.push(target);
            }
        }
    }
    for port in FALLBACK_PORTS {
        if targets.iter().any(|target| target.port == port) {
            continue;
        }
        targets.push(HttpTarget {
            host: "127.0.0.1".into(),
            port,
            path: "/local/sync".into(),
        });
    }
    for (index, target) in targets.iter().enumerate() {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            break;
        }
        let connect_timeout = remaining.min(if index == 0 {
            Duration::from_millis(250)
        } else {
            Duration::from_millis(120)
        });
        let io_timeout = remaining.min(Duration::from_millis(700));
        let Some(value) = http_get_json(target, connect_timeout, io_timeout) else {
            continue;
        };
        if let Some(probe) = probe_from_sync(&value, Some(target.port)) {
            return Some(probe);
        }
    }
    None
}

#[tauri::command]
pub async fn probe_hfut_ai4s_helper(
    webview: tauri::Webview,
) -> Result<Option<HfutHelperProbe>, String> {
    if webview.label() != "main" {
        return Ok(None);
    }
    tauri::async_runtime::spawn_blocking(probe_blocking)
        .await
        .map_err(|error| format!("探测合肥工业大学AI4S使用助手失败：{error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn accepts_only_loopback_http_sync_urls() {
        let target = parse_loopback_url("http://127.0.0.1:8790/local/sync").unwrap();
        assert_eq!(target.host, "127.0.0.1");
        assert_eq!(target.port, 8790);
        assert_eq!(target.path, "/local/sync");
        assert!(parse_loopback_url("http://localhost:8787/health").is_some());
        for bad in [
            "https://127.0.0.1:8787/local/sync",
            "http://192.168.1.5:8787/local/sync",
            "http://127.0.0.1:8787/local/sync\r\nX-Test: 1",
            "http://user@127.0.0.1:8787/local/sync",
            "file:///tmp/runtime.json",
        ] {
            assert!(parse_loopback_url(bad).is_none(), "should reject {bad}");
        }
    }

    #[test]
    fn maps_sync_payload_and_rejects_foreign_apps() {
        let probe = probe_from_sync(
            &json!({
                "app": "hfut-ai4s-helper",
                "name": "合肥工业大学AI4S使用助手",
                "version": "1.1.0",
                "ready": true,
                "session_state": "connected",
                "base_url": "http://127.0.0.1:8789/v1",
                "api_key": "sk-test",
                "has_api_key": true,
                "default_model": "DeepSeek-V4.1-Flash",
                "models": ["DeepSeek-V4.1-Flash", "GLM-5.3", "DeepSeek-V4.1-Flash"]
            }),
            Some(8790),
        )
        .unwrap();
        assert_eq!(probe.port, 8789);
        assert!(probe.ready);
        assert!(probe.has_api_key);
        assert_eq!(probe.models, vec!["DeepSeek-V4.1-Flash", "GLM-5.3"]);
        assert!(probe_from_sync(&json!({ "app": "other-app" }), Some(8787)).is_none());
    }

    #[test]
    fn parses_http_json_from_a_local_socket() {
        use std::io::{Read as _, Write as _};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0u8; 512];
            let _ = stream.read(&mut request);
            let body = r#"{"app":"hfut-ai4s-helper","ready":true}"#;
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = stream.write_all(response.as_bytes());
        });
        let target = HttpTarget {
            host: "127.0.0.1".into(),
            port,
            path: "/local/sync".into(),
        };
        let value = http_get_json(&target, Duration::from_millis(300), Duration::from_millis(500)).unwrap();
        assert_eq!(value["app"], "hfut-ai4s-helper");
        handle.join().unwrap();
    }
}
