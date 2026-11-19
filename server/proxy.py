import http.client
import json
import re
import socket
import tempfile
from concurrent.futures import Future
from pathlib import Path
from threading import Event, Thread, Timer
from time import monotonic
from urllib.parse import quote

from flask import Response, current_app, request

from .accounts import authenticated
from .api import AI_BODY_LIMIT, MINUTE, ApiError, api, now_ms, parameter, rate_window, raw_body


HOSTS = frozenset(json.loads(
    (Path(__file__).resolve().parents[1] / "shared" / "ai-proxy-hosts.json").read_text(encoding="utf-8")
))
BLOCK_SIZE = 64 * 1024


def upstream_target(path, query):
    if (
        any(part in {".", ".."} for part in path.split("/"))
        or path.startswith("/")
        or any(ord(char) < 32 or ord(char) == 127 or char == "\\" for char in path)
        or not re.fullmatch(rb"[\x21-\x7e]*", query)
        or b"#" in query
    ):
        raise parameter("AI 请求路径无效")
    encoded_path = "/" + quote(path, safe="/-._~!$&'()*+,;=:@")
    return f"{encoded_path}?{query.decode('ascii')}" if query else encoded_path


def interrupt_read(sock, elapsed):
    elapsed.set()
    try:
        sock.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass


def timeout_error():
    return ApiError(500, "upstream_timeout", "AI 服务响应超时，请稍后重试")


def connect_before_deadline(connection, deadline):
    slots = current_app.extensions["upstream_connect_slots"]
    if not slots.acquire(timeout=max(0, deadline - monotonic())):
        raise timeout_error()
    ready = Future()

    def connect():
        try:
            try:
                connection.connect()
            except Exception as error:
                connection.close()
                if ready.set_running_or_notify_cancel():
                    ready.set_exception(error)
            else:
                if ready.set_running_or_notify_cancel():
                    ready.set_result(None)
                else:
                    connection.close()
        finally:
            slots.release()

    try:
        Thread(target=connect, daemon=True).start()
    except RuntimeError:
        slots.release()
        raise
    try:
        ready.result(timeout=max(0, deadline - monotonic()))
    except TimeoutError:
        # On cancellation the connecting thread still owns the socket.
        if not ready.cancel():
            connection.close()
        raise timeout_error() from None


def forward(host, target, body, headers, timeout):
    connection = current_app.extensions["upstream_connection"](host, timeout=timeout)
    deadline = monotonic() + timeout
    elapsed = Event()
    timer = None
    upstream = None
    buffer = tempfile.SpooledTemporaryFile(max_size=256 * 1024, mode="w+b")
    completed = False
    connected = False
    try:
        connect_before_deadline(connection, deadline)
        connected = True
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise timeout_error()
        connection.sock.settimeout(remaining)
        timer = Timer(remaining, interrupt_read, args=(connection.sock, elapsed))
        timer.daemon = True
        timer.start()
        connection.request("POST", target, body=body, headers=headers)
        upstream = connection.getresponse()
        status = upstream.status
        response_headers = {}
        for header in ("Content-Type", "Content-Encoding", "Retry-After"):
            value = upstream.getheader(header)
            if value is not None:
                response_headers[header] = value
        while chunk := upstream.read(BLOCK_SIZE):
            buffer.write(chunk)
        if elapsed.is_set() or monotonic() >= deadline:
            raise timeout_error()
        if upstream.length:
            raise ApiError(500, "upstream_error", "AI 服务返回不完整，请稍后重试")
        size = buffer.tell()
        buffer.seek(0)
        completed = True
    except TimeoutError:
        raise timeout_error() from None
    except (OSError, http.client.HTTPException, ValueError):
        if elapsed.is_set() or monotonic() >= deadline:
            raise timeout_error() from None
        raise ApiError(500, "upstream_error", "连接 AI 服务失败，请稍后重试") from None
    finally:
        if timer is not None:
            timer.cancel()
        if upstream is not None:
            upstream.close()
        if connected:
            connection.close()
        if not completed:
            buffer.close()

    def chunks():
        with buffer:
            while chunk := buffer.read(BLOCK_SIZE):
                yield chunk

    response_headers.setdefault("Content-Type", "application/octet-stream")
    response = Response(chunks(), status=status, headers=response_headers)
    response.content_length = size
    response.headers["Content-Security-Policy"] = "sandbox; default-src 'none'"
    response.call_on_close(buffer.close)
    return response


@api.post("/ai-proxy/<host>/<path:path>")
def ai_proxy(host, path):
    with authenticated() as (db, user, _session):
        if host not in HOSTS:
            raise ApiError(403, "host_not_allowed", "该 AI 域名不在转发名单中")
        rate_window(db, "ai_user", str(user.id), now_ms(), MINUTE, 30).count += 1
    target = upstream_target(path, request.query_string)
    body = raw_body(AI_BODY_LIMIT)
    headers = {name: request.headers[name] for name in ("Authorization", "Content-Type") if name in request.headers}
    return forward(host, target, body, headers, current_app.config["AI_TIMEOUT_SECONDS"])
