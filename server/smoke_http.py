import json
import secrets
from http.cookiejar import CookieJar
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener
from uuid import uuid4

from werkzeug.serving import make_server

from .app import create_app


def call(device, base, path, body=None, *, method="GET", status=200):
    headers = {"X-LO-Client": "1"} if method == "POST" else {}
    payload = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        payload = json.dumps(body).encode("utf-8")
    request = Request(base + path, data=payload, headers=headers, method=method)
    try:
        response = device.open(request, timeout=15)
    except HTTPError as error:
        response = error
    with response:
        result = json.load(response)
        assert response.status == status, (path, response.status, result)
        assert result["ok"] == (status == 200), (path, result)
        return result["data"] if status == 200 else result["error"]


def run_flow(base):
    first_jar, second_jar = CookieJar(), CookieJar()
    first = build_opener(ProxyHandler({}), HTTPCookieProcessor(first_jar))
    second = build_opener(ProxyHandler({}), HTTPCookieProcessor(second_jar))
    account = {"username": "Smoke_Reader", "password": secrets.token_urlsafe(18)}
    health = call(first, base, "/health")
    assert health["version"]
    print("通过｜HTTP 健康检查")
    registered = call(first, base, "/auth/register", account | {"agreePrivacy": True}, method="POST")
    assert registered["user"]["username"] == account["username"].lower() and len(first_jar) == 1
    print("通过｜设备 A 注册并获得会话")
    item = {"kind": "day", "key": "2026-11-19:smoke-A", "data": {"words": 7},
            "updatedAt": health["time"], "deleted": False}
    batch = {"requestId": str(uuid4()), "records": [item]}
    written = call(first, base, "/sync", batch, method="POST")
    assert written == {"applied": 1, "ignored": 0, "cursor": 1}
    assert call(first, base, "/sync", batch, method="POST") == written
    print("通过｜设备 A 上传并验证重复请求幂等")
    assert call(second, base, "/sync", status=401)["code"] == "unauthenticated"
    assert call(second, base, "/auth/login", account, method="POST") == registered
    assert len(second_jar) == 1
    pulled = call(second, base, "/sync?since=0&limit=500")
    assert pulled == {"records": [item], "cursor": 1, "hasMore": False}
    assert call(second, base, "/sync?since=1") == {"records": [], "cursor": 1, "hasMore": False}
    print("通过｜设备 B 独立登录、拉取并确认增量游标")
    assert call(first, base, "/auth/logout", method="POST") == {} and len(first_jar) == 0
    call(first, base, "/auth/me", status=401)
    assert call(second, base, "/auth/me") == registered
    assert call(second, base, "/auth/delete", {"password": account["password"]}, method="POST") == {}
    assert len(second_jar) == 0
    call(second, base, "/auth/me", status=401)
    assert call(second, base, "/auth/login", account, method="POST", status=401)["code"] == "invalid_credentials"
    print("通过｜登出清除当前会话，注销账号后无法再登录")


def main():
    with TemporaryDirectory(prefix="learningos-s1-http-") as directory:
        app = create_app({
            "DATABASE_URL": f"sqlite:///{(Path(directory) / 'smoke.sqlite3').as_posix()}",
            "SECRET_RATE_LIMIT": secrets.token_hex(32),
            "COOKIE_SECURE": False,
            "REGISTRATION_OPEN": True,
            "TRUST_PROXY": False,
        })
        database = app.extensions["database"]
        try:
            result = app.test_cli_runner().invoke(args=["init-db"])
            if result.exit_code:
                raise RuntimeError(result.output) from result.exception
            with make_server("127.0.0.1", 0, app) as server:
                thread = Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    run_flow(f"http://127.0.0.1:{server.server_port}/app/api")
                finally:
                    server.shutdown()
                    thread.join()
        finally:
            database.engine.dispose()


if __name__ == "__main__":
    main()
