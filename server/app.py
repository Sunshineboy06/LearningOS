import http.client
import os
import secrets
from threading import BoundedSemaphore

import bcrypt
from flask import Flask, current_app, jsonify
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

from . import accounts, proxy, sync  # Register the API routes before attaching the blueprint.
from .api import ApiError, api, now_ms, success, utc_ms
from .commands import register_commands
from .models import Database


HTTP_ERRORS = {
    400: ("invalid_input", "请求格式有误"),
    401: ("unauthenticated", "请先登录"),
    403: ("forbidden", "没有权限执行此操作"),
    404: ("not_found", "找不到该接口"),
    405: ("method_not_allowed", "该接口不支持此请求方法"),
    413: ("too_large", "请求内容太大"),
    429: ("rate_limited", "请求过于频繁，请稍后再试"),
}


@api.get("/health")
def health():
    return success({"version": current_app.config["APP_VERSION"], "time": now_ms()})


def flag(name, default):
    value = os.environ.get(name, default)
    if value not in {"0", "1"}:
        raise ValueError(f"{name} must be 0 or 1")
    return value == "1"


def create_app(overrides=None):
    app = Flask(__name__, static_folder=None)
    app.config.from_mapping(
        DATABASE_URL=os.environ.get("DATABASE_URL"),
        SECRET_RATE_LIMIT=os.environ.get("SECRET_RATE_LIMIT", ""),
        COOKIE_SECURE=flag("COOKIE_SECURE", "1"),
        REGISTRATION_OPEN=flag("REGISTRATION_OPEN", "0"),
        TRUST_PROXY=flag("TRUST_PROXY", "0"),
        APP_VERSION=os.environ.get("APP_VERSION", "S1"),
        MAX_CONTENT_LENGTH=1024 * 1024,
        AI_TIMEOUT_SECONDS=60,
    )
    if overrides:
        app.config.update(overrides)
    if not app.config["DATABASE_URL"]:
        raise RuntimeError("DATABASE_URL is required")
    if len(app.config["SECRET_RATE_LIMIT"].encode("utf-8")) < 32:
        raise RuntimeError("SECRET_RATE_LIMIT must be at least 32 bytes")

    app.json.ensure_ascii = False
    app.extensions["database"] = Database(app.config["DATABASE_URL"])
    app.extensions["clock"] = utc_ms
    app.extensions["upstream_connection"] = http.client.HTTPSConnection
    app.extensions["upstream_connect_slots"] = BoundedSemaphore(4)
    app.extensions["dummy_hash"] = bcrypt.hashpw(secrets.token_bytes(32), bcrypt.gensalt(accounts.BCRYPT_COST))
    if app.config["TRUST_PROXY"]:
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1)

    @app.errorhandler(ApiError)
    def api_error(error):
        response = jsonify(ok=False, error={"code": error.code, "message": str(error)})
        if error.retry_after is not None:
            response.headers["Retry-After"] = str(error.retry_after)
        return response, error.status

    @app.errorhandler(HTTPException)
    def http_error(error):
        status = error.code or 500
        code, message = HTTP_ERRORS.get(status, ("http_error", "服务暂时无法处理请求"))
        response = error.get_response()
        response.set_data(app.json.dumps({"ok": False, "error": {"code": code, "message": message}}))
        response.mimetype = "application/json"
        return response

    @app.errorhandler(Exception)
    def internal_error(error):
        app.logger.error("API request failed (%s)", type(error).__name__)
        return api_error(ApiError(500, "internal_error", "服务暂时不可用，请稍后再试"))

    @app.after_request
    def response_headers(response):
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    app.register_blueprint(api)
    register_commands(app)
    return app
