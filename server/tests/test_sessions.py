import json
import os
import tempfile
from pathlib import Path

os.environ.setdefault("BILIMALL_DB", f"sqlite:///{tempfile.mkdtemp()}/test.db".replace("\\", "/"))

from fastapi.testclient import TestClient  # noqa: E402

from app.grading import elem_key, journal_mark  # noqa: E402
from app.main import app  # noqa: E402

LESSON = json.loads((Path(__file__).parent / "fixtures" / "example_lesson.json").read_text("utf8"))


def _setup(client):
    lid = client.post("/api/lessons", json={"source_md": "x", "data": LESSON}).json()["id"]
    cls = next(c for c in client.get("/api/classes").json() if c["name"] == "5Б")
    student = next(s for s in client.get(f"/api/classes/{cls['id']}/students").json() if not s["has_pin"])
    sid = client.post("/api/sessions", json={"lesson_id": lid, "class_id": cls["id"]}).json()["id"]
    return sid, student["id"], cls["id"]


def test_student_view_hides_answers():
    with TestClient(app) as client:
        sid, st, _ = _setup(client)
        body = client.get(f"/api/sessions/{sid}/play", params={"student_id": st}).json()
        text = json.dumps(body["lesson"], ensure_ascii=False)
        assert '"correct"' not in text and '"answers"' not in text and '"explain"' not in text
        # teacher column of the КСП is not sent to students
        assert all("teacher" not in s and "assessment" not in s for s in body["lesson"]["stages"])
        assert "Киев" not in text  # checklist expected answers stay hidden
        order = body["lesson"]["tasks"]["t2"]["items"]
        assert [i["text"] for i in order] != [i for i in LESSON["tasks"]["t2"]["items"]]


def test_scoring_and_result():
    with TestClient(app) as client:
        sid, st, _ = _setup(client)
        post = lambda tid, ans: client.post(f"/api/sessions/{sid}/answer", json={"student_id": st, "task_id": tid, "answer": ans})  # noqa: E731

        r = post("t2", [elem_key(sid, "t2", "item", i) for i in range(6)])
        assert r.json()["points"] == 6 and r.json()["correct"]
        assert post("t2", []).status_code == 409  # graded: checked once

        assert post("t3", {str(i): elem_key(sid, "t3", "right", i) for i in range(5)}).json()["points"] == 5
        truth = [0, 0, 1, 1, 2, 2, 3, 3]
        assert post("t4", {elem_key(sid, "t4", "item", k): g for k, g in enumerate(truth)}).json()["points"] == 8
        assert post("t5", [True, False, True, True]).json()["points"] == 3
        assert post("t1a", 1).json()["points"] == 1
        assert post("t1b", 0).json()["points"] == 0
        # practice: student fills fields; the teacher confirms later
        assert post("t_prac", ["a", "b", "c", "d"]).json()["status"] == "pending"
        # star tasks are practice: may retry until correct
        assert post("t_star1", 300).json()["points"] == 0
        assert post("t_star1", 304).json()["points"] == 1

        res = client.get(f"/api/sessions/{sid}/result", params={"student_id": st}).json()
        assert res["max"] == 30 and res["points"] == 6 + 5 + 8 + 3 + 1
        assert res["preliminary"] and res["pending_tasks"] == ["t_prac"]
        assert res["mark"] == journal_mark(23, 30) == 8
        by_id = {d["id"]: d for d in res["descriptors"]}
        assert by_id["d_facts"]["level"] == "low" and by_id["d_facts"]["recommendation"]
        assert by_id["d_chrono"]["level"] == "high" and by_id["d_chrono"]["recommendation"] is None


def test_wrong_class_forbidden():
    with TestClient(app) as client:
        sid, _, _ = _setup(client)
        other = next(c for c in client.get("/api/classes").json() if c["name"] == "2А")
        stranger = client.get(f"/api/classes/{other['id']}/students").json()[1]["id"]
        assert client.get(f"/api/sessions/{sid}/play", params={"student_id": stranger}).status_code == 403
