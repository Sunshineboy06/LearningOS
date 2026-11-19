import hashlib
import math
import re
import unicodedata
from datetime import date
from uuid import UUID

from flask import request
from sqlalchemy import func, select, tuple_

from .accounts import authenticated
from .api import MINUTE, ApiError, api, canonical_json, json_body, now_ms, oversized, parameter, success
from .models import SyncReceipt, SyncRecord


MAX_BATCH = 500
MAX_DATA_BYTES = 16 * 1024
MAX_USER_RECORDS = 50_000
MAX_SAFE_INTEGER = 2**53 - 1
SRS_FIELDS = {
    "due", "stability", "difficulty", "elapsedDays", "scheduledDays",
    "reps", "lapses", "state", "lastReview", "learningSteps",
}


def unsigned(value):
    return type(value) is int and 0 <= value <= MAX_SAFE_INTEGER


def number(value):
    return unsigned(value) or (type(value) is float and math.isfinite(value) and value >= 0)


def valid_key(kind, key):
    if not isinstance(key, str) or not 1 <= len(key) <= 255:
        return False
    if any(unicodedata.category(char).startswith("C") for char in key):
        return False
    if kind == "word":
        return key == key.strip().lower()
    if kind == "pref":
        return key == "dailyGoal"
    if kind != "day":
        return False
    match = re.fullmatch(r"(\d{4}-\d{2}-\d{2}):([^:\s]+)", key, re.ASCII)
    if match is None or any(char.isspace() for char in match[2]):
        return False
    try:
        date.fromisoformat(match[1])
    except ValueError:
        return False
    return True


def valid_context(value):
    return (
        isinstance(value, dict)
        and value.keys() == {"articleId", "articleTitle", "sentence", "addedAt"}
        and all(isinstance(value[key], str) for key in ("articleId", "articleTitle", "sentence"))
        and unsigned(value["addedAt"])
    )


def valid_data(kind, data):
    if not isinstance(data, dict):
        return False
    if kind == "day":
        return data.keys() == {"words"} and unsigned(data["words"])
    if kind == "pref":
        return data.keys() == {"value"} and unsigned(data["value"]) and data["value"] > 0
    if data.keys() != {"contexts", "savedAt", "srs"}:
        return False
    contexts, srs = data["contexts"], data["srs"]
    return (
        unsigned(data["savedAt"]) and isinstance(contexts, list) and all(map(valid_context, contexts))
        and isinstance(srs, dict) and srs.keys() <= SRS_FIELDS
        and all((unsigned if field == "learningSteps" else number)(value) for field, value in srs.items())
    )


def validate_record(item, timestamp):
    if not isinstance(item, dict) or item.keys() != {"kind", "key", "data", "updatedAt", "deleted"}:
        raise parameter("同步记录字段有误")
    kind, key, data, updated, deleted = (item[field] for field in ("kind", "key", "data", "updatedAt", "deleted"))
    if not valid_key(kind, key) or not unsigned(updated) or type(deleted) is not bool:
        raise parameter("同步记录的类型、键、时间或删除标记无效")
    if len(canonical_json(data)) > MAX_DATA_BYTES:
        raise oversized("单条同步记录的数据不能超过 16 KB")
    if (deleted and data is not None) or (not deleted and not valid_data(kind, data)):
        raise parameter("同步记录的数据格式有误")
    return kind, key, data, timestamp if updated > timestamp + 5 * MINUTE else updated, deleted


def query_int(name, default, minimum, maximum):
    value = request.args.get(name)
    if value is None:
        return default
    if not re.fullmatch(r"[0-9]{1,16}", value) or not minimum <= int(value) <= maximum:
        raise parameter(f"{name} 须为 {minimum} 到 {maximum} 的整数")
    return int(value)


def public_record(row):
    return {"kind": row.kind, "key": row.key, "data": row.data, "updatedAt": row.updated_at, "deleted": row.deleted}


@api.get("/sync")
def pull():
    with authenticated() as (db, user, _session):
        since = query_int("since", 0, 0, MAX_SAFE_INTEGER)
        limit = query_int("limit", MAX_BATCH, 1, MAX_BATCH)
        rows = db.scalars(select(SyncRecord).where(
            SyncRecord.user_id == user.id, SyncRecord.seq > since,
        ).order_by(SyncRecord.seq).limit(limit + 1)).all()
        has_more = len(rows) > limit
        page = rows[:limit]
        result = {
            "records": [public_record(row) for row in page],
            "cursor": page[-1].seq if has_more else max(since, user.sync_seq),
            "hasMore": has_more,
        }
    return success(result)


def apply_records(db, user, records, timestamp):
    identities = list(dict.fromkeys((kind, key) for kind, key, *_ in records))
    existing = {}
    for start in range(0, len(identities), 200):
        rows = db.scalars(select(SyncRecord).where(
            SyncRecord.user_id == user.id,
            tuple_(SyncRecord.kind, SyncRecord.key).in_(identities[start:start + 200]),
        ))
        existing.update({(row.kind, row.key): row for row in rows})
    total = None
    applied = 0
    for kind, key, data, updated, deleted in records:
        row = existing.get((kind, key))
        if row is not None and updated <= row.updated_at:
            continue
        if row is None:
            if total is None:
                total = db.scalar(select(func.count()).select_from(SyncRecord).where(SyncRecord.user_id == user.id))
            if total >= MAX_USER_RECORDS:
                raise oversized("同步记录已达到每个账号 50,000 条的上限")
            row = existing[kind, key] = SyncRecord(user_id=user.id, kind=kind, key=key)
            db.add(row)
            total += 1
        user.sync_seq += 1
        row.seq = user.sync_seq
        row.updated_at = updated
        row.written_at = timestamp
        row.data = data
        row.deleted = deleted
        applied += 1
    return {"applied": applied, "ignored": len(records) - applied, "cursor": user.sync_seq}


@api.post("/sync")
def push():
    with authenticated() as (db, user, _session):
        body = json_body()
        request_id, records = body.get("requestId"), body.get("records")
        if not isinstance(request_id, str) or not re.fullmatch(
            r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", request_id
        ):
            raise parameter("requestId 须为 UUID")
        request_id = str(UUID(request_id))
        if not isinstance(records, list):
            raise parameter("records 须为数组")
        try:
            request_hash = hashlib.sha256(canonical_json(records)).hexdigest()
        except (ValueError, UnicodeError, RecursionError):
            raise parameter("同步记录包含无法保存的 JSON 值") from None
        receipt = db.get(SyncReceipt, (user.id, request_id))
        if receipt is not None:
            if receipt.request_hash != request_hash:
                raise ApiError(409, "request_conflict", "该 requestId 已用于不同的同步内容")
            result = receipt.result
        else:
            if len(records) > MAX_BATCH:
                raise oversized("每次最多提交 500 条同步记录")
            timestamp = now_ms()
            validated = [validate_record(record, timestamp) for record in records]
            result = apply_records(db, user, validated, timestamp)
            db.add(SyncReceipt(user_id=user.id, request_id=request_id, request_hash=request_hash, result=result))
    return success(result)
