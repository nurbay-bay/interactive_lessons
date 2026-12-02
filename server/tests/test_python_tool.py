import copy
import json
import os
import shutil
import tempfile

import pytest

os.environ.setdefault("BILIMALL_DB", f"sqlite:///{tempfile.mkdtemp()}/test.db".replace("\\", "/"))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from tests.test_sessions import LESSON  # noqa: E402

TOOL_TASK = {
    "id": "t_py", "type": "tool", "tool": "python", "level": "B", "graded": True, "check": "auto",
    "descriptor": "d_inv", "points": 5, "question": {"ru": "Факториал", "kz": "Факториал"}, "hints": [],
    "config": {"starter": "def fact(n):\n    pass\n", "attempts": 2},
    "checks": [
        {"type": "io", "input": "5", "output": "120", "points": 2},
        {"type": "call", "expr": "fact(6)", "expect": 720, "points": 2, "hidden": True},
        {"type": "code", "must": [r"def\s+fact"], "points": 1},
    ],
}
GOOD = "def fact(n):\n    return 1 if n <= 1 else n * fact(n - 1)\nprint(fact(int(input())))\n"
HALF = "def fact(n):\n    return 120\nprint(fact(int(input())))\n"


@pytest.mark.skipif(not shutil.which("node"), reason="node is required for the Python checker")
def test_python_tool_task():
    lesson = copy.deepcopy(LESSON)
    lesson["tasks"]["t_py"] = TOOL_TASK
    lesson["stages"][0]["items"].append("t_py")
    with TestClient(app) as client:
        lid = client.post("/api/lessons", json={"source_md": "x", "data": lesson}).json()["id"]
        cls = next(c for c in client.get("/api/classes").json() if c["name"] == "5Б")
        st = client.get(f"/api/classes/{cls['id']}/students").json()[1]["id"]
        sid = client.post("/api/sessions", json={"lesson_id": lid, "class_id": cls["id"]}).json()["id"]

        view = client.get(f"/api/sessions/{sid}/play", params={"student_id": st}).json()["lesson"]["tasks"]["t_py"]
        assert "720" not in json.dumps(view)  # hidden check stays secret
        assert view["checks"][0]["output"] == "120"  # visible example

        post = lambda code: client.post(f"/api/sessions/{sid}/answer", json={"student_id": st, "task_id": "t_py", "answer": code})  # noqa: E731
        r = post(HALF).json()
        assert r["last_points"] == 3 and r["attempts_left"] == 1  # io + code pass, hidden call fails
        assert "expected" not in r["checks"][1]  # hidden: no expected value revealed
        r = post(GOOD).json()
        assert r["points"] == 5 and r["attempts_left"] == 0
        assert post(GOOD).status_code == 409  # attempts exhausted


@pytest.mark.skipif(not shutil.which("node"), reason="node is required for the Python checker")
def test_infinite_loop_times_out(monkeypatch):
    from app import tools
    monkeypatch.setattr(tools, "TIMEOUT_S", 4)
    res = tools.run_python_checks("while True:\n    pass\n", [{"type": "io", "output": "1"}])
    assert res["points"] == 0 and res["results"][0]["reason"] == "timeout"
