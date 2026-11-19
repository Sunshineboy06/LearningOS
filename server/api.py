import hashlib
import hmac
import json
import time

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import select
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from werkzeug.exceptions import RequestEntityTooLarge

from .models import RateWindow


api = Blueprint("api", __name__, url_prefix="/app/api")
MINUTE = 60_000
DAY = 24 * 60 * MINUTE
SYNC_BODY_LIMIT = 1024 * 1024
AI_BODY_LIMIT = 64 * 1024


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, retry_after: int | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.retry_after = retry_after


def success(data):
    return jsonify(ok=True, data=data)


def parameter(message: str):
    return ApiError(400, "invalid_input", message)


def oversized(message: str):
    return ApiError(413, "too_large", message)


def now_ms():
    return current_app.extensions["clock"]()


def utc_ms():
    return time.time_ns() // 1_000_000


def database():
    return current_app.extensions["database"]


def raw_body(limit: int):
    message = "AI 请求体不能超过 64 KB" if limit == AI_BODY_LIMIT else "请求体不能超过 1 MB"
    if request.content_length is not None and request.content_length > limit:
        raise oversized(message)
    request.max_content_length = limit + 1
    try:
        data = request.get_data(cache=False)
    except RequestEntityTooLarge:
        raise oversized(message) from None
    if len(data) > limit:
        raise oversized(message)
    return data


def json_body():
    if not request.is_json:
        raise parameter("请求内容须为 JSON 对象")
    data = raw_body(SYNC_BODY_LIMIT)
    try:
        result = json.loads(data.decode("utf-8"), parse_constant=_invalid_json_constant)
    except (ValueError, RecursionError):
        raise parameter("请求内容不是有效的 UTF-8 JSON") from None
    if not isinstance(result, dict):
        raise parameter("请求内容须为 JSON 对象")
    return result


def _invalid_json_constant(_value):
    raise ValueError("Non-finite JSON constant")


def canonical_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True, allow_nan=False).encode("utf-8")


def source_ip():
    return request.remote_addr or "unknown"


def rate_window(db, bucket: str, identity: str, timestamp: int, window_ms: int, limit: int):
    secret = current_app.config["SECRET_RATE_LIMIT"].encode("utf-8")
    subject = hmac.new(secret, identity.encode("utf-8"), hashlib.sha256).hexdigest()
    values = {"bucket": bucket, "subject": subject, "count": 0, "expires_at": timestamp + window_ms}
    if database().sqlite:
        insert = sqlite_insert(RateWindow).values(**values).on_conflict_do_nothing()
    else:
        insert = mysql_insert(RateWindow).values(**values).on_duplicate_key_update(count=RateWindow.count)
    db.execute(insert)
    row = db.scalar(
        select(RateWindow).where(RateWindow.bucket == bucket, RateWindow.subject == subject).with_for_update()
    )
    if row.expires_at <= timestamp:
        row.count = 0
        row.expires_at = timestamp + window_ms
    if row.count >= limit:
        seconds = max(1, (row.expires_at - timestamp + 999) // 1000)
        raise ApiError(429, "rate_limited", "请求过于频繁，请稍后再试", seconds)
    return row


@api.before_request
def request_gate():
    if request.method not in {"GET", "HEAD", "OPTIONS"} and request.headers.get("X-LO-Client") != "1":
        raise ApiError(403, "client_header_required", "请求缺少有效的客户端标记")
    if request.endpoint == "api.login" and request.method == "POST":
        return
    bucket, interval, maximum = ("register", 60 * MINUTE, 5) if request.endpoint == "api.register" else ("api", MINUTE, 120)
    with database().transaction() as db:
        rate_window(db, bucket, source_ip(), now_ms(), interval, maximum).count += 1
