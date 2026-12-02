import os
import tempfile

os.environ.setdefault("BILIMALL_DB", f"sqlite:///{tempfile.mkdtemp()}/test.db".replace("\\", "/"))

from fastapi.testclient import TestClient  # noqa: E402

from app.grading import elem_key  # noqa: E402
from app.main import app  # noqa: E402
from tests.test_sessions import LESSON  # noqa: E402


def _setup(client):
    lid = client.post("/api/lessons", json={"source_md": "x", "data": LESSON}).json()["id"]
    cls = next(c for c in client.get("/api/classes").json() if c["name"] == "5Б")
    students = client.get(f"/api/classes/{cls['id']}/students").json()
    sid = client.post("/api/sessions", json={"lesson_id": lid, "class_id": cls["id"]}).json()["id"]
    return sid, [s["id"] for s in students]


def test_board_review_absent_mark_report():
    with TestClient(app) as client:
        sid, (a, b, c) = _setup(client)
        api = lambda path, body: client.post(f"/api/sessions/{sid}/{path}", json=body)  # noqa: E731

        # a and b join; c does not show up
        api("progress", {"student_id": a, "stage": 4})
        api("progress", {"student_id": b, "stage": 1})
        board = client.get(f"/api/sessions/{sid}/board").json()
        assert board["not_joined"] == [c]
        pin = board["session"]["pin"]
        assert len(pin) == 4
        assert {r["id"]: r["stage"] for r in board["students"]}[a] == 4

        api("absent", {"student_ids": [c], "absent": True})

        # a: perfect auto tasks + practice confirmed by the teacher
        api("answer", {"student_id": a, "task_id": "t2", "answer": [elem_key(sid, "t2", "item", i) for i in range(6)]})
        api("answer", {"student_id": a, "task_id": "t_prac", "answer": ["Киев", "17468", "Шиккард", "x"]})
        assert api("review", {"student_id": a, "task_id": "t_prac", "ticks": [True] * 5, "pin": "0000" if pin != "0000" else "1111"}).status_code == 403
        assert api("review", {"student_id": a, "task_id": "t_prac", "ticks": [True, True, False, True, True], "pin": pin}).json()["points"] == 4
        # a resubmit after confirmation must not reset the teacher's score
        assert api("answer", {"student_id": a, "task_id": "t_prac", "answer": ["x"]}).status_code == 409

        row = {r["id"]: r for r in client.get(f"/api/sessions/{sid}/board").json()["students"]}
        assert row[a]["result"]["points"] == 6 + 4 and not row[a]["result"]["preliminary"]
        assert row[c]["journal"] == "н"

        api("mark", {"student_id": b, "mark": 7})
        rep = client.get(f"/api/sessions/{sid}/report").json()
        assert rep["present"] == 2 and rep["absent"] == 1
        journal = {j["name"]: j for j in rep["journal"]}
        assert any(j["manual"] and j["mark"] == 7 for j in journal.values())
        d_facts = next(d for d in rep["descriptors"] if d["id"] == "d_facts")
        assert d_facts["high"] == 0 and d_facts["mid"] == 1  # a got 2 of 3 facts

        # a late student is no longer absent once the player reports progress
        api("progress", {"student_id": c, "stage": 0})
        assert client.get(f"/api/sessions/{sid}/board").json()["students"][[r["id"] for r in board["students"]].index(c)]["absent"] is False

        csv = client.get(f"/api/sessions/{sid}/report.csv")
        assert csv.status_code == 200 and csv.text.startswith("﻿ФИО;")


def test_mobile_marks():
    """The teacher's phone: PIN-protected list of manual tasks; a tick saved there shows up again."""
    with TestClient(app) as client:
        sid, (a, *_rest) = _setup(client)
        pin = client.get(f"/api/sessions/{sid}/board").json()["session"]["pin"]
        wrong = "0000" if pin != "0000" else "1111"
        assert client.get(f"/api/sessions/{sid}/mobile", params={"pin": wrong}).status_code == 403
        m = client.get(f"/api/sessions/{sid}/mobile", params={"pin": pin}).json()
        assert "t_prac" in m["tasks"] and any("t_prac" in st["tasks"] for st in m["stages"])
        assert "t2" not in m["tasks"]  # machine-checked tasks are not marked by hand
        n = len(m["tasks"]["t_prac"]["items"])
        r = client.post(f"/api/sessions/{sid}/review", json={"student_id": a, "task_id": "t_prac", "ticks": [True] + [False] * (n - 1), "pin": pin})
        assert r.status_code == 200
        m = client.get(f"/api/sessions/{sid}/mobile", params={"pin": pin}).json()
        assert next(s for s in m["students"] if s["id"] == a)["ticks"]["t_prac"][0] is True
