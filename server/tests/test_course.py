import os
import tempfile
from pathlib import Path

import pytest

os.environ.setdefault("BILIMALL_DB", f"sqlite:///{tempfile.mkdtemp()}/test.db".replace("\\", "/"))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RU = next(ROOT.glob("КТП*.xls"), None)
KZ = next(ROOT.glob("КТЖ*.xls"), None)


@pytest.mark.skipif(not (RU and KZ), reason="official КТП files are not in the project folder")
def test_import_and_decisions():
    with TestClient(app) as client:
        r = client.post("/api/course/import", files={"ru": RU.open("rb"), "kz": KZ.open("rb")}, data={"year": "test"})
        assert r.status_code == 200, r.text
        grades = {g["grade"]: g for g in r.json()["grades"]}
        assert grades[10]["lessons"] == 68 and grades[1]["lessons"] == 17
        # grade 5: RU file has one extra «for» lesson (35 rows, 34 hours) -> teacher removes it
        assert grades[5]["lessons"] == 35
        g5 = client.get("/api/course/5", params={"year": "test"}).json()
        extra = next(d for d in g5["deviations"] if d["field"] == "missing.kz")
        client.post(f"/api/course/5/deviations/{extra['id']}", params={"year": "test"}, json={"accepted": False})
        g5 = client.get("/api/course/5", params={"year": "test"}).json()["data"]
        ns = [x["n"] for q in sorted(g5["quarters"], key=int) for x in g5["quarters"][q]]
        assert ns == list(range(1, 35))

        g10 = client.get("/api/course/10", params={"year": "test"}).json()
        q2 = g10["data"]["quarters"]["2"]
        sort = next(x for x in q2 if x["n"] == 25)
        assert [o["code"] for o in sort["objectives"]] == ["10.2.2.1", "10.2.2.2"]  # fake 10.5.1.4 removed
        assert "применяя их для" in sort["objectives"][1]["text"]["ru"]
        soch = next(x for x in q2 if x["assessment"] and x["assessment"]["kind"] == "soch")
        assert soch["topic"]["kz"] == "2-тоқсан бойынша ТЖБ"

        # reject a text fix -> original text comes back
        dev = next(d for d in g10["deviations"] if d["field"] == "objective[10.2.2.2].ru" and d["n"] == 25)
        client.post(f"/api/course/10/deviations/{dev['id']}", params={"year": "test"}, json={"accepted": False})
        sort2 = next(x for x in client.get("/api/course/10", params={"year": "test"}).json()["data"]["quarters"]["2"] if x["n"] == 25)
        assert "применяя их вки" in sort2["objectives"][1]["text"]["ru"]

        # choose KZ codes in a code mismatch (grade 9, quarter 1)
        g9 = client.get("/api/course/9", params={"year": "test"}).json()
        dec = next(d for d in g9["deviations"] if d["field"] == "objectives.code" and d["n"] == 6)
        client.post(f"/api/course/9/deviations/{dec['id']}", params={"year": "test"}, json={"accepted": False})
        l6 = next(x for x in client.get("/api/course/9", params={"year": "test"}).json()["data"]["quarters"]["1"] if x["n"] == 6)
        assert [o["code"] for o in l6["objectives"]] == [o["code"] for o in dec["alt"]]

        overview = client.get("/api/course", params={"year": "test"}).json()
        assert len(overview) == 11


@pytest.mark.skipif(not (RU and KZ), reason="official КТП files are not in the project folder")
def test_plans_and_lesson_link():
    with TestClient(app) as client:
        client.post("/api/course/import", files={"ru": RU.open("rb"), "kz": KZ.open("rb")}, data={"year": "plans"})
        body = {"quarter": 2, "variant": "light", "source_md": "# quarter_plan", "data": {"format": 1, "grade": 10, "quarter": 2}}
        a = client.post("/api/course/10/plans", params={"year": "plans"}, json=body).json()
        b = client.post("/api/course/10/plans", params={"year": "plans"}, json={**body, "variant": "normal"}).json()
        assert a["approved"] and not b["approved"]
        client.post(f"/api/course/plans/{b['id']}/approve")
        plans = {p["id"]: p for p in client.get("/api/course/10/plans", params={"year": "plans"}).json()}
        assert plans[b["id"]]["approved"] and not plans[a["id"]]["approved"]
        lesson = {"format": 1, "meta": {"grade": 10, "quarter": 2, "number": 5, "topic": {"ru": "x", "kz": "x"}}}
        r = client.post("/api/lessons", json={"source_md": "x", "data": lesson, "quarter_plan_id": b["id"], "plan_row": 21}).json()
        assert r["quarter_plan_id"] == b["id"] and r["plan_row"] == 21
