use crate::{find_sidecar_exe, spawn_hidden_command};
use serde_json::Value;
use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Child, ChildStdin, ChildStdout, Stdio};
use std::sync::{Arc, Mutex};

const READER: &str = include_str!("study-browser.cjs");
type Pipes = (ChildStdin, BufReader<ChildStdout>);
struct Session {
    id: String,
    process: Child,
    pipes: Arc<Mutex<Pipes>>,
}

impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

#[derive(Default)]
pub(crate) struct Browser(Mutex<Option<Session>>);

fn runtime() -> Result<std::path::PathBuf, &'static str> {
    std::env::current_exe()
        .ok()
        .and_then(|p| find_sidecar_exe(p.parent()?, "node"))
        .ok_or("unsupported")
}

fn launch(id: String, reader: &str) -> Result<Session, &'static str> {
    let mut cmd = spawn_hidden_command(&runtime()?);
    cmd.env_clear();
    if let Some(root) = std::env::var_os("SystemRoot") {
        cmd.env("SystemRoot", root);
    }
    let mut process = cmd
        .args(["--input-type=commonjs", "-e", reader])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| "unsupported")?;
    let pipes = (
        process.stdin.take().ok_or("unsupported")?,
        BufReader::new(process.stdout.take().ok_or("unsupported")?),
    );
    Ok(Session {
        id,
        process,
        pipes: Arc::new(Mutex::new(pipes)),
    })
}

impl Browser {
    pub fn close(&self) {
        if let Ok(mut slot) = self.0.lock() {
            slot.take();
        }
    }
    fn dispatch(
        &self,
        label: &str,
        session: String,
        request: Value,
    ) -> Result<String, &'static str> {
        if label != "main" || session.len() > 64 {
            return Err("denied");
        }
        let op = request["op"].as_str().ok_or("denied")?;
        if op == "probe" {
            runtime()?;
            return Ok("{}".into());
        }
        let pipes = {
            let mut slot = self.0.lock().map_err(|_| "expired")?;
            if op == "begin" {
                if session.is_empty() {
                    return Err("denied");
                }
                slot.take();
                *slot = Some(launch(session, READER)?);
                return Ok("{}".into());
            }
            let active = slot.as_ref().filter(|s| s.id == session).ok_or("expired")?;
            if op == "stop" {
                slot.take();
                return Ok("{}".into());
            }
            active.pipes.clone()
        };
        // Never hold the session lock over I/O. Revocation kills the worker and unblocks read_line.
        let mut guard = pipes.try_lock().map_err(|_| "busy")?;
        let (input, output) = &mut *guard;
        let line = request.to_string();
        if line.len() > 16384 {
            return Err("denied");
        }
        writeln!(input, "{line}").map_err(|_| "expired")?;
        let mut reply = String::new();
        output
            .take(34 * 1024 * 1024)
            .read_line(&mut reply)
            .map_err(|_| "network")?;
        if !self
            .0
            .lock()
            .map_err(|_| "expired")?
            .as_ref()
            .is_some_and(|s| Arc::ptr_eq(&s.pipes, &pipes))
        {
            return Err("cancelled");
        }
        if !reply.ends_with('\n') {
            return Err("expired");
        }
        Ok(reply)
    }
}

#[tauri::command]
pub(crate) async fn study_browser_call(
    webview: tauri::Webview,
    session: String,
    request: Value,
) -> Result<String, &'static str> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        webview
            .state::<Browser>()
            .dispatch(webview.label(), session, request)
    })
    .await
    .map_err(|_| "network")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn only_main_owns_active_reader() {
        let browser = Browser::default();
        let call = |window: &str, id: &str, op: &str| {
            browser.dispatch(
                window,
                id.into(),
                json!({"op":op,"url":"http://localhost/"}),
            )
        };
        assert_eq!(call("books", "a", "begin"), Err("denied"));
        call("main", "a", "begin").unwrap();
        assert_eq!(call("main", "b", "stop"), Err("expired"));
        assert!(call("main", "a", "start").unwrap().contains("denied"));
        call("main", "a", "stop").unwrap();
        assert_eq!(call("main", "a", "start"), Err("expired"));
    }
}
