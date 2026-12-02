import json
import os
import tempfile

os.environ.setdefault("BILIMALL_DB", f"sqlite:///{tempfile.mkdtemp()}/test.db".replace("\\", "/"))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from tests.test_sessions import LESSON  # noqa: E402


def test_preview_is_answer_free_and_stores_nothing():
    with TestClient(app) as client:
        before = client.get("/api/sessions", params={"active": False}).json()
        view = client.post("/api/preview/play", json={"data": LESSON}).json()
        t1 = LESSON["tasks"]["t1a"]
        assert "correct" not in json.dumps(view["lesson"]["tasks"]["t1a"])  # same answer-free view as students get
        right = next(i for i, o in enumerate(t1["options"]) if o.get("correct"))
        r = client.post("/api/preview/answer", json={"data": LESSON, "task_id": "t1a", "answer": right}).json()
        assert r["points"] == t1["points"] and r["correct"] == [right]  # solution revealed after the check
        res = client.post("/api/preview/result", json={"data": LESSON, "attempts": {"t1a": {"points": r["points"], "status": "auto"}}}).json()
        assert res["points"] == t1["points"] and res["max"] == 30
        assert client.get("/api/sessions", params={"active": False}).json() == before  # no session, no attempts
        assert client.post("/api/preview/play", json={"data": {"x": 1}}).status_code == 422
