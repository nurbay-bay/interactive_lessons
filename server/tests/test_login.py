import os
import tempfile

os.environ.setdefault("BILIMALL_DB", f"sqlite:///{tempfile.mkdtemp()}/test.db".replace("\\", "/"))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


def test_login_flow():
    with TestClient(app) as client:
        classes = client.get("/api/classes").json()
        assert [c["name"] for c in classes] == ["2А", "5Б", "8А", "10А"]
        students = client.get(f"/api/classes/{classes[1]['id']}/students").json()
        with_pin = next(s for s in students if s["has_pin"])
        no_pin = next(s for s in students if not s["has_pin"])

        assert client.post("/api/student/login", json={"student_id": no_pin["id"]}).status_code == 200
        assert client.post("/api/student/login", json={"student_id": with_pin["id"]}).status_code == 401
        ok = client.post("/api/student/login", json={"student_id": with_pin["id"], "pin": "1234"})
        assert ok.status_code == 200 and ok.json()["grade"] == 5


def test_lesson_crud():
    with TestClient(app) as client:
        data = {"format": 1, "meta": {"grade": 5, "quarter": 1, "number": 3, "topic": {"ru": "История", "kz": "Тарих"}}}
        r = client.post("/api/lessons", json={"source_md": "# lesson", "data": data})
        assert r.status_code == 200 and r.json()["title"] == "5 кл. · История"
        lid = r.json()["id"]
        assert client.get(f"/api/lessons/{lid}").json()["source_md"] == "# lesson"
        assert any(x["id"] == lid for x in client.get("/api/lessons").json())
        assert client.post("/api/lessons", json={"source_md": "", "data": {}}).status_code == 422
