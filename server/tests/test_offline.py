"""M4 offline: obfuscated checking key, syncing answers given without a connection."""
import json

from fastapi.testclient import TestClient

from app.grading import elem_key
from app.main import app
from app.offline import deobfuscate, obfuscate

from .test_sessions import LESSON, _setup


def test_obfuscation_roundtrip_and_js_vector():
    obj = {"a": "привет", "n": [1, 2]}
    # the same vector is checked in web/src/lesson/offline.test.ts: both sides must agree byte for byte
    box = obfuscate(obj, seed=12345)
    assert box["d"] == "AY3ByOlASIepzG5nktXbSYzwaK7NL+5XjhS1c32+"
    assert deobfuscate(box) == obj


def test_play_sends_key_without_plain_answers():
    with TestClient(app) as client:
        sid, st, _ = _setup(client)
        body = client.get(f"/api/sessions/{sid}/play", params={"student_id": st}).json()
        raw = json.dumps(body["offline_key"], ensure_ascii=False)
        assert "Киев" not in raw and "ENIAC" not in raw and "correct" not in raw
        key = deobfuscate(body["offline_key"])
        assert key["t1a"]["g"]["correct"] == [1]
        assert key["t2"]["g"]["keys"] == [elem_key(sid, "t2", "item", i) for i in range(6)]
        assert key["t_star1"]["g"] == {"answer": 304, "tolerance": 0}
        assert "t_prac" not in key  # teacher-checked tasks need no key


def test_sync_rechecks_skips_done_and_accepts_closed_session():
    with TestClient(app) as client:
        sid, st, _ = _setup(client)
        client.post(f"/api/sessions/{sid}/answer", json={"student_id": st, "task_id": "t1a", "answer": 1})
        client.post(f"/api/sessions/{sid}/close")
        items = [
            {"task_id": "t1a", "answer": 0},  # already checked online: skipped
            {"task_id": "t1b", "answer": 0},
            {"task_id": "t_star1", "answer": 300},
            {"task_id": "t_star1", "answer": 304},  # practice: retried offline, in order
            {"task_id": "nope", "answer": 1},
        ]
        r = client.post(f"/api/sessions/{sid}/sync", json={"student_id": st, "items": items, "stage": 2}).json()
        assert [x["ok"] for x in r["results"]] == [False, True, True, True, False]
        assert r["results"][0]["error"] == "already_checked"
        assert r["attempts"]["t1a"]["points"] == 1  # the online answer stays
        assert r["attempts"]["t_star1"]["points"] == 1 and r["attempts"]["t_star1"]["tries"] == 2
        board = client.get(f"/api/sessions/{sid}/board").json()
        row = next(x for x in board["students"] if x["id"] == st)
        assert row["attempts"]["t1b"]["offline"] and not row["attempts"]["t1a"]["offline"]
        assert row["stage"] == 2


def test_sync_interactive():
    with TestClient(app) as client:
        sid, st, _ = _setup(client)
        iid = next(iter(LESSON["interactives"]))
        r = client.post(f"/api/sessions/{sid}/sync", json={"student_id": st, "items": [
            {"kind": "interactive", "task_id": iid, "answer": {"light": "green"}}]}).json()
        assert r["results"][0]["ok"] and r["attempts"][iid]["answer"] == {"light": "green"}
