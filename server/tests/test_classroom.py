import json
import os
import tempfile
from datetime import datetime

os.environ.setdefault("BILIMALL_DB", f"sqlite:///{tempfile.mkdtemp()}/test.db".replace("\\", "/"))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from tests.test_board import _setup  # noqa: E402
from tests.test_sessions import LESSON  # noqa: E402


def _t(s: str) -> datetime:
    return datetime.fromisoformat(s.rstrip("Z"))


def test_teacher_led_stage_lock_timer():
    with TestClient(app) as client:
        sid, _ = _setup(client)
        ctl = lambda **body: client.post(f"/api/sessions/{sid}/control", json=body)  # noqa: E731

        live = client.get(f"/api/sessions/{sid}/live").json()
        assert live["mode"] == "self" and live["stage"] == 0 and not live["locked"] and live["timer"] is None
        assert "pick" not in live  # students do not see who was picked

        assert ctl(mode="teacher_led", stage=2, locked=True).json()["stage"] == 2
        live = client.get(f"/api/sessions/{sid}/live").json()
        assert live["mode"] == "teacher_led" and live["stage"] == 2 and live["locked"]
        assert ctl(stage=99).status_code == 422 and ctl(mode="x").status_code == 422

        # timer: default length = minutes of the open stage
        minutes = LESSON["stages"][2]["minutes"]
        c = ctl(timer="start").json()
        assert c["timer"]["total"] == minutes * 60
        assert abs((_t(c["timer"]["ends_at"]) - _t(c["now"])).total_seconds() - minutes * 60) < 2
        c = ctl(timer="pause").json()
        assert "ends_at" not in c["timer"] and minutes * 60 - 2 < c["timer"]["left"] <= minutes * 60
        c = ctl(timer="add", seconds=60).json()
        assert c["timer"]["left"] > minutes * 60 and c["timer"]["total"] >= c["timer"]["left"]
        assert "ends_at" in ctl(timer="resume").json()["timer"]
        assert ctl(timer="stop").json()["timer"] is None
        assert ctl(timer="start", seconds=0).status_code == 422

        # the board shows the same control + what the teacher does at each stage
        board = client.get(f"/api/sessions/{sid}/board").json()
        assert board["control"]["stage"] == 2 and board["stages"][2]["minutes"] == minutes
        assert "teacher" in board["stages"][0]


def test_random_pick_and_projector():
    with TestClient(app) as client:
        sid, (a, b, c) = _setup(client)
        ctl = lambda **body: client.post(f"/api/sessions/{sid}/control", json=body)  # noqa: E731

        # nobody logged in yet (an unplugged lesson): anyone not absent may be picked
        client.post(f"/api/sessions/{sid}/absent", json={"student_ids": [c], "absent": True})
        assert ctl(pick=True).json()["pick"]["id"] in (a, b)

        client.post(f"/api/sessions/{sid}/progress", json={"student_id": a, "stage": 1})
        client.post(f"/api/sessions/{sid}/progress", json={"student_id": b, "stage": 1})
        seen = [ctl(pick=True).json()["pick"] for _ in range(4)]
        # the first pick above opened a round; seen[0] closes it, seen[1:3] is a full new round
        assert {p["id"] for p in seen[1:3]} == {a, b}  # no repeats until everyone was picked
        assert [p["n"] for p in seen] == [2, 3, 4, 5]
        assert ctl(pick=False).json()["pick"] is None

        proj = client.get(f"/api/sessions/{sid}/projector").json()
        text = json.dumps(proj["lesson"], ensure_ascii=False)
        assert '"correct"' not in text and '"answers"' not in text and "Киев" not in text
        assert all("teacher" not in s for s in proj["lesson"]["stages"])

        client.post(f"/api/sessions/{sid}/answer", json={"student_id": a, "task_id": "t2", "answer": ["x"] * 6})
        lv = client.get(f"/api/sessions/{sid}/projector/live").json()
        assert lv["present"] == 2 and lv["joined"] == 2 and lv["on_stage"][1] == 2 and lv["not_joined"] == []
        assert lv["tasks"]["t2"]["done"] == 1 and lv["tasks"]["t2"]["avg_pct"] == 0
        assert ctl(show="live").json()["show"] == "live" and ctl(show="x").status_code == 422
        assert "name" not in json.dumps({k: v for k, v in lv.items() if k != "control"})  # no names next to results


def test_presence_is_one_row_per_student():
    """Two first heartbeats at once used to create two presence rows; the board then showed a stale stage."""
    from sqlalchemy import text

    from app.db import engine, unique_presence

    with TestClient(app) as client:
        sid, (a, b, _) = _setup(client)
        progress = lambda st, stage: client.post(f"/api/sessions/{sid}/progress", json={"student_id": st, "stage": stage})  # noqa: E731
        # an old database: the index is not there yet and a duplicate row exists
        with engine.begin() as conn:
            conn.execute(text("DROP INDEX IF EXISTS ux_presence_student"))
            for stage, seen, applied in ((0, "2026-01-01 08:00:00", '["u1"]'), (3, "2026-01-01 08:05:00", '["u2"]')):
                conn.execute(text("INSERT INTO sessionpresence (session_id, student_id, stage, last_seen, applied) "
                                  "VALUES (:s, :st, :stage, :seen, :ap)"), {"s": sid, "st": a, "stage": stage, "seen": seen, "ap": applied})
        unique_presence()
        with engine.begin() as conn:
            rows = conn.execute(text("SELECT stage, applied FROM sessionpresence WHERE session_id = :s AND student_id = :st"),
                                {"s": sid, "st": a}).all()
        assert len(rows) == 1 and rows[0].stage == 3 and json.loads(rows[0].applied) == ["u1", "u2"]

        progress(a, 5)
        progress(b, 1)
        progress(b, 2)
        stages = {r["id"]: r["stage"] for r in client.get(f"/api/sessions/{sid}/board").json()["students"]}
        assert stages[a] == 5 and stages[b] == 2
        with engine.begin() as conn:
            n = conn.execute(text("SELECT COUNT(*) FROM sessionpresence WHERE session_id = :s"), {"s": sid}).scalar()
        assert n == 2


def test_control_clicks_at_once_do_not_overwrite_each_other():
    from concurrent.futures import ThreadPoolExecutor

    with TestClient(app) as client:
        sid, _ = _setup(client)
        bodies = [{"stage": 3}, {"show": "live"}, {"locked": True}, {"mode": "teacher_led"}, {"timer": "start"}] * 4
        with ThreadPoolExecutor(8) as pool:
            assert all(r.status_code == 200 for r in pool.map(lambda b: client.post(f"/api/sessions/{sid}/control", json=b), bodies))
        c = client.get(f"/api/sessions/{sid}/projector/live").json()["control"]
        assert (c["stage"], c["show"], c["locked"], c["mode"]) == (3, "live", True, "teacher_led") and c["timer"]


def test_health_run_and_interactive_results():
    with TestClient(app) as client:
        sid, (a, b, _) = _setup(client)
        ctl = lambda **body: client.post(f"/api/sessions/{sid}/control", json=body)  # noqa: E731
        inter = lambda st, item, v: client.post(f"/api/sessions/{sid}/interactive", json={"student_id": st, "item_id": item, "value": v})  # noqa: E731

        # the teacher starts the physical minute on every screen; a reflection cannot be «run»
        run = ctl(run="w_phys").json()["run"]
        assert run["id"] == "w_phys" and run["at"]
        assert client.get(f"/api/sessions/{sid}/live").json()["run"]["id"] == "w_phys"
        assert ctl(run="w_reflect").status_code == 422 and ctl(run="nope").status_code == 422
        assert ctl(run="").json()["run"] is None
        ctl(run="w_phys")
        assert ctl(stage=1).json()["run"] is None  # a new stage stops it

        # reflections of any template feed the 🚦 column; the projector gets values without names
        inter(a, "w_light", {"light": "red"})  # mood at the start
        inter(a, "w_reflect", {"light": "green", "score": 5, "text": "Самое интересное — ENIAC"})
        inter(b, "w_lab", {"choices": [0, 1, 2, 3], "name": "Умные очки"})
        rows = {r["id"]: r for r in client.get(f"/api/sessions/{sid}/board").json()["students"]}
        assert rows[a]["reflection"] == {"light": "green", "text": "Самое интересное — ENIAC"}
        assert rows[b]["reflection"] is None
        rep = client.get(f"/api/sessions/{sid}/report").json()["reflection"]
        assert rep["lights"] == {"green": 1} and rep["phrases"][0]["text"].startswith("Самое")

        lv = client.get(f"/api/sessions/{sid}/projector/live").json()
        assert lv["interactives"]["w_lab"] == [{"choices": [0, 1, 2, 3], "name": "Умные очки"}]
        assert lv["lights"] == {"green": 1}  # the mood light at the start does not count
        names = {r["name"] for r in rows.values()}
        assert not any(n in json.dumps(lv["interactives"], ensure_ascii=False) for n in names)


def test_quick_next_clicks_add_up():
    with TestClient(app) as client:
        sid, _ = _setup(client)
        ctl = lambda **body: client.post(f"/api/sessions/{sid}/control", json=body)  # noqa: E731
        for _ in range(3):
            ctl(move=1)
        assert client.get(f"/api/sessions/{sid}/live").json()["stage"] == 3
        assert ctl(move=-10).json()["stage"] == 0  # never below the first stage
        assert ctl(move=99).json()["stage"] == len(LESSON["stages"]) - 1
