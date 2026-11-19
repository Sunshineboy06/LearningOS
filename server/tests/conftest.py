from dataclasses import dataclass
from secrets import token_hex

import pytest

from server import accounts
from server.app import create_app


CLIENT = {"X-LO-Client": "1"}
PASSWORD = "old-test-password"


@dataclass
class Clock:
    now: int = 1_795_030_000_000

    def __call__(self):
        return self.now


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def app(tmp_path, clock, monkeypatch):
    monkeypatch.setattr(accounts, "BCRYPT_COST", 4)
    application = create_app({
        "TESTING": True,
        "DATABASE_URL": f"sqlite:///{(tmp_path / 'test.sqlite3').as_posix()}",
        "SECRET_RATE_LIMIT": token_hex(32),
        "REGISTRATION_OPEN": True,
        "COOKIE_SECURE": True,
        "TRUST_PROXY": False,
    })
    application.extensions["clock"] = clock
    result = application.test_cli_runner().invoke(args=["init-db"])
    assert result.exit_code == 0, result.output
    yield application
    application.extensions["database"].engine.dispose()


@pytest.fixture
def client(app):
    return app.test_client()


def post(client, path, **kwargs):
    headers = {**CLIENT, **kwargs.pop("headers", {})}
    return client.post(f"/app/api/{path}", headers=headers, **kwargs)


def register(client, username="Reader_One", password=PASSWORD, privacy=True, **kwargs):
    return post(client, "auth/register", json={"username": username, "password": password, "agreePrivacy": privacy}, **kwargs)


def login(client, username="Reader_One", password=PASSWORD, **kwargs):
    return post(client, "auth/login", json={"username": username, "password": password}, **kwargs)


def error(response, status, code=None):
    assert response.status_code == status, response.get_data(as_text=True)
    body = response.json
    assert body.keys() == {"ok", "error"}
    assert body["ok"] is False and body["error"].keys() == {"code", "message"}
    assert any("\u4e00" <= char <= "\u9fff" for char in body["error"]["message"])
    if code:
        assert body["error"]["code"] == code
    return body["error"]
