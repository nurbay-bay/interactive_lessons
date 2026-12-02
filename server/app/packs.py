"""Offline transfer (stage M4): the lesson as a ZIP for PCs without network / homework,
and results coming back as a signed file or a QR code.

ZIP = the built site (web/dist, Python only if the lesson needs it) + lesson-pack.json + a tiny
PowerShell web server (pack/serve.ps1) started by open-lesson.bat: the lesson opens at
http://localhost on any Windows PC, no install, no internet.
"""
import base64
import hmac
import io
import json
import os
import shutil
import socket
import subprocess
import threading
import zipfile
import zlib
from datetime import datetime
from pathlib import Path
from typing import Optional
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel
from sqlmodel import Session, select

from .db import get_session
from .models import Lesson, LessonSession, SchoolClass, SessionPresence, Student
from .offline import obfuscate, offline_key, sign, student_key
from .sessions import _attempts, _presence, apply_items, compute_result, is_catchup, mark_present, session_secret
from .student_view import student_lesson

router = APIRouter(prefix="/api")

ROOT = Path(__file__).resolve().parents[2]
PACK_FILES = Path(__file__).parent / "pack"
MAX_RESULT_BYTES = 2_000_000
_build_lock = threading.Lock()


def _dist() -> Path:
    return Path(os.environ.get("BILIMALL_DIST") or ROOT / "web" / "dist")


def ensure_dist() -> Path:
    """The ZIP carries the built site. Rebuild it when the sources are newer (a few seconds)."""
    dist = _dist()
    if os.environ.get("BILIMALL_DIST"):  # prebuilt (tests)
        return dist
    src = ROOT / "web" / "src"
    with _build_lock:
        index = dist / "index.html"
        newest = max((p.stat().st_mtime for p in src.rglob("*") if p.is_file()), default=0)
        if index.exists() and index.stat().st_mtime >= newest:
            return dist
        npm = shutil.which("npm")
        if not npm:
            raise HTTPException(503, "npm_missing")
        proc = subprocess.run([npm, "run", "build"], cwd=str(ROOT / "web"), capture_output=True, timeout=600)
        if proc.returncode != 0 or not index.exists():
            raise HTTPException(500, "build_failed")
    return dist


def _lan_ip() -> str:
    """This PC's address on the school network (no packet is sent)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def teacher_url(site: Optional[str], request: Request) -> str:
    """Where a phone on the school Wi-Fi reaches this site (QR codes point here).
    `site` = the teacher's browser origin (the Vite proxy rewrites the Host header to the API port)."""
    u = urlsplit(site or "")
    if u.scheme not in ("http", "https") or not u.hostname:
        u = urlsplit(f"http://{request.headers.get('host') or 'localhost:5173'}")
    name = u.hostname
    if name in ("localhost", "127.0.0.1", "::1", "testserver"):
        name = _lan_ip()
    return f"{u.scheme}://{name}{':' + str(u.port) if u.port else ''}"


def _needs_python(lesson: dict) -> bool:
    return any(t.get("type") == "tool" and t.get("tool") == "python" for t in (lesson.get("tasks") or {}).values())


def build_pack(db: Session, s: LessonSession, request: Request, site: Optional[str] = None) -> dict:
    lesson, cls = db.get(Lesson, s.lesson_id), db.get(SchoolClass, s.class_id)
    students = db.exec(select(Student).where(Student.class_id == cls.id).order_by(Student.full_name)).all()
    secret = session_secret(db, s)
    return {
        "bilimall": "pack",
        "v": 1,
        "session_id": s.id,
        "class_name": f"{cls.grade}{cls.letter}",
        "grade": cls.grade,
        "topic": (lesson.data.get("meta") or {}).get("topic"),
        "lesson": student_lesson(lesson.data, s.id),
        "offline_key": offline_key(lesson.data, s.id),
        "roster": [{"id": st.id, "name": st.full_name} for st in students],
        "keys": obfuscate({str(st.id): student_key(secret, st.id) for st in students}),
        "teacher_url": teacher_url(site, request),
        "created_at": datetime.now().isoformat(timespec="minutes"),
    }


README = """BilimAll — урок без интернета / Интернетсіз сабақ

1. Распакуйте архив: правой кнопкой → «Извлечь всё».
2. Откройте распакованную папку и запустите open-lesson.bat.
   Если Windows предупреждает — «Подробнее» → «Выполнить в любом случае».
3. Откроется браузер: выберите своё имя и выполняйте урок.
   Чёрное окно не закрывайте, пока не сохраните результат.
4. В конце, на этапе «Итоги»: «Сохранить файл» (отдайте файл учителю: флешка, мессенджер)
   или «Показать QR» (учитель сканирует камерой телефона).

1. Архивті ашыңыз: тінтуірдің оң жақ батырмасы → «Барлығын шығарып алу».
2. Ашылған қалтадағы open-lesson.bat файлын іске қосыңыз.
3. Браузерде атыңызды таңдап, сабақты орындаңыз. Нәтижені сақтағанша қара терезені жаппаңыз.
4. Соңында «Қорытынды» кезеңінде: «Файлды сақтау» немесе «QR көрсету».
"""

BAT = "@echo off\r\nrem BilimAll offline lesson. Keep this file ASCII-only.\r\ncd /d \"%~dp0\"\r\n" \
      "powershell -NoProfile -ExecutionPolicy Bypass -File \"%~dp0serve.ps1\"\r\n"


@router.get("/site-url")
def site_url(request: Request, site: Optional[str] = None):
    """This site's address on the school network (printed QR codes point here)."""
    return {"url": teacher_url(site, request)}


@router.get("/sessions/{sid}/pack.zip")
def pack_zip(sid: int, request: Request, site: Optional[str] = None, db: Session = Depends(get_session)):
    s = db.get(LessonSession, sid)
    if not s:
        raise HTTPException(404, "session_not_found")
    pack = build_pack(db, s, request, site)
    dist = ensure_dist()
    python = _needs_python(pack["lesson"])
    top = f"BilimAll-lesson-{sid}"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for f in sorted(dist.rglob("*")):
            rel = f.relative_to(dist).as_posix()
            if f.is_dir() or (rel.startswith("pyodide/") and not python):
                continue
            z.write(f, f"{top}/app/{rel}")
        z.writestr(f"{top}/app/lesson-pack.json", json.dumps(pack, ensure_ascii=False))
        z.write(PACK_FILES / "serve.ps1", f"{top}/serve.ps1")
        z.writestr(f"{top}/open-lesson.bat", BAT)
        z.writestr(f"{top}/README.txt", "﻿" + README.replace("\n", "\r\n"))
    return Response(buf.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="{top}.zip"'})


class ImportIn(BaseModel):
    file: Optional[dict] = None  # the saved .json result file
    qr: Optional[str] = None  # base64url(deflate-raw(file JSON)) from the QR link


def _from_qr(payload: str) -> dict:
    try:
        raw = base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))
        d = zlib.decompressobj(-15)
        text = d.decompress(raw, MAX_RESULT_BYTES)
        if d.unconsumed_tail:
            raise ValueError("too big")
        return json.loads(text.decode("utf-8"))
    except (ValueError, zlib.error, UnicodeDecodeError):
        raise HTTPException(422, "bad_file")


@router.post("/results/import")
def import_results(body: ImportIn, db: Session = Depends(get_session)):
    """A result file or QR from a student who worked without a connection."""
    f = body.file if body.file is not None else _from_qr(body.qr or "")
    if not isinstance(f, dict) or f.get("bilimall") != "results" or not isinstance(f.get("data"), str):
        raise HTTPException(422, "bad_file")
    if len(f["data"]) > MAX_RESULT_BYTES:
        raise HTTPException(422, "bad_file")
    try:
        data = json.loads(f["data"])
        sid, student_id, items = int(data["sid"]), int(data["student"]), list(data["items"])
    except (ValueError, KeyError, TypeError):
        raise HTTPException(422, "bad_file")
    s, student = db.get(LessonSession, sid), db.get(Student, student_id)
    if not s or not student or student.class_id != s.class_id:
        raise HTTPException(404, "session_not_found")
    if not hmac.compare_digest(sign(student_key(session_secret(db, s), student_id), f["data"]), str(f.get("sig", ""))):
        raise HTTPException(403, "bad_signature")
    lesson, cls = db.get(Lesson, s.lesson_id), db.get(SchoolClass, s.class_id)
    was_online = db.exec(select(SessionPresence).where(SessionPresence.session_id == sid,
                                                       SessionPresence.student_id == student_id)).first() is not None
    results = apply_items(db, s, lesson, student_id, [x for x in items if isinstance(x, dict)])
    mark_present(db, s, student_id)
    # the board shows where the student got to, but not "online": they worked elsewhere
    p = _presence(db, s, student_id)
    if isinstance(data.get("stage"), int):
        p.stage = max(p.stage, min(data["stage"], len(lesson.data.get("stages", [])) - 1))
    if not was_online:
        p.last_seen = datetime(2000, 1, 1)
    if is_catchup(s, student_id):
        p.catchup = True
    db.add(p)
    db.commit()
    res = compute_result(lesson.data, _attempts(db, sid, student_id))
    return {
        "session_id": sid,
        "student": student.full_name,
        "class_name": f"{cls.grade}{cls.letter}",
        "topic": (lesson.data.get("meta") or {}).get("topic"),
        "accepted": sum(1 for r in results if r["ok"]),
        "duplicates": sum(1 for r in results if r.get("error") == "duplicate"),
        "skipped": sum(1 for r in results if not r["ok"] and r.get("error") != "duplicate"),
        "points": res["points"], "max": res["max"], "mark": res["mark"], "preliminary": res["preliminary"],
    }
