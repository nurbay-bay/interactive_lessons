"""M4: lesson ZIP for PCs without network, signed result files and QR import."""
import base64
import io
import json
import zipfile
import zlib

from fastapi.testclient import TestClient

from app.main import app
from app.offline import deobfuscate, sign

from .test_sessions import LESSON, _setup


def test_sign_vector_shared_with_js():
    # the same vector is checked in web/src/lesson/sign.test.ts
    assert sign("k3y", '{"a":"привет"}') == "b61d30c177d54797bbcc318cdf54c1ef024eb5f915028106d757b247cd204c45"


def _fake_dist(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "pyodide").mkdir()
    (tmp_path / "index.html").write_text("<html></html>")
    (tmp_path / "assets" / "index.js").write_text("//")
    (tmp_path / "pyodide" / "pyodide.mjs").write_text("//")
    return tmp_path


def test_pack_zip(tmp_path, monkeypatch):
    monkeypatch.setenv("BILIMALL_DIST", str(_fake_dist(tmp_path)))
    with TestClient(app) as client:
        sid, st, _ = _setup(client)
        r = client.get(f"/api/sessions/{sid}/pack.zip", params={"site": "http://localhost:5173"})
        assert r.status_code == 200
        z = zipfile.ZipFile(io.BytesIO(r.content))
        names = z.namelist()
        top = f"BilimAll-lesson-{sid}"
        assert {f"{top}/open-lesson.bat", f"{top}/serve.ps1", f"{top}/README.txt", f"{top}/app/index.html"} <= set(names)
        assert not any("/pyodide/" in n for n in names)  # the lesson has no Python: no 10 MB of Python
        z.read(f"{top}/open-lesson.bat").decode("ascii")  # cmd.exe needs ASCII
        pack = json.loads(z.read(f"{top}/app/lesson-pack.json"))
        text = json.dumps(pack["lesson"], ensure_ascii=False)
        assert "Киев" not in text and '"correct"' not in text
        assert any(x["id"] == st for x in pack["roster"])
        assert str(st) in deobfuscate(pack["keys"])
        assert pack["teacher_url"].startswith("http://") and pack["teacher_url"].endswith(":5173")
        assert "localhost" not in pack["teacher_url"]  # a phone needs the PC's school-network address


def _result_file(client, sid, st, items):
    key = client.get(f"/api/sessions/{sid}/play", params={"student_id": st}).json()["sign_key"]
    data = json.dumps({"sid": sid, "student": st, "items": items, "stage": 99}, ensure_ascii=False)
    return {"bilimall": "results", "v": 1, "data": data, "sig": sign(key, data)}


def test_import_file_qr_duplicates_and_signature():
    with TestClient(app) as client:
        sid, st, _ = _setup(client)
        client.post(f"/api/sessions/{sid}/absent", json={"student_ids": [st], "absent": True})
        f = _result_file(client, sid, st, [
            {"uid": "a1", "task_id": "t1a", "answer": 1},
            {"uid": "a2", "task_id": "t_star1", "answer": 304},
        ])
        r = client.post("/api/results/import", json={"file": f}).json()
        assert (r["accepted"], r["duplicates"], r["points"]) == (2, 0, 1)
        board = client.get(f"/api/sessions/{sid}/board").json()
        row = next(x for x in board["students"] if x["id"] == st)
        assert not row["absent"] and row["attempts"]["t1a"]["offline"]
        assert not row["online"] and row["stage"] == len(LESSON["stages"]) - 1

        # the same answers again by QR (cumulative: one new answer): old ones are not applied twice
        f2 = _result_file(client, sid, st, [
            {"uid": "a1", "task_id": "t1a", "answer": 1},
            {"uid": "a2", "task_id": "t_star1", "answer": 304},
            {"uid": "a3", "task_id": "t1b", "answer": 0},
        ])
        z = zlib.compressobj(9, zlib.DEFLATED, -15)
        qr = base64.urlsafe_b64encode(z.compress(json.dumps(f2).encode()) + z.flush()).decode().rstrip("=")
        r = client.post("/api/results/import", json={"qr": qr}).json()
        assert (r["accepted"], r["duplicates"]) == (1, 2)

        # online sync of an already imported answer is a duplicate too
        r = client.post(f"/api/sessions/{sid}/sync", json={"student_id": st, "items": [
            {"uid": "a3", "task_id": "t1b", "answer": 0}]}).json()
        assert r["results"][0]["error"] == "duplicate"

        tampered = dict(f, data=f["data"].replace('"answer": 1', '"answer": 2'))
        assert client.post("/api/results/import", json={"file": tampered}).status_code == 403
        assert client.post("/api/results/import", json={"file": {"x": 1}}).status_code == 422
        assert client.post("/api/results/import", json={"qr": "!!!"}).status_code == 422


def test_site_url_for_printed_qr():
    with TestClient(app) as client:
        url = client.get("/api/site-url", params={"site": "http://localhost:5173"}).json()["url"]
        assert url.startswith("http://") and url.endswith(":5173") and "localhost" not in url
        assert client.get("/api/site-url", params={"site": "http://192.168.1.5:5173"}).json()["url"] == "http://192.168.1.5:5173"
