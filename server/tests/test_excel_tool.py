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
    "id": "t_xl", "type": "tool", "tool": "excel", "level": "B", "graded": True, "check": "auto",
    "descriptor": "d_inv", "points": 5, "question": {"ru": "Стоимость", "kz": "Құны"}, "hints": [],
    "config": {"cells": {"A1": "Цена", "B1": "Кол-во", "A2": 100, "B2": 3, "A3": 50, "B3": 4}, "locked": ["A1:B3"], "attempts": 2},
    "checks": [
        {"type": "value", "cell": "C2:C3", "expect": [300, 200], "points": 2},
        {"type": "formula", "cell": "C4", "uses": ["СУММ"], "points": 1},
        {"type": "whatif", "set": {"A2": 7}, "expect": {"C4": 221}, "hidden": True, "points": 2},
    ],
    "solution": {"cells": {"C2": "=A2*B2", "C3": "=A3*B3", "C4": "=СУММ(C2:C3)"}, "charts": []},
}


@pytest.mark.skipif(not shutil.which("node"), reason="node is required for the tool checker")
def test_excel_tool_task():
    lesson = copy.deepcopy(LESSON)
    lesson["tasks"]["t_xl"] = TOOL_TASK
    lesson["stages"][0]["items"].append("t_xl")
    with TestClient(app) as client:
        lid = client.post("/api/lessons", json={"source_md": "x", "data": lesson}).json()["id"]
        cls = next(c for c in client.get("/api/classes").json() if c["name"] == "5Б")
        st = client.get(f"/api/classes/{cls['id']}/students").json()[2]["id"]
        sid = client.post("/api/sessions", json={"lesson_id": lid, "class_id": cls["id"]}).json()["id"]

        view = client.get(f"/api/sessions/{sid}/play", params={"student_id": st}).json()["lesson"]["tasks"]["t_xl"]
        dumped = json.dumps(view, ensure_ascii=False)
        assert "solution" not in view and "=A2*B2" not in dumped  # reference solution stays on the server
        assert "300" not in dumped and "221" not in dumped  # expected values are the answer
        assert view["checks"][1]["uses"] == ["СУММ"] and view["checks"][0]["cell"] == "C2:C3"

        post = lambda cells: client.post(  # noqa: E731
            f"/api/sessions/{sid}/answer", json={"student_id": st, "task_id": "t_xl", "answer": {"cells": cells}})
        # numbers typed by hand: values are right, but no formulas → the hidden what-if check fails
        r = post({"C2": "300", "C3": "200", "C4": "=C2+C3", "A2": "1"}).json()  # A2 is locked: ignored
        assert r["last_points"] == 2 and r["attempts_left"] == 1
        assert r["checks"][1]["reason"] == "uses" and "expected" not in r["checks"][2]
        r = post({"C2": "=A2*B2", "C3": "=A3*B3", "C4": "=SUM(C2:C3)"}).json()
        assert r["points"] == 5 and r["attempts_left"] == 0
        assert post({}).status_code == 409
        assert client.post(f"/api/sessions/{sid}/answer",
                           json={"student_id": st, "task_id": "t_xl", "answer": "text"}).status_code in (409, 422)
