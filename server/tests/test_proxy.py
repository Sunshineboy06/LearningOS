import http.client
import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import pytest

from .conftest import error, login, post, register


PROXY = "ai-proxy/chat.intern-ai.org.cn"


@pytest.fixture
def upstream(app):
    received = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            received.append((self.path, dict(self.headers.items()), body))
            if self.path == "/slow":
                time.sleep(0.75)
            status = 401 if self.path == "/denied" else 307 if self.path == "/redirect" else 200
            payload = b'{"from":"mock"}'
            try:
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.send_header("Set-Cookie", "upstream-test=unused")
                if status == 307:
                    self.send_header("Location", "/unexpected")
                self.end_headers()
                if self.path == "/drip":
                    for character in payload:
                        self.wfile.write(bytes([character]))
                        self.wfile.flush()
                        time.sleep(0.04)
                else:
                    self.wfile.write(payload)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass

        def log_message(self, *_args):
            return

    fake = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=fake.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
    thread.start()
    assert app.extensions["upstream_connection"] is http.client.HTTPSConnection
    app.extensions["upstream_connection"] = lambda _host, timeout: http.client.HTTPConnection(
        "127.0.0.1", fake.server_port, timeout=timeout,
    )
    try:
        yield received
    finally:
        fake.shutdown()
        fake.server_close()
        thread.join()


def test_proxy_auth_whitelist_method_and_size(app, client, upstream):
    error(post(client, PROXY + "/api"), 401, "unauthenticated")
    assert register(client).status_code == 200
    error(post(client, "ai-proxy/example.invalid/api"), 403, "host_not_allowed")
    error(client.get("/app/api/" + PROXY + "/api"), 405, "method_not_allowed")
    error(post(client, PROXY + "/api", data=b"z" * (64 * 1024 + 1)), 413, "too_large")
    assert upstream == []
    assert post(client, PROXY + "/api", data=b"z" * (64 * 1024)).status_code == 200
    assert len(upstream[0][2]) == 64 * 1024
    assert post(client, "ai-proxy/internlm-chat.intern-ai.org.cn/api").status_code == 200


def test_raw_response_and_only_allowed_headers(client, upstream, caplog):
    assert register(client).status_code == 200
    client.set_cookie("unrelated_cookie", "not-forwarded", path="/app/")
    payload = b'{"model":"fake","stream":false}'
    fake_key = "Bearer s1-test-fake-key"
    headers = {
        "Authorization": fake_key, "Origin": "https://example.invalid",
        "Referer": "https://example.invalid/page", "X-Unrelated": "not-forwarded",
    }
    response = post(client, PROXY + "/api/v1/chat/completions?mode=local%20only", data=payload,
                    content_type="application/json", headers=headers)
    assert response.status_code == 200 and response.json == {"from": "mock"}
    assert response.headers["Cache-Control"] == "no-store"
    assert all("upstream-test" not in value for value in response.headers.getlist("Set-Cookie"))
    path, observed, body = upstream[-1]
    assert path == "/api/v1/chat/completions?mode=local%20only" and body == payload
    observed = {key.lower(): value for key, value in observed.items()}
    assert observed["authorization"] == fake_key and observed["content-type"] == "application/json"
    assert {"cookie", "origin", "referer", "x-unrelated", "x-lo-client"}.isdisjoint(observed)
    assert fake_key not in caplog.text and payload.decode() not in caplog.text
    denied = post(client, PROXY + "/denied")
    assert denied.status_code == 401 and json.loads(denied.data) == {"from": "mock"}
    redirected = post(client, PROXY + "/redirect")
    assert redirected.status_code == 307 and "Location" not in redirected.headers
    assert len(upstream) == 3


@pytest.mark.parametrize("path", ["/slow", "/drip"])
def test_proxy_times_out_waiting_for_complete_response(app, client, upstream, path):
    assert app.config["AI_TIMEOUT_SECONDS"] == 60
    app.config["AI_TIMEOUT_SECONDS"] = 0.2
    assert register(client).status_code == 200
    start = time.monotonic()
    response = post(client, PROXY + path)
    error(response, 500, "upstream_timeout")
    assert time.monotonic() - start < 0.65
    assert len(upstream) == 1
    assert post(client, PROXY + "/normal").status_code == 200


def test_proxy_connection_setup_shares_same_deadline(app, client, upstream, monkeypatch):
    app.config["AI_TIMEOUT_SECONDS"] = 0.2
    factory = app.extensions["upstream_connection"]
    original = http.client.HTTPConnection.connect

    def delayed(connection):
        time.sleep(0.8)
        original(connection)

    def slow_connection(host, timeout):
        connection = factory(host, timeout)
        connection.connect = lambda: delayed(connection)
        return connection

    monkeypatch.setitem(app.extensions, "upstream_connection", slow_connection)
    assert register(client).status_code == 200
    start = time.monotonic()
    error(post(client, PROXY + "/api"), 500, "upstream_timeout")
    assert time.monotonic() - start < 0.65
    assert upstream == []


def test_proxy_rate_limit_is_per_user_across_devices(app, client, upstream, clock):
    assert register(client).status_code == 200
    second = app.test_client()
    assert login(second).status_code == 200
    for index in range(30):
        assert post(client if index % 2 else second, PROXY + "/normal").status_code == 200
    error(post(second, PROXY + "/normal", environ_overrides={"REMOTE_ADDR": "192.0.2.9"}), 429)
    other_user = app.test_client()
    assert register(other_user, "other_user").status_code == 200
    assert post(other_user, PROXY + "/normal").status_code == 200
    clock.now += 60_000
    assert post(second, PROXY + "/normal").status_code == 200
    assert len(upstream) == 32
