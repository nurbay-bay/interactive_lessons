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

DISTANCE = {"type": "distance", "min": 8, "max": 22}
TOOL_TASK = {
    "id": "t_rb", "type": "tool", "tool": "robot", "level": "B", "graded": True, "check": "auto",
    "descriptor": "d_inv", "points": 4, "question": {"ru": "Стена", "kz": "Қабырға"}, "hints": [],
    "config": {"field": {"walls": [[40, 30, 160, 30]]}, "attempts": 2},
    "checks": [
        {**DISTANCE, "points": 2},
        {**DISTANCE, "field": {"walls": [[40, 65, 160, 65]]}, "hidden": True, "points": 2},
    ],
    "solution": {"program": [{"op": "stop"}]},
}


@pytest.mark.skipif(not shutil.which("node"), reason="node is required for the tool checker")
def test_robot_tool_task():
    lesson = copy.deepcopy(LESSON)
    lesson["tasks"]["t_rb"] = TOOL_TASK
    lesson["stages"][0]["items"].append("t_rb")
    with TestClient(app) as client:
        lid = client.post("/api/lessons", json={"source_md": "x", "data": lesson}).json()["id"]
        cls = next(c for c in client.get("/api/classes").json() if c["name"] == "5Б")
        st = client.get(f"/api/classes/{cls['id']}/students").json()[0]["id"]
        sid = client.post("/api/sessions", json={"lesson_id": lid, "class_id": cls["id"]}).json()["id"]

        view = client.get(f"/api/sessions/{sid}/play", params={"student_id": st}).json()["lesson"]["tasks"]["t_rb"]
        assert "solution" not in view and "65" not in json.dumps(view["checks"])  # the hidden variant stays secret

        post = lambda program: client.post(  # noqa: E731
            f"/api/sessions/{sid}/answer",
            json={"student_id": st, "task_id": "t_rb", "answer": {"program": program}})
        # driving a fixed distance fits only the wall the student sees
        r = post([{"op": "move", "dir": "forward", "value": 70, "unit": "cm"}]).json()
        assert r["last_points"] == 2 and r["checks"][1]["reason"] == "hidden_fail"
        r = post([
            {"op": "start", "dir": "forward"},
            {"op": "wait_until", "cond": {"op": "lt", "a": {"op": "distance"}, "b": 20}},
            {"op": "stop"},
        ]).json()
        assert r["points"] == 4 and r["attempts_left"] == 0
