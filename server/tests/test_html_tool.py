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
    "id": "t_ht", "type": "tool", "tool": "html", "level": "B", "graded": True, "check": "auto",
    "descriptor": "d_inv", "points": 4, "question": {"ru": "Стили", "kz": "Стильдер"}, "hints": [],
    "config": {"html": "<h1>Привет</h1><p>Текст</p>", "css": "", "attempts": 2},
    "checks": [
        {"type": "style", "selector": "h1", "property": "color", "value": "red", "points": 2},
        {"type": "style", "selector": "p", "property": "font-size", "value": "18px", "hidden": True, "points": 1},
        {"type": "element", "selector": "img", "attr": {"alt": ".+"}, "points": 1},
    ],
    "solution": {"html": "<h1>x</h1><p>y</p><img src='a.png' alt='a'>", "css": "h1{color:red} p{font-size:18px}"},
}


@pytest.mark.skipif(not shutil.which("node"), reason="node is required for the tool checker")
def test_html_tool_task():
    lesson = copy.deepcopy(LESSON)
    lesson["tasks"]["t_ht"] = TOOL_TASK
    lesson["stages"][0]["items"].append("t_ht")
    with TestClient(app) as client:
        lid = client.post("/api/lessons", json={"source_md": "x", "data": lesson}).json()["id"]
        cls = next(c for c in client.get("/api/classes").json() if c["name"] == "5Б")
        st = client.get(f"/api/classes/{cls['id']}/students").json()[2]["id"]
        sid = client.post("/api/sessions", json={"lesson_id": lid, "class_id": cls["id"]}).json()["id"]

        view = client.get(f"/api/sessions/{sid}/play", params={"student_id": st}).json()["lesson"]["tasks"]["t_ht"]
        assert "solution" not in view and "18px" not in json.dumps(view)  # hidden value and the reference page stay secret
        assert view["checks"][0]["value"] == "red" and view["checks"][1]["property"] == "font-size"

        post = lambda ans: client.post(  # noqa: E731
            f"/api/sessions/{sid}/answer", json={"student_id": st, "task_id": "t_ht", "answer": ans})
        r = post({"html": "<h1>Привет</h1><p>Текст</p>", "css": "h1 { color: #f00 }"}).json()
        assert r["last_points"] == 2 and r["attempts_left"] == 1
        assert r["checks"][1]["reason"] == "style_missing" and "expected" not in r["checks"][1]
        r = post({"html": "<h1>Привет</h1><p>Текст</p><img src='cat.png' alt='Кот'>", "css": "h1{color:red} p{font-size:18px}"}).json()
        assert r["points"] == 4 and r["attempts_left"] == 0
