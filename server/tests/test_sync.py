import json
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from sqlalchemy import insert, select

from server.api import DAY, MINUTE
from server.models import LoginSession, RateWindow, SyncRecord, User

from .conftest import error, login, post, register


SYNC = "/app/api/sync"
DAY_KEY = "2026-11-19:device-A"


def record(timestamp, kind="day", key=DAY_KEY, data=None, deleted=False):
    return {"kind": kind, "key": key, "data": data if data is not None or deleted else {"words": 2},
            "updatedAt": timestamp, "deleted": deleted}


def push(client, *records, request_id=None):
    return post(client, "sync", json={"requestId": request_id or str(uuid4()), "records": list(records)})


def test_learning_steps_round_trip(client, clock):
    assert register(client).status_code == 200
    words = [record(clock.now, "word", key, {"contexts": [], "savedAt": clock.now, "srs": srs})
             for key, srs in (("legacy", {}), ("zero", {"learningSteps": 0}), ("later", {"learningSteps": 2}))]
    assert push(client, *words).json["data"]["applied"] == len(words)
    assert client.get(SYNC).json["data"]["records"] == words


@pytest.mark.parametrize("value", [-1, 1.5, True, "1", None, 2**53])
def test_learning_steps_rejects_invalid_values(client, clock, value):
    assert register(client).status_code == 200
    item = record(clock.now, "word", "learn", {"contexts": [], "savedAt": clock.now,
                                              "srs": {"learningSteps": value}})
    error(push(client, item), 400, "invalid_input")
    assert client.get(SYNC).json["data"]["records"] == []


def test_isolation_and_cursor_pagination(app, client, clock):
    assert register(client).status_code == 200
    other = app.test_client()
    assert register(other, "reader_two").status_code == 200
    item = record(clock.now)
    context = {"articleId": "local-id", "articleTitle": "A title", "sentence": "An example.", "addedAt": clock.now}
    word = record(clock.now, "word", "learn", {"contexts": [context], "savedAt": clock.now,
                                               "srs": {"due": clock.now, "stability": 1.25, "reps": 1}})
    pref = record(clock.now, "pref", "dailyGoal", {"value": 15})
    assert push(client, item, word, pref).json["data"] == {"applied": 3, "ignored": 0, "cursor": 3}
    assert other.get(SYNC).json["data"] == {"records": [], "cursor": 0, "hasMore": False}
    assert push(other, record(clock.now, data={"words": 35})).json["data"]["cursor"] == 1
    assert client.get(SYNC + "?limit=2").json["data"] == {"records": [item, word], "cursor": 2, "hasMore": True}
    assert client.get(SYNC + "?since=2&limit=2").json["data"] == {"records": [pref], "cursor": 3, "hasMore": False}
    assert client.get(SYNC + "?since=3").json["data"] == {"records": [], "cursor": 3, "hasMore": False}
    error(app.test_client().get(SYNC), 401)
    error(push(app.test_client(), item), 401)


def test_last_writer_equal_future_and_tombstones(client, clock):
    assert register(client).status_code == 200
    assert push(client, record(clock.now - 10)).json["data"]["applied"] == 1
    result = push(client, record(clock.now - 10, data={"words": 99}), record(clock.now - 11))
    assert result.json["data"] == {"applied": 0, "ignored": 2, "cursor": 1}
    assert client.get(SYNC).json["data"]["records"][0]["data"] == {"words": 2}
    assert push(client, record(clock.now - 5, data={"words": 4})).json["data"]["cursor"] == 2
    assert push(client, record(clock.now + 5 * MINUTE + 1, data={"words": 8})).json["data"]["cursor"] == 3
    assert client.get(SYNC + "?since=2").json["data"]["records"] == [record(clock.now, data={"words": 8})]
    assert push(client, record(clock.now + 5 * MINUTE)).json["data"]["cursor"] == 4
    assert client.get(SYNC).json["data"]["records"][0]["updatedAt"] == clock.now + 5 * MINUTE
    tombstone = record(clock.now + 5 * MINUTE + 1, deleted=True)
    clock.now += MINUTE
    assert push(client, tombstone).json["data"]["cursor"] == 5
    assert push(client, record(clock.now)).json["data"]["ignored"] == 1
    assert client.get(SYNC + "?since=4").json["data"]["records"] == [tombstone]


def test_receipts_after_other_writes_and_by_user(app, client, clock):
    assert register(client).status_code == 200
    first_request = str(uuid4())
    original = record(clock.now)
    first = push(client, original, request_id=first_request).json
    assert push(client, record(clock.now + 1)).json["data"]["cursor"] == 2
    reordered = dict(reversed(list(original.items())))
    assert push(client, reordered, request_id=first_request.upper()).json == first
    error(push(client, record(clock.now + 1), request_id=first_request), 409, "request_conflict")
    other = app.test_client()
    assert register(other, "another_reader").status_code == 200
    assert push(other, record(clock.now + 1), request_id=first_request).json == first


def test_concurrent_duplicate_and_writers(app, client, clock):
    assert register(client).status_code == 200
    device = app.test_client()
    assert login(device).status_code == 200
    request_id = str(uuid4())

    def concurrent(left, right):
        barrier = Barrier(2, timeout=5)

        def write(agent, sequence, key):
            barrier.wait()
            result = push(agent, sequence, request_id=key)
            assert result.status_code == 200, result.get_data(as_text=True)
            return result.json["data"]

        with ThreadPoolExecutor(max_workers=2) as pool:
            one = pool.submit(write, client, *left)
            two = pool.submit(write, device, *right)
            return one.result(10), two.result(10)

    item = record(clock.now)
    replies = concurrent((item, request_id), (item, request_id))
    assert replies == ({"applied": 1, "ignored": 0, "cursor": 1},) * 2
    replies = concurrent(
        (record(clock.now, "pref", "dailyGoal", {"value": 12}), str(uuid4())),
        (record(clock.now + 22, data={"words": 8}), str(uuid4())),
    )
    assert {result["cursor"] for result in replies} == {2, 3}
    assert client.get(SYNC).json["data"]["cursor"] == 3


@pytest.mark.parametrize("bad_record", [
    {"kind": "pdf"}, {"kind": "pref", "key": "aiKey"}, {"kind": "day", "key": "2026-02-30:dev"},
    {"kind": "word", "key": "UPPER"}, {"data": {"words": True}}, {"updatedAt": False},
    {"deleted": True}, {"kind": "word", "key": "learn", "data": {"entry": {"definitions": []}}},
    {"kind": "word", "key": "learn", "data": {"contexts": [], "savedAt": 5, "srs": {"other": "secret"}}},
])
def test_invalid_records_leave_no_partial_write(client, clock, bad_record):
    assert register(client).status_code == 200
    item = record(clock.now)
    error(push(client, item, item | bad_record), 400, "invalid_input")
    assert client.get(SYNC).json["data"]["records"] == []


def test_invalid_queries_and_body(client, clock):
    assert register(client).status_code == 200
    for query in ("since=-1", "limit=0", "limit=501", "since=abc"):
        error(client.get(f"{SYNC}?{query}"), 400, "invalid_input")
    error(push(client, record(clock.now), request_id="not-a-uuid"), 400)
    error(post(client, "sync", data=b"bad json", content_type="application/json"), 400)


def test_body_batch_and_data_byte_limits(client, clock):
    assert register(client).status_code == 200
    body = json.dumps({"requestId": str(uuid4()), "records": []}).encode("utf-8")
    accepted = body.ljust(1024 * 1024)
    assert post(client, "sync", data=accepted, content_type="application/json").status_code == 200
    error(post(client, "sync", data=accepted + b" ", content_type="application/json"), 413, "too_large")
    items = [record(clock.now, key=f"2026-11-19:device-{index}") for index in range(500)]
    assert push(client, *items).json["data"]["applied"] == 500
    error(push(client, *items, record(clock.now)), 413, "too_large")
    context = {"articleId": "a", "articleTitle": "A", "sentence": "中" * 5500, "addedAt": clock.now}
    oversized = record(clock.now, "word", "learn", {"contexts": [context], "savedAt": clock.now, "srs": {}})
    error(push(client, oversized), 413, "too_large")


def test_50000_record_limit_and_atomic_rollback(app, client, clock):
    assert register(client).status_code == 200
    with app.extensions["database"].transaction() as db:
        user = db.scalar(select(User))
        user.sync_seq = 49_999
        for start in range(1, 50_000, 5000):
            db.execute(insert(SyncRecord), [
                {"user_id": user.id, "kind": "day", "key": f"2026-11-19:device-{index}",
                 "data": {"words": 2}, "seq": index, "updated_at": clock.now,
                 "written_at": clock.now, "deleted": False}
                for index in range(start, min(start + 5000, 50_000))
            ])
    limit_id = str(uuid4())
    item = record(clock.now, key="2026-11-19:new")
    error(push(client, item, record(clock.now), request_id=limit_id), 413)
    assert client.get(SYNC + "?since=49999").json["data"]["records"] == []
    assert push(client, item, request_id=limit_id).json["data"]["cursor"] == 50_000
    assert push(client, item | {"updatedAt": clock.now + 1}).json["data"]["cursor"] == 50_001
    error(push(client, record(clock.now)), 413)


def test_prune_uses_server_tombstone_age_and_keeps_cursor(app, client, clock):
    assert register(client).status_code == 200
    old_time = clock.now - 500 * DAY
    tombstone = record(old_time, deleted=True)
    content = record(old_time, "pref", "dailyGoal", {"value": 30})
    assert push(client, tombstone, content).json["data"]["cursor"] == 2
    cli = app.test_cli_runner()
    clock.now += 180 * DAY - 1
    result = cli.invoke(args=["prune"])
    assert result.exit_code == 0 and "墓碑 0 条" in result.output
    clock.now += 1
    newer_device = app.test_client()
    assert login(newer_device).status_code == 200
    result = cli.invoke(args=["prune"])
    assert result.exit_code == 0 and "墓碑 1 条" in result.output
    with app.extensions["database"].transaction() as db:
        assert len(db.scalars(select(LoginSession)).all()) == 1
        assert all(row.expires_at > clock.now for row in db.scalars(select(RateWindow)))
    assert newer_device.get(SYNC).json["data"] == {"records": [content], "cursor": 2, "hasMore": False}
