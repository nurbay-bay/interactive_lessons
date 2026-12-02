"""Homework (M5) and the student's to-do list («ДЗ» + «Догони урок»).

The lesson file's `homework` block says what to do: text, online tasks (auto-checked, stored as ordinary
Attempts of the lesson session), photo/file upload and a rubric for the teacher. The teacher gives it from
the lesson board (with a due date); students see it on their page, send files and get the teacher's ticks,
comment and mark back. Homework points never mix with the lesson's descriptors (grading.homework_tasks)."""
import mimetypes
import os
import re
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlmodel import Session, select

from .db import DATABASE_URL, get_session
from .grading import MACHINE_CHECKED, homework_tasks, journal_mark
from .models import Attempt, HomeworkWork, Lesson, LessonSession, SchoolClass, Student
from .sessions import _load, compute_result

router = APIRouter(prefix="/api")

MAX_FILE = 15 * 1024 * 1024
MAX_FILES = 8
# what a student may send: photos of a notebook, documents, code, projects, voice
ALLOWED = {
    "jpg", "jpeg", "png", "webp", "gif", "heic", "bmp", "pdf",
    "doc", "docx", "ppt", "pptx", "xls", "xlsx", "odt", "odp", "ods", "rtf",
    "txt", "py", "html", "htm", "css", "js", "json", "csv", "md", "sb3", "zip",
    "mp3", "m4a", "ogg", "wav", "mp4", "webm",
}
# shown in the browser; everything else downloads (an uploaded web page must not run on our site)
INLINE = {"jpg", "jpeg", "png", "webp", "gif", "bmp", "pdf", "mp3", "m4a", "ogg", "wav", "mp4", "webm"}
CATCHUP_DAYS = 30
HOMEWORK_DAYS = 60


def upload_root() -> Path:
    env = os.environ.get("BILIMALL_UPLOADS")
    if env:
        return Path(env)
    if DATABASE_URL.startswith("sqlite:///"):  # next to the database, outside OneDrive
        return Path(DATABASE_URL[len("sqlite:///"):]).parent / "uploads"
    return Path(os.environ.get("LOCALAPPDATA", Path.home())) / "BilimAll" / "uploads"


def _hw(lesson: Lesson) -> Optional[dict]:
    return lesson.data.get("homework") or None


def _work(db: Session, sid: int, student_id: int, create: bool = False) -> Optional[HomeworkWork]:
    w = db.exec(select(HomeworkWork).where(HomeworkWork.session_id == sid, HomeworkWork.student_id == student_id)).first()
    if not w and create:
        w = HomeworkWork(session_id=sid, student_id=student_id)
    return w


def _late(s: LessonSession, at: Optional[datetime]) -> bool:
    due = (s.homework or {}).get("due")
    if not due:
        return False
    try:
        return (at or datetime.utcnow()).date() > date.fromisoformat(due)
    except ValueError:
        return False


def summary(data: dict, s: LessonSession, attempts: dict[str, Attempt], w: Optional[HomeworkWork]) -> dict:
    """Points, mark and status of one student's homework.
    status: todo | started | sent (waits for the teacher) | checked | done (online tasks only, all answered)."""
    hw = data.get("homework") or {}
    tasks = data.get("tasks", {})
    ids = [t for t in hw.get("tasks") or [] if t in tasks]
    rubric = hw.get("rubric") or []
    auto_max = float(sum(tasks[t].get("points", 0) for t in ids))
    auto_pts = float(sum(attempts[t].points for t in ids if t in attempts and attempts[t].checked_by in ("auto", "teacher")))
    rubric_max = float(sum(r.get("points", 0) for r in rubric))
    checked = bool(w and w.checked)
    rubric_pts = float(w.points) if checked else 0.0
    needs_teacher = bool(hw.get("upload") or rubric or any(tasks[t]["type"] not in MACHINE_CHECKED for t in ids))
    answered = [t for t in ids if t in attempts]
    has_files = bool(w and w.files)
    if checked:
        status = "checked"
    elif w and w.submitted_at:
        status = "sent"
    elif not needs_teacher and ids and len(answered) == len(ids):
        status = "done"
    elif answered or has_files or (w and w.note):
        status = "started"
    else:
        status = "todo"
    total, max_total = auto_pts + rubric_pts, auto_max + rubric_max
    sent_at = w.submitted_at if w and w.submitted_at else None
    late = _late(s, sent_at) if sent_at else (status in ("todo", "started") and _late(s, None))
    auto_mark = journal_mark(total, max_total) if status in ("checked", "done") else None
    return {
        "status": status, "auto_points": auto_pts, "auto_max": auto_max, "rubric_points": rubric_pts, "rubric_max": rubric_max,
        "points": total, "max": max_total, "mark": w.mark if w and w.mark is not None else auto_mark,
        "manual_mark": bool(w and w.mark is not None), "late": late,
    }


def _work_out(w: Optional[HomeworkWork], sid: int) -> dict:
    if not w:
        return {"files": [], "note": "", "submitted_at": None, "checked": False, "ticks": [], "comment": "", "checked_at": None}
    return {
        "files": [{**f, "url": f"/api/sessions/{sid}/hw/files/{f['id']}"} for f in w.files or []],
        "note": w.note, "submitted_at": _iso(w.submitted_at), "checked": w.checked,
        "ticks": w.ticks or [], "comment": w.comment, "checked_at": _iso(w.checked_at),
    }


def _iso(d: Optional[datetime]) -> Optional[str]:
    return d.isoformat() + "Z" if d else None


def _attempts(db: Session, sid: int, student_id: int) -> dict[str, Attempt]:
    rows = db.exec(select(Attempt).where(Attempt.session_id == sid, Attempt.student_id == student_id)).all()
    return {a.task_id: a for a in rows}


# --- teacher: give homework -----------------------------------------------------------------

class GiveIn(BaseModel):
    give: bool = True
    due: Optional[str] = None  # YYYY-MM-DD


@router.post("/sessions/{sid}/homework")
def give(sid: int, body: GiveIn, db: Session = Depends(get_session)):
    s = db.get(LessonSession, sid)
    if not s:
        raise HTTPException(404, "session_not_found")
    if not _hw(db.get(Lesson, s.lesson_id)):
        raise HTTPException(404, "no_homework")
    if body.due:
        try:
            date.fromisoformat(body.due)
        except ValueError:
            raise HTTPException(422, "bad_date")
    if body.give:
        s.homework = {"given": (s.homework or {}).get("given") or _iso(datetime.utcnow()), "due": body.due or None}
    else:
        s.homework = {}
    db.add(s)
    db.commit()
    return s.homework


# --- student --------------------------------------------------------------------------------

@router.get("/students/{student_id}/todo")
def todo(student_id: int, db: Session = Depends(get_session)):
    """The student's page: homework of their class and lessons they missed («Догони урок»)."""
    st = db.get(Student, student_id)
    if not st:
        raise HTTPException(404, "not_found")
    now = datetime.utcnow()
    sessions = db.exec(select(LessonSession).where(LessonSession.class_id == st.class_id,
                                                   LessonSession.started_at > now - timedelta(days=HOMEWORK_DAYS))
                       .order_by(LessonSession.started_at.desc())).all()
    homework, catchup = [], []
    for s in sessions:
        lesson = db.get(Lesson, s.lesson_id)
        if not lesson:
            continue
        topic = (lesson.data.get("meta") or {}).get("topic")
        att = None
        if (s.homework or {}).get("given") and _hw(lesson):
            att = _attempts(db, s.id, student_id)
            sm = summary(lesson.data, s, att, _work(db, s.id, student_id))
            homework.append({"sid": s.id, "topic": topic, "title": _hw(lesson).get("title"), "due": s.homework.get("due"),
                             "given": s.homework.get("given"), **sm})
        if s.closed and student_id in (s.absent_ids or []) and s.started_at > now - timedelta(days=CATCHUP_DAYS):
            att = att if att is not None else _attempts(db, s.id, student_id)
            hw = homework_tasks(lesson.data)
            graded = [tid for st_ in lesson.data.get("stages", []) for tid in st_.get("items", [])
                      if tid in lesson.data.get("tasks", {}) and tid not in hw]
            done = sum(1 for t in graded if t in att)
            res = compute_result(lesson.data, att) if done else None
            catchup.append({"sid": s.id, "topic": topic, "date": s.started_at.date().isoformat(), "done": done,
                            "total": len(graded), "mark": res["mark"] if res else None})
    order = {"todo": 0, "started": 1, "sent": 2, "done": 3, "checked": 3}
    homework.sort(key=lambda x: (order[x["status"]], x["due"] or "9999"))
    return {"homework": homework, "catchup": catchup}


@router.get("/sessions/{sid}/hw")
def student_hw(sid: int, student_id: int, db: Session = Depends(get_session)):
    s, lesson, _ = _load(db, sid, student_id)
    hw = _hw(lesson)
    if not hw:
        raise HTTPException(404, "no_homework")
    w = _work(db, sid, student_id)
    return {
        "session_id": sid, "topic": lesson.data["meta"].get("topic"), "given": bool((s.homework or {}).get("given")),
        "due": (s.homework or {}).get("due"), "work": _work_out(w, sid),
        **summary(lesson.data, s, _attempts(db, sid, student_id), w),
    }


def _editable(db: Session, sid: int, student_id: int) -> tuple[LessonSession, Lesson, HomeworkWork]:
    s, lesson, _ = _load(db, sid, student_id)
    hw = _hw(lesson)
    if not hw or not hw.get("upload"):
        raise HTTPException(404, "no_upload")
    if not (s.homework or {}).get("given"):
        raise HTTPException(409, "homework_not_given")
    w = _work(db, sid, student_id, create=True)
    if w.checked:
        raise HTTPException(409, "already_checked")
    return s, lesson, w


_SAFE = re.compile(r"[^\w.\- ()]+", re.UNICODE)


@router.post("/sessions/{sid}/hw/files")
async def upload(sid: int, student_id: int, file: UploadFile = File(...), db: Session = Depends(get_session)):
    s, _, w = _editable(db, sid, student_id)
    name = _SAFE.sub("_", Path(file.filename or "file").name)[:120] or "file"
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in ALLOWED:
        raise HTTPException(422, "file_type")
    if len(w.files or []) >= MAX_FILES:
        raise HTTPException(422, "too_many_files")
    data = await file.read(MAX_FILE + 1)
    if len(data) > MAX_FILE:
        raise HTTPException(413, "file_too_big")
    if not data:
        raise HTTPException(422, "empty_file")
    fid = f"{uuid.uuid4().hex}.{ext}"
    folder = upload_root() / str(sid)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / fid).write_bytes(data)
    w.files = [*(w.files or []), {"id": fid, "name": name, "type": file.content_type or "", "size": len(data)}]
    w.submitted_at = None  # changed after sending: send again
    db.add(w)
    db.commit()
    return _work_out(w, sid)


@router.delete("/sessions/{sid}/hw/files/{fid}")
def delete_file(sid: int, fid: str, student_id: int, db: Session = Depends(get_session)):
    _, _, w = _editable(db, sid, student_id)
    if not any(f["id"] == fid for f in w.files or []):
        raise HTTPException(404, "file_not_found")
    w.files = [f for f in w.files if f["id"] != fid]
    w.submitted_at = None
    try:
        (upload_root() / str(sid) / fid).unlink()
    except OSError:
        pass
    db.add(w)
    db.commit()
    return _work_out(w, sid)


@router.get("/sessions/{sid}/hw/files/{fid}")
def get_file(sid: int, fid: str, db: Session = Depends(get_session)):
    """Ids are random: only who saw the list (the student, the teacher) knows them."""
    if not re.fullmatch(r"[0-9a-f]{32}\.[a-z0-9]{1,5}", fid):
        raise HTTPException(404, "file_not_found")
    w = next((x for x in db.exec(select(HomeworkWork).where(HomeworkWork.session_id == sid)).all()
              if any(f["id"] == fid for f in x.files or [])), None)
    path = upload_root() / str(sid) / fid
    if not w or not path.is_file():
        raise HTTPException(404, "file_not_found")
    meta = next(f for f in w.files if f["id"] == fid)
    ext = fid.rsplit(".", 1)[-1]
    kind = "inline" if ext in INLINE else "attachment"
    media = mimetypes.guess_type(fid)[0] if ext in INLINE else "application/octet-stream"
    return FileResponse(path, media_type=media or "application/octet-stream", headers={
        "Content-Disposition": f"{kind}; filename*=UTF-8''{quote(meta['name'])}",
        "X-Content-Type-Options": "nosniff",
    })


class SubmitIn(BaseModel):
    student_id: int
    note: str = ""


@router.post("/sessions/{sid}/hw/submit")
def submit(sid: int, body: SubmitIn, db: Session = Depends(get_session)):
    s, lesson, _ = _load(db, sid, body.student_id)
    hw = _hw(lesson)
    if not hw:
        raise HTTPException(404, "no_homework")
    if not (s.homework or {}).get("given"):
        raise HTTPException(409, "homework_not_given")
    w = _work(db, sid, body.student_id, create=True)
    if w.checked:
        raise HTTPException(409, "already_checked")
    w.note = body.note.strip()[:2000]
    if hw.get("upload") and not w.files and not w.note:
        raise HTTPException(422, "nothing_to_send")
    w.submitted_at = datetime.utcnow()
    db.add(w)
    db.commit()
    return student_hw(sid, body.student_id, db)


# --- teacher: check -------------------------------------------------------------------------

@router.get("/sessions/{sid}/hw/board")
def hw_board(sid: int, db: Session = Depends(get_session)):
    s = db.get(LessonSession, sid)
    if not s:
        raise HTTPException(404, "session_not_found")
    lesson, cls = db.get(Lesson, s.lesson_id), db.get(SchoolClass, s.class_id)
    hw = _hw(lesson)
    if not hw:
        raise HTTPException(404, "no_homework")
    data = lesson.data
    ids = [t for t in hw.get("tasks") or [] if t in data.get("tasks", {})]
    students = db.exec(select(Student).where(Student.class_id == s.class_id).order_by(Student.full_name)).all()
    works = {w.student_id: w for w in db.exec(select(HomeworkWork).where(HomeworkWork.session_id == sid)).all()}
    attempts: dict[int, dict[str, Attempt]] = {}
    for a in db.exec(select(Attempt).where(Attempt.session_id == sid)).all():
        attempts.setdefault(a.student_id, {})[a.task_id] = a
    rows = []
    for st in students:
        att = attempts.get(st.id, {})
        w = works.get(st.id)
        rows.append({
            "id": st.id, "name": st.full_name, "absent": st.id in (s.absent_ids or []),
            "tasks": {t: {"points": att[t].points, "max": att[t].max_points, "status": att[t].checked_by} for t in ids if t in att},
            "work": _work_out(w, sid), **summary(data, s, att, w),
        })
    return {
        "session": {"id": sid, "class_name": f"{cls.grade}{cls.letter}", "topic": data["meta"].get("topic"), "pin": s.teacher_pin,
                    "given": (s.homework or {}).get("given"), "due": (s.homework or {}).get("due")},
        "homework": {"title": hw.get("title"), "text": hw.get("text"), "upload": bool(hw.get("upload")),
                     "rubric": hw.get("rubric") or [], "journal": bool(hw.get("journal")),
                     "tasks": [{"id": t, "points": data["tasks"][t].get("points", 0), "question": data["tasks"][t].get("question")}
                               for t in ids]},
        "students": rows,
    }


class HwReviewIn(BaseModel):
    student_id: int
    ticks: list[bool] = []
    comment: str = ""
    mark: Optional[int] = None  # None: computed from the points
    pin: str
    checked: bool = True  # False: return the work to the student (they may send it again)


@router.post("/sessions/{sid}/hw/review")
def hw_review(sid: int, body: HwReviewIn, db: Session = Depends(get_session)):
    s = db.get(LessonSession, sid)
    if not s:
        raise HTTPException(404, "session_not_found")
    if not s.teacher_pin or body.pin != s.teacher_pin:
        raise HTTPException(403, "wrong_pin")
    hw = _hw(db.get(Lesson, s.lesson_id))
    if not hw:
        raise HTTPException(404, "no_homework")
    rubric = hw.get("rubric") or []
    if body.checked and len(body.ticks) != len(rubric):
        raise HTTPException(422, "ticks_length")
    if body.mark is not None and not 0 <= body.mark <= 10:
        raise HTTPException(422, "mark_range")
    w = _work(db, sid, body.student_id, create=True)
    w.comment = body.comment.strip()[:2000]
    if body.checked:
        w.ticks = list(body.ticks)
        w.points = float(sum(r.get("points", 0) for r, t in zip(rubric, body.ticks) if t))
        w.checked, w.checked_at, w.mark = True, datetime.utcnow(), body.mark
    else:  # «на доработку»
        w.checked, w.checked_at, w.submitted_at, w.mark = False, None, None, None
    db.add(w)
    db.commit()
    lesson = db.get(Lesson, s.lesson_id)
    return {"work": _work_out(w, sid), **summary(lesson.data, s, _attempts(db, sid, body.student_id), w)}
