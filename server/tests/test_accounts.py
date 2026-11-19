import base64
import hashlib
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from server import accounts
from server.api import DAY, MINUTE
from server.app import create_app
from server.models import LoginSession, RateWindow, SyncReceipt, SyncRecord, User

from .conftest import PASSWORD, error, login, post, register


def test_health_me_login_and_sliding_cookie(app, client, clock, monkeypatch):
    result = client.get("/app/api/health")
    assert result.json == {"ok": True, "data": {"version": app.config["APP_VERSION"], "time": clock.now}}
    assert result.headers["Cache-Control"] == "no-store"
    error(client.get("/app/api/auth/me"), 401, "unauthenticated")
    monkeypatch.setattr(accounts, "BCRYPT_COST", 12)
    response = register(client, password="长" * 64)
    assert response.json == {"ok": True, "data": {"user": {
        "username": "reader_one", "createdAt": clock.now, "mustChangePassword": False,
    }}}
    cookie = client.get_cookie("lo_session", path="/app/")
    assert len(base64.urlsafe_b64decode(cookie.value + "=")) == 32
    assert cookie.http_only and cookie.secure and cookie.same_site == "Strict" and cookie.path == "/app/"
    assert cookie.max_age == 30 * 86400
    digest = hashlib.sha256(cookie.value.encode("ascii")).hexdigest()
    with app.extensions["database"].transaction() as db:
        row = db.get(LoginSession, digest)
        assert row and db.get(User, row.user_id).password_hash.startswith(b"$2b$12$")
        assert row.expires_at == clock.now + 30 * DAY
    clock.now += 29 * DAY
    assert client.get("/app/api/auth/me").json == response.json
    with app.extensions["database"].transaction() as db:
        assert db.get(LoginSession, digest).expires_at == clock.now + 30 * DAY
    clock.now += 30 * DAY
    error(client.get("/app/api/auth/me"), 401)
    assert login(client, "READER_one", "长" * 64).json == response.json
    old_token = client.get_cookie("lo_session", path="/app/").value
    result = post(client, "auth/logout")
    assert result.json == {"ok": True, "data": {}}
    assert "Path=/app/" in result.headers["Set-Cookie"] and "Max-Age=0" in result.headers["Set-Cookie"]
    assert client.get_cookie("lo_session", path="/app/") is None
    client.set_cookie("lo_session", old_token, path="/app/")
    error(client.get("/app/api/auth/me"), 401)
    assert post(client, "auth/logout").status_code == 200


@pytest.mark.parametrize("invalid", ["ab", "x" * 21, "read-er", " read", "中文用户", 123, None])
def test_username_rules(client, invalid):
    error(register(client, username=invalid), 400, "invalid_input")


def test_registration_privacy_and_password(client):
    error(register(client, privacy=1), 400)
    error(register(client, password="Reader_ONE"), 400)
    error(register(client, password="short"), 400)
    assert register(client).status_code == 200
    error(register(client, username="READER_one"), 409, "username_taken")


def test_closed_by_default_and_mutations_require_header(app, client, monkeypatch):
    monkeypatch.delenv("REGISTRATION_OPEN", raising=False)
    configuration = {key: app.config[key] for key in ("DATABASE_URL", "SECRET_RATE_LIMIT")}
    default_app = create_app(configuration)
    error(register(default_app.test_client()), 403, "registration_closed")
    default_app.extensions["database"].engine.dispose()
    for path in ("auth/register", "auth/login", "auth/logout", "auth/password", "auth/delete", "sync",
                 "ai-proxy/chat.intern-ai.org.cn/api"):
        error(client.post(f"/app/api/{path}"), 403, "client_header_required")
        error(client.post(f"/app/api/{path}", headers={"X-LO-Client": "0"}), 403, "client_header_required")


def test_password_change_and_delete_invalidate_other_devices(app, client, clock):
    assert register(client).status_code == 200
    other = app.test_client()
    assert login(other).status_code == 200
    record = {"kind": "day", "key": "2026-11-19:A", "data": {"words": 4}, "updatedAt": clock.now, "deleted": False}
    assert post(client, "sync", json={"requestId": str(uuid4()), "records": [record]}).status_code == 200
    error(post(client, "auth/password", json={"oldPassword": "wrong-old", "newPassword": "new-password"}), 401)
    assert post(client, "auth/password", json={"oldPassword": PASSWORD, "newPassword": "new-password"}).status_code == 200
    error(other.get("/app/api/auth/me"), 401)
    error(login(other), 401, "invalid_credentials")
    assert login(other, password="new-password").status_code == 200
    error(post(client, "auth/delete", json={"password": "wrong-password"}), 401)
    assert post(client, "auth/delete", json={"password": "new-password"}).json == {"ok": True, "data": {}}
    error(client.get("/app/api/auth/me"), 401)
    error(other.get("/app/api/sync"), 401)
    with app.extensions["database"].transaction() as db:
        for table in (User, LoginSession, SyncRecord, SyncReceipt):
            assert db.scalar(select(func.count()).select_from(table)) == 0


def test_wrong_and_unknown_login_both_check_bcrypt(app, client, monkeypatch):
    assert register(client).status_code == 200
    checked = []
    original = accounts.bcrypt.checkpw

    def track(material, stored):
        checked.append(stored)
        return original(material, stored)

    monkeypatch.setattr(accounts.bcrypt, "checkpw", track)
    assert error(login(client, password="wrong-password"), 401) == error(login(client, "unknown_user"), 401)
    assert len(checked) == 2
    assert checked[1] == app.extensions["dummy_hash"]


def test_register_and_general_rate_boundaries(client, clock):
    for index in range(5):
        assert register(client, username=f"reader_{index}").status_code == 200
    limit = register(client, username="sixth_reader")
    error(limit, 429, "rate_limited")
    assert limit.headers["Retry-After"] == "3600"
    for _ in range(120):
        assert client.get("/app/api/health").status_code == 200
    error(client.get("/app/api/health"), 429)
    clock.now += 60 * MINUTE
    assert register(client, username="sixth_reader").status_code == 200
    assert client.get("/app/api/health").status_code == 200


@pytest.mark.parametrize("by_username", [False, True])
def test_login_failure_windows(app, client, clock, by_username):
    assert register(client).status_code == 200
    for index in range(10):
        username = "READER_ONE" if by_username else f"unknown_{index}"
        address = f"192.0.2.{index + 12}" if by_username else "192.0.2.99"
        error(login(client, username, "wrong-password", environ_overrides={"REMOTE_ADDR": address}), 401)
    address = "192.0.2.101" if by_username else "192.0.2.99"
    limited = login(client, environ_overrides={"REMOTE_ADDR": address})
    error(limited, 429, "rate_limited")
    assert limited.headers["Retry-After"] == "900"
    for _ in range(12):
        assert login(client, environ_overrides={"REMOTE_ADDR": "192.0.2.105"}).status_code == (429 if by_username else 200)
    clock.now += 15 * MINUTE
    assert login(client, environ_overrides={"REMOTE_ADDR": address}).status_code == 200
    with app.extensions["database"].transaction() as db:
        assert all(len(row.subject) == 64 for row in db.scalars(select(RateWindow)))


def test_capabilities_after_admin_reset(app, client):
    assert register(client).status_code == 200
    cli = app.test_cli_runner()
    assert cli.invoke(args=["reset-password", "unknown"]).exit_code != 0
    result = cli.invoke(args=["reset-password", "READER_ONE"])
    assert result.exit_code == 0, result.output
    assert len(result.output.splitlines()) == 1
    temporary = result.output.strip().split("：", 1)[1]
    error(client.get("/app/api/auth/me"), 401)
    error(login(client), 401)
    result = login(client, password=temporary)
    assert result.json["data"]["user"]["mustChangePassword"] is True
    assert client.get("/app/api/auth/me").json == result.json
    error(app.test_client().get("/app/api/sync"), 401)
    error(client.get("/app/api/sync"), 403, "password_change_required")
    error(post(client, "auth/delete", json={"password": temporary}), 403)
    error(login(app.test_client(), password=temporary), 401)
    error(post(client, "auth/password", json={"oldPassword": temporary, "newPassword": temporary}), 400)
    assert post(client, "auth/password", json={"oldPassword": temporary, "newPassword": "changed-password"}).status_code == 200
    assert client.get("/app/api/sync").status_code == 200
    assert client.get("/app/api/auth/me").json["data"]["user"]["mustChangePassword"] is False
    assert login(app.test_client(), password="changed-password").json["data"]["user"]["mustChangePassword"] is False
