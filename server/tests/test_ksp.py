import os
import tempfile

os.environ.setdefault("BILIMALL_DB", f"sqlite:///{tempfile.mkdtemp()}/test.db".replace("\\", "/"))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


def test_ksp_profiles_roundtrip():
    with TestClient(app) as client:
        first = client.get("/api/ksp/profiles").json()
        assert first["teacher_name"] and first["school_name"]

        prof = {"id": "p1", "name": "Школа №1", "lang": "kz", "header": [{"id": "topic", "on": True}], "body": []}
        assert client.put("/api/ksp/profiles", json={"profiles": [prof]}).status_code == 200
        assert client.get("/api/ksp/profiles").json()["profiles"] == [prof]

        # a second save must replace, not merge
        prof2 = {**prof, "id": "p2"}
        client.put("/api/ksp/profiles", json={"profiles": [prof2]})
        assert [p["id"] for p in client.get("/api/ksp/profiles").json()["profiles"]] == ["p2"]


def test_ksp_profiles_validation():
    with TestClient(app) as client:
        dup = [{"id": "a", "header": [], "body": []}, {"id": "a", "header": [], "body": []}]
        assert client.put("/api/ksp/profiles", json={"profiles": dup}).status_code == 422
        assert client.put("/api/ksp/profiles", json={"profiles": [{"id": "a", "header": []}]}).status_code == 422
