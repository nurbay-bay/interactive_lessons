"""M5: homework (online tasks + photo/file + teacher's rubric) and «Догони урок» for absent students."""
import copy

from fastapi.testclient import TestClient

from app.main import app

from .test_sessions import LESSON

HW_LESSON = copy.deepcopy(LESSON)
HW_LESSON["tasks"]["t_hw"] = {"id": "t_hw", "type": "number", "level": "B", "graded": True, "points": 2,
                              "question": {"ru": "Сколько будет 2+2?", "kz": "2+2 нешеге тең?"}, "answer": 4, "tolerance": 0}
HW_LESSON["homework"] = {
    "title": {"ru": "ДЗ", "kz": "ҮТ"}, "text": {"ru": "Сделай", "kz": "Орында"}, "tasks": ["t_hw"], "upload": True,
    "rubric": [{"text": {"ru": "Лента", "kz": "Таспа"}, "points": 3}, {"text": {"ru": "Факт", "kz": "Факт"}, "points": 1}],
    "journal": True,
}


def _setup(client, data=HW_LESSON):
    lid = client.post("/api/lessons", json={"source_md": "x", "data": data}).json()["id"]
    cls = next(c for c in client.get("/api/classes").json() if c["name"] == "5Б")
    students = [s["id"] for s in client.get(f"/api/classes/{cls['id']}/students").json() if not s["has_pin"]]
    sid = client.post("/api/sessions", json={"lesson_id": lid, "class_id": cls["id"]}).json()["id"]
    return sid, students


def test_homework_flow():
    with TestClient(app) as client:
        sid, (st, other, *_) = _setup(client)
        pin = client.get(f"/api/sessions/{sid}/board").json()["session"]["pin"]
        # not given yet: no answers, no files, not on the student's page
        r = client.post(f"/api/sessions/{sid}/answer", json={"student_id": st, "task_id": "t_hw", "answer": 4})
        assert r.status_code == 409 and r.json()["detail"] == "homework_not_given"
        assert not [h for h in client.get(f"/api/students/{st}/todo").json()["homework"] if h["sid"] == sid]

        assert client.post(f"/api/sessions/{sid}/homework", json={"give": True, "due": "2099-01-01"}).json()["due"] == "2099-01-01"
        client.post(f"/api/sessions/{sid}/close")  # homework is done after the lesson
        item = next(h for h in client.get(f"/api/students/{st}/todo").json()["homework"] if h["sid"] == sid)
        assert item["status"] == "todo" and item["max"] == 6 and not item["late"]

        # online task: checked at once, never part of the lesson's descriptors
        before = client.get(f"/api/sessions/{sid}/result", params={"student_id": st}).json()["points"]
        a = client.post(f"/api/sessions/{sid}/answer", json={"student_id": st, "task_id": "t_hw", "answer": 4}).json()
        assert a["points"] == 2
        assert client.get(f"/api/sessions/{sid}/result", params={"student_id": st}).json()["points"] == before

        # a photo of the notebook; a web page is accepted but always downloaded, an .exe is refused
        up = lambda name, body: client.post(f"/api/sessions/{sid}/hw/files", params={"student_id": st},  # noqa: E731
                                            files={"file": (name, body)})
        w = up("тетрадь.jpg", b"\xff\xd8\xff photo").json()
        assert w["files"][0]["name"] == "тетрадь.jpg"
        page = up("page.html", b"<script>alert(1)</script>").json()["files"][1]
        assert up("virus.exe", b"MZ").status_code == 422
        got = client.get(w["files"][0]["url"])
        assert got.content == b"\xff\xd8\xff photo" and got.headers["content-disposition"].startswith("inline")
        html = client.get(page["url"])
        assert html.headers["content-disposition"].startswith("attachment") and "octet-stream" in html.headers["content-type"]
        client.delete(page["url"], params={"student_id": st})
        assert client.get(page["url"]).status_code == 404

        hw = client.post(f"/api/sessions/{sid}/hw/submit", json={"student_id": st, "note": "Готово"}).json()
        assert hw["status"] == "sent" and hw["work"]["note"] == "Готово" and len(hw["work"]["files"]) == 1
        assert client.post(f"/api/sessions/{sid}/hw/submit", json={"student_id": other}).status_code == 422  # nothing to send

        # the teacher checks by the rubric (PIN as for lesson tasks)
        board = client.get(f"/api/sessions/{sid}/hw/board").json()
        row = next(x for x in board["students"] if x["id"] == st)
        assert row["status"] == "sent" and row["tasks"]["t_hw"]["points"] == 2
        bad = client.post(f"/api/sessions/{sid}/hw/review", json={"student_id": st, "ticks": [True, False], "pin": "x"})
        assert bad.status_code == 403
        r = client.post(f"/api/sessions/{sid}/hw/review", json={"student_id": st, "ticks": [True, False], "comment": "Молодец",
                                                                 "pin": pin}).json()
        assert (r["status"], r["points"], r["max"], r["mark"]) == ("checked", 5, 6, 8)
        mine = client.get(f"/api/sessions/{sid}/hw", params={"student_id": st}).json()
        assert mine["work"]["comment"] == "Молодец" and mine["work"]["ticks"] == [True, False]
        assert up("again.png", b"x").status_code == 409  # checked: frozen

        # «на доработку»: the student may change and send again; a manual mark wins
        client.post(f"/api/sessions/{sid}/hw/review", json={"student_id": st, "checked": False, "comment": "Добавь факт", "pin": pin})
        assert client.get(f"/api/sessions/{sid}/hw", params={"student_id": st}).json()["status"] == "started"
        up("fact.png", b"y")
        client.post(f"/api/sessions/{sid}/hw/submit", json={"student_id": st})
        r = client.post(f"/api/sessions/{sid}/hw/review", json={"student_id": st, "ticks": [True, True], "mark": 10, "pin": pin}).json()
        assert r["mark"] == 10 and r["manual_mark"]


def test_homework_late_and_online_only():
    data = copy.deepcopy(HW_LESSON)
    data["homework"].update(upload=False, rubric=[])
    with TestClient(app) as client:
        sid, (st, *_) = _setup(client, data)
        client.post(f"/api/sessions/{sid}/homework", json={"give": True, "due": "2000-01-01"})
        item = next(h for h in client.get(f"/api/students/{st}/todo").json()["homework"] if h["sid"] == sid)
        assert item["late"] and item["status"] == "todo"
        assert client.post(f"/api/sessions/{sid}/hw/files", params={"student_id": st}, files={"file": ("a.png", b"x")}).status_code == 404
        client.post(f"/api/sessions/{sid}/answer", json={"student_id": st, "task_id": "t_hw", "answer": 5})
        item = next(h for h in client.get(f"/api/students/{st}/todo").json()["homework"] if h["sid"] == sid)
        assert item["status"] == "done" and item["mark"] == 0


def test_catch_up_lesson():
    with TestClient(app) as client:
        sid, (came, missed, *rest) = _setup(client, LESSON)
        client.post(f"/api/sessions/{sid}/progress", json={"student_id": came, "stage": 0})
        # while the lesson runs, a closed lesson refuses answers of those who were there
        closed = client.post(f"/api/sessions/{sid}/close").json()
        assert missed in closed["newly_absent"] and came not in closed["newly_absent"]
        r = client.post(f"/api/sessions/{sid}/answer", json={"student_id": came, "task_id": "t1a", "answer": 1})
        assert r.status_code == 409

        todo = client.get(f"/api/students/{missed}/todo").json()["catchup"]
        item = next(x for x in todo if x["sid"] == sid)
        assert item["done"] == 0 and item["total"] > 0
        assert not [x for x in client.get(f"/api/students/{came}/todo").json()["catchup"] if x["sid"] == sid]

        play = client.get(f"/api/sessions/{sid}/play", params={"student_id": missed}).json()
        assert play["catchup"] and play["closed"]
        a = client.post(f"/api/sessions/{sid}/answer", json={"student_id": missed, "task_id": "t1a", "answer": 1})
        assert a.status_code == 200 and a.json()["points"] == 1
        client.post(f"/api/sessions/{sid}/progress", json={"student_id": missed, "stage": 1})

        board = client.get(f"/api/sessions/{sid}/board").json()
        row = next(x for x in board["students"] if x["id"] == missed)
        assert row["absent"] and row["journal"] == "н" and row["catchup"]["points"] == 1
        # the teacher may put the mark from «Догони урок» into the journal
        client.post(f"/api/sessions/{sid}/mark", json={"student_id": missed, "mark": 3})
        row = next(x for x in client.get(f"/api/sessions/{sid}/board").json()["students"] if x["id"] == missed)
        assert row["journal"] == 3
        assert next(x for x in client.get(f"/api/students/{missed}/todo").json()["catchup"] if x["sid"] == sid)["done"] == 1
