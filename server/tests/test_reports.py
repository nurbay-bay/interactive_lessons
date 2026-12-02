"""M5: quarter report of a class and report of one student."""
from fastapi.testclient import TestClient

from app.grading import elem_key
from app.main import app

from .test_sessions import LESSON, _setup


def test_quarter_and_student_report():
    with TestClient(app) as client:
        sid, st, cid = _setup(client)
        client.post(f"/api/sessions/{sid}/answer", json={"student_id": st, "task_id": "t2",
                                                         "answer": [elem_key(sid, "t2", "item", i) for i in range(6)]})
        client.post(f"/api/sessions/{sid}/close")
        q = (LESSON["meta"] or {}).get("quarter")

        rep = client.get(f"/api/classes/{cid}/quarter-report", params={"quarter": q}).json()
        assert rep["class"]["name"] == "5Б" and any(l["sid"] == sid for l in rep["lessons"])
        row = next(r for r in rep["students"] if r["id"] == st)
        mark = next(m for m in row["marks"] if m["sid"] == sid)
        assert not mark["absent"] and mark["mark"] != "н"
        absent = [r for r in rep["students"] if r["id"] != st and any(m["sid"] == sid and m["absent"] for m in r["marks"])]
        assert absent and all(a["absent"] >= 1 and a["marks"][-1]["mark"] == "н" for a in absent)  # not joined → «н»
        assert row["objectives"] and rep["objectives"]

        one = client.get(f"/api/students/{st}/report", params={"quarter": q}).json()
        assert one["student"]["id"] == st and one["student"]["marks"] == row["marks"]
        assert client.get(f"/api/students/999999/report").status_code == 404

        # another quarter has no lessons of this one
        other = 1 if q != 1 else 2
        assert not client.get(f"/api/classes/{cid}/quarter-report", params={"quarter": other}).json()["lessons"]
        csv = client.get(f"/api/classes/{cid}/quarter-report.csv", params={"quarter": q})
        assert csv.status_code == 200 and "Прогноз" in csv.text
