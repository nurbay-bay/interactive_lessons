"""M5: XP, levels and badges are derived from stored work."""
from fastapi.testclient import TestClient

from app.gamify import level_of_xp
from app.grading import elem_key
from app.main import app

from .test_sessions import _setup


def test_levels():
    assert level_of_xp(0)["level"] == 1 and level_of_xp(49)["level"] == 1
    assert level_of_xp(50)["level"] == 2 and level_of_xp(200)["level"] == 3


def test_xp_and_badges():
    with TestClient(app) as client:
        sid, st, _ = _setup(client)
        base = client.get(f"/api/students/{st}/progress").json()["xp"]  # the test database is shared
        client.post(f"/api/sessions/{sid}/answer", json={"student_id": st, "task_id": "t2",
                                                         "answer": [elem_key(sid, "t2", "item", i) for i in range(6)]})
        p = client.get(f"/api/students/{st}/progress").json()
        assert p["xp"] >= base + 6 * 5  # points of the answer; the same when asked again
        assert client.get(f"/api/students/{st}/progress").json()["xp"] == p["xp"]
        # a teacher gives «help» badges by hand; automatic ones cannot be given
        assert client.post(f"/api/students/{st}/badges", json={"code": "mastery_3"}).status_code == 422
        for _ in range(3):
            q = client.post(f"/api/students/{st}/badges", json={"code": "peer_help"}).json()
        codes = [b["code"] for b in q["badges"]]
        assert "peer_help" in codes and "peer_help_3" in codes
        assert client.get("/api/students/999999/progress").status_code == 404
