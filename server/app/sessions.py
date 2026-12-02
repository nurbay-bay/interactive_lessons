"""Lesson sessions: a lesson run with a class. Students fetch the answer-free lesson,
submit answers, and the server scores and stores them."""
import json
import secrets
from datetime import datetime
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlmodel import Session, select

from .db import get_session
from .grading import AUTO_TYPES, MACHINE_CHECKED, descriptor_points, homework_tasks, journal_mark, level_of, task_points
from .models import Attempt, Lesson, LessonSession, SchoolClass, SessionPresence, Student
from .offline import new_secret, offline_key, student_key
from .student_view import reveal, student_lesson
from .tools import JS_TOOLS, run_js_checks, run_python_checks

MAX_TOOL_ANSWER = 300_000  # characters of JSON: a sheet or a web page, not a file upload

router = APIRouter(prefix="/api")


class SessionIn(BaseModel):
    lesson_id: int
    class_id: int


def _session_out(s: LessonSession, lesson: Lesson, cls: SchoolClass) -> dict:
    meta = lesson.data.get("meta") or {}
    return {
        "id": s.id,
        "lesson_id": lesson.id,
        "class_id": cls.id,
        "class_name": f"{cls.grade}{cls.letter}",
        "topic": meta.get("topic"),
        "started_at": s.started_at.isoformat(),
        "closed": s.closed,
    }


@router.post("/sessions")
def start_session(body: SessionIn, db: Session = Depends(get_session)):
    lesson, cls = db.get(Lesson, body.lesson_id), db.get(SchoolClass, body.class_id)
    if not lesson or not cls:
        raise HTTPException(404, "not_found")
    s = LessonSession(lesson_id=lesson.id, class_id=cls.id, teacher_pin=f"{secrets.randbelow(10000):04d}",
                      secret=new_secret())
    db.add(s)
    db.commit()
    db.refresh(s)
    return _session_out(s, lesson, cls)


@router.get("/sessions")
def list_sessions(class_id: Optional[int] = None, active: bool = True, db: Session = Depends(get_session)):
    q = select(LessonSession).order_by(LessonSession.started_at.desc())
    if class_id is not None:
        q = q.where(LessonSession.class_id == class_id)
    if active:
        q = q.where(LessonSession.closed == False)  # noqa: E712
    out = []
    for s in db.exec(q.limit(50)).all():
        out.append(_session_out(s, db.get(Lesson, s.lesson_id), db.get(SchoolClass, s.class_id)))
    return out


@router.post("/sessions/{sid}/close")
def close_session(sid: int, db: Session = Depends(get_session)):
    """End of the lesson. Students who never logged in are marked absent («н»): they get «Догони урок»
    on their page (the teacher may still take the mark back, e.g. the student worked on paper)."""
    s = db.get(LessonSession, sid)
    if not s:
        raise HTTPException(404, "session_not_found")
    joined = {p.student_id for p in db.exec(select(SessionPresence).where(SessionPresence.session_id == sid)).all()}
    worked = {a.student_id for a in db.exec(select(Attempt).where(Attempt.session_id == sid)).all()}
    students = db.exec(select(Student).where(Student.class_id == s.class_id)).all()
    newly = [st.id for st in students if st.id not in joined | worked and st.id not in (s.absent_ids or [])]
    s.absent_ids = sorted(set(s.absent_ids or []) | set(newly))
    s.closed = True
    db.add(s)
    db.commit()
    return {"ok": True, "absent_ids": s.absent_ids, "newly_absent": newly}


def is_catchup(s: LessonSession, student_id: int) -> bool:
    """«Догони урок»: the lesson is over and the student missed it — they do it alone, the «н» stays."""
    return s.closed and student_id in (s.absent_ids or [])


def _load(db: Session, sid: int, student_id: int) -> tuple[LessonSession, Lesson, Student]:
    s = db.get(LessonSession, sid)
    student = db.get(Student, student_id)
    if not s or not student:
        raise HTTPException(404, "not_found")
    if student.class_id != s.class_id:
        raise HTTPException(403, "wrong_class")
    return s, db.get(Lesson, s.lesson_id), student


def _attempts(db: Session, sid: int, student_id: int) -> dict[str, Attempt]:
    rows = db.exec(select(Attempt).where(Attempt.session_id == sid, Attempt.student_id == student_id)).all()
    return {a.task_id: a for a in rows}


def _attempt_out(a: Attempt, task: Optional[dict]) -> dict:
    out: dict[str, Any] = {
        "answer": a.answer.get("value"),
        "points": a.points,
        "max": a.max_points,
        "status": a.checked_by,
        "tries": a.tries,
    }
    if task and task["type"] in AUTO_TYPES and _final(task, a):
        out.update(reveal(task))
    if task and task["type"] == "checklist":
        out["ticks"] = (a.descriptor_scores or {}).get("ticks")
    if task and task["type"] == "tool":
        out["checks"] = (a.descriptor_scores or {}).get("checks")
        out["last_points"] = (a.descriptor_scores or {}).get("last_points")
        limit = _tool_attempts(task)
        out["attempts_left"] = None if not limit else max(0, limit - a.tries)
    return out


def _tool_attempts(task: dict) -> int:
    """Checks allowed for a tool task: config.attempts, default 3 for graded, 0 = unlimited."""
    default = 3 if task.get("graded", True) else 0
    return int((task.get("config") or {}).get("attempts", default))


def _final(task: dict, a: Attempt) -> bool:
    """Graded auto tasks are checked once; practice tasks may be retried until correct."""
    return task.get("graded", True) or a.points >= task.get("points", 0)


@router.get("/sessions/{sid}/play")
def play(sid: int, student_id: int, db: Session = Depends(get_session)):
    s, lesson, student = _load(db, sid, student_id)
    tasks = lesson.data.get("tasks", {})
    attempts = {tid: _attempt_out(a, tasks.get(tid)) for tid, a in _attempts(db, sid, student_id).items()}
    return {"session_id": s.id, "closed": s.closed, "lesson": student_lesson(lesson.data, s.id), "attempts": attempts,
            "offline_key": offline_key(lesson.data, s.id), "sign_key": student_key(session_secret(db, s), student_id),
            "student_name": student.full_name, "catchup": is_catchup(s, student_id),
            "homework": {"given": bool((s.homework or {}).get("given")), "due": (s.homework or {}).get("due")}}


def session_secret(db: Session, s: LessonSession) -> str:
    """Lessons started before M4 have no secret yet: make one once."""
    if not s.secret:
        s.secret = new_secret()
        db.add(s)
        db.commit()
        db.refresh(s)
    return s.secret


class AnswerIn(BaseModel):
    student_id: int
    task_id: str
    answer: Any


@router.post("/sessions/{sid}/answer")
def answer(sid: int, body: AnswerIn, db: Session = Depends(get_session)):
    s, lesson, _ = _load(db, sid, body.student_id)
    homework = body.task_id in homework_tasks(lesson.data)
    if homework and not (s.homework or {}).get("given"):
        raise HTTPException(409, "homework_not_given")
    if s.closed and not homework and not is_catchup(s, body.student_id):
        raise HTTPException(409, "session_closed")
    task, a = _apply_answer(db, s, lesson, body.student_id, body.task_id, body.answer)
    db.commit()
    db.refresh(a)
    return _attempt_out(a, task)


def _apply_answer(db: Session, s: LessonSession, lesson: Lesson, student_id: int, task_id: str, value: Any,
                  offline: bool = False) -> tuple[dict, Attempt]:
    """Score one answer and store it (not committed). Raises 404/409/422 like the API."""
    task = lesson.data.get("tasks", {}).get(task_id)
    if not task:
        raise HTTPException(404, "task_not_found")
    existing = _attempts(db, s.id, student_id).get(task_id)
    if existing and task["type"] in AUTO_TYPES and _final(task, existing):
        raise HTTPException(409, "already_checked")
    if existing and existing.checked_by == "teacher":  # confirmed by the teacher: frozen
        raise HTTPException(409, "already_checked")

    if task["type"] == "tool":
        limit = _tool_attempts(task)
        if existing and limit and existing.tries >= limit:
            raise HTTPException(409, "no_attempts_left")
    points, status, extra = score_answer(task, value, s.id)
    if task["type"] == "tool" and existing:
        points = max(existing.points, points)  # the best attempt counts

    a = existing or Attempt(session_id=s.id, student_id=student_id, task_id=task_id, tries=0)
    a.answer = {"value": value}
    a.points, a.max_points, a.checked_by = points, float(task.get("points", 0)), status
    if extra or offline:
        a.descriptor_scores = {**extra, **({"offline": True} if offline else {})}
    elif (a.descriptor_scores or {}).get("offline"):
        a.descriptor_scores = {k: v for k, v in a.descriptor_scores.items() if k != "offline"}
    a.tries += 1
    db.add(a)
    db.flush()
    return task, a


def score_answer(task: dict, answer: Any, session_id: int) -> tuple[float, str, dict]:
    """Points of one answer (for tools: this attempt only), status and extra data to store."""
    if task["type"] in AUTO_TYPES:
        return task_points(task, answer, session_id), "auto", {}
    if task["type"] == "tool":
        tool = task.get("tool")
        if tool == "python":
            res = run_python_checks(str(answer or ""), task.get("checks") or [])
        elif tool in JS_TOOLS:
            if not isinstance(answer, dict) or len(json.dumps(answer)) > MAX_TOOL_ANSWER:
                raise HTTPException(422, "bad_answer")
            res = run_js_checks(tool, answer, task.get("checks") or [], task.get("config") or {})
        else:
            raise HTTPException(422, "tool_not_supported_yet")
        scale = task.get("points", 0) / res["max"] if res["max"] else 0
        last = round(res["points"] * scale * 2) / 2
        return last, "auto", {"checks": res["results"], "last_points": last}
    return 0.0, "pending", {}  # teacher checks open/checklist/upload/external


class ProgressIn(BaseModel):
    student_id: int
    stage: int


@router.post("/sessions/{sid}/progress")
def progress(sid: int, body: ProgressIn, db: Session = Depends(get_session)):
    """Heartbeat from the player: current stage. Marks the student as present."""
    s, _, _ = _load(db, sid, body.student_id)
    _touch_presence(db, s, body.student_id, body.stage)
    db.commit()
    return {"ok": True}


def _presence(db: Session, s: LessonSession, student_id: int) -> SessionPresence:
    q = select(SessionPresence).where(SessionPresence.session_id == s.id, SessionPresence.student_id == student_id)
    p = db.exec(q).first()
    if not p:
        # two first heartbeats may come at once: the unique index (db.unique_presence) keeps one row,
        # the other request just reads it. (PostgreSQL later: the same on_conflict_do_nothing from its dialect.)
        db.exec(sqlite_insert(SessionPresence).values(session_id=s.id, student_id=student_id, stage=0,
                                                      last_seen=datetime.utcnow(), applied=[])
                .on_conflict_do_nothing(index_elements=["session_id", "student_id"]))
        p = db.exec(q).first()
    return p


def _touch_presence(db: Session, s: LessonSession, student_id: int, stage: int) -> None:
    p = _presence(db, s, student_id)
    p.stage, p.last_seen = stage, datetime.utcnow()
    if is_catchup(s, student_id):
        p.catchup = True
    db.add(p)
    mark_present(db, s, student_id)


def mark_present(db: Session, s: LessonSession, student_id: int) -> None:
    """Came late / did the lesson offline during it: no longer absent.
    After the lesson is closed the «н» stays: the work is «Догони урок» (the teacher may still take the «н» back)."""
    if s.closed:
        return
    if student_id in (s.absent_ids or []):
        s.absent_ids = [x for x in s.absent_ids if x != student_id]
        db.add(s)


class InteractiveIn(BaseModel):
    student_id: int
    item_id: str
    value: Any


@router.post("/sessions/{sid}/interactive")
def interactive(sid: int, body: InteractiveIn, db: Session = Depends(get_session)):
    """Reflection answers, game results etc. Never graded."""
    s, lesson, _ = _load(db, sid, body.student_id)
    _save_interactive(db, s, lesson, body.student_id, body.item_id, body.value)
    db.commit()
    return {"ok": True}


def _save_interactive(db: Session, s: LessonSession, lesson: Lesson, student_id: int, item_id: str, value: Any) -> None:
    if item_id not in lesson.data.get("interactives", {}):
        raise HTTPException(404, "interactive_not_found")
    a = _attempts(db, s.id, student_id).get(item_id) or Attempt(
        session_id=s.id, student_id=student_id, task_id=item_id, tries=0, checked_by="interactive"
    )
    a.answer = {"value": value}
    a.tries += 1
    db.add(a)


class SyncItem(BaseModel):
    kind: str = "answer"  # answer | interactive
    task_id: str
    answer: Any = None
    uid: Optional[str] = None  # set by the player: the same answer from a file / QR / sync is applied once


class SyncIn(BaseModel):
    student_id: int
    items: list[SyncItem]
    stage: Optional[int] = None


@router.post("/sessions/{sid}/sync")
def sync(sid: int, body: SyncIn, db: Session = Depends(get_session)):
    """Answers given while the student had no connection, in their original order.
    The server re-checks each one with the real lesson; its points are the ones that count.
    Accepted even if the teacher closed the lesson meanwhile (the work was done during it)."""
    s, lesson, _ = _load(db, sid, body.student_id)
    results = apply_items(db, s, lesson, body.student_id, [it.model_dump() for it in body.items])
    if body.stage is not None:
        _touch_presence(db, s, body.student_id, body.stage)
    db.commit()
    tasks = lesson.data.get("tasks", {})
    attempts = {tid: _attempt_out(a, tasks.get(tid)) for tid, a in _attempts(db, sid, body.student_id).items()}
    return {"results": results, "attempts": attempts, "closed": s.closed}


def apply_items(db: Session, s: LessonSession, lesson: Lesson, student_id: int, items: list[dict]) -> list[dict]:
    """Apply answers given offline, in order. Each one is re-checked like an online answer;
    refused ones (already checked, no attempts left, unknown task) are skipped, the rest still apply."""
    p = _presence(db, s, student_id)
    applied = list(p.applied or [])
    seen = set(applied)
    results = []
    for it in items[:500]:
        tid, uid = str(it.get("task_id")), it.get("uid")
        if uid and uid in seen:
            results.append({"task_id": tid, "ok": False, "error": "duplicate"})
            continue
        try:
            if it.get("kind") == "interactive":
                _save_interactive(db, s, lesson, student_id, tid, it.get("answer"))
            else:
                _apply_answer(db, s, lesson, student_id, tid, it.get("answer"), offline=True)
            results.append({"task_id": tid, "ok": True})
        except HTTPException as e:
            results.append({"task_id": tid, "ok": False, "error": e.detail})
        if uid:
            seen.add(uid)
            applied.append(uid)
    p.applied = applied
    db.add(p)
    return results


@router.get("/sessions/{sid}/result")
def result(sid: int, student_id: int, db: Session = Depends(get_session)):
    _, lesson, _ = _load(db, sid, student_id)
    return compute_result(lesson.data, _attempts(db, sid, student_id))


def compute_result(data: dict, attempts: dict[str, Attempt]) -> dict:
    """Per-descriptor points, level, recommendation and the journal mark for one student."""
    scores = {tid: a.points for tid, a in attempts.items() if a.checked_by in ("auto", "teacher")}
    ticks = {tid: (a.descriptor_scores or {}).get("ticks") or [] for tid, a in attempts.items()}
    earned = descriptor_points(data, scores, ticks)
    descriptors = []
    for d in data.get("descriptors", []):
        p = earned.get(d["id"], 0.0)
        lvl = level_of(p, d["points"])
        descriptors.append({
            "id": d["id"], "objective": d["objective"], "text": d["text"], "points": p, "max": d["points"],
            "level": lvl, "recommendation": d.get("recommendation") if lvl == "low" else None,
        })
    total = sum(x["points"] for x in descriptors)
    max_total = sum(x["max"] for x in descriptors)
    tasks = data.get("tasks", {})
    hw = homework_tasks(data)
    pending = [tid for tid, t in tasks.items() if t.get("graded") and t["type"] not in MACHINE_CHECKED and tid not in hw
               and (tid not in attempts or attempts[tid].checked_by != "teacher")]
    star = sum(a.points for tid, a in attempts.items() if tasks.get(tid, {}).get("level") == "star")
    return {
        "points": total, "max": max_total, "mark": journal_mark(total, max_total),
        "preliminary": bool(pending), "pending_tasks": pending, "star_points": star,
        "descriptors": descriptors,
    }


# --- teacher preview: the lesson exactly as a student sees it, nothing is stored ------------------
# The teacher's browser holds the lesson JSON (saved or just converted) and the preview answers.

PREVIEW_SID = 0


class PreviewIn(BaseModel):
    data: dict


class PreviewAnswerIn(BaseModel):
    data: dict
    task_id: str
    answer: Any
    best: float = 0  # best points of earlier attempts (tool tasks)
    tries: int = 0


class PreviewResultIn(BaseModel):
    data: dict
    attempts: dict[str, dict] = {}  # task_id -> {points, status, ticks}


def _check_lesson(data: dict) -> None:
    if data.get("format") != 1 or "meta" not in data:
        raise HTTPException(422, "bad_lesson_json")


@router.post("/preview/play")
def preview_play(body: PreviewIn):
    _check_lesson(body.data)
    return {"session_id": PREVIEW_SID, "closed": False, "lesson": student_lesson(body.data, PREVIEW_SID), "attempts": {}}


@router.post("/preview/answer")
def preview_answer(body: PreviewAnswerIn):
    _check_lesson(body.data)
    task = body.data.get("tasks", {}).get(body.task_id)
    if not task:
        raise HTTPException(404, "task_not_found")
    points, status, extra = score_answer(task, body.answer, PREVIEW_SID)
    if task["type"] == "tool":
        points = max(points, body.best)
    a = Attempt(session_id=PREVIEW_SID, student_id=0, task_id=body.task_id, answer={"value": body.answer}, points=points,
                max_points=float(task.get("points", 0)), checked_by=status, descriptor_scores=extra, tries=body.tries + 1)
    out = _attempt_out(a, task)
    if task["type"] == "tool":
        out["attempts_left"] = None  # the teacher may check as often as needed
    return out


@router.post("/preview/result")
def preview_result(body: PreviewResultIn):
    _check_lesson(body.data)
    attempts = {
        tid: Attempt(session_id=PREVIEW_SID, student_id=0, task_id=tid, points=float(x.get("points") or 0),
                     checked_by=str(x.get("status") or "auto"), descriptor_scores={"ticks": x.get("ticks")})
        for tid, x in body.attempts.items()
    }
    return compute_result(body.data, attempts)


class PreviewGameIn(BaseModel):
    data: dict
    item_id: str
    q: int
    answer: Any = None


@router.post("/preview/game")
def preview_game(body: PreviewGameIn):
    """A game in «view as student»: played alone, checked at once."""
    from .classroom import game_answer_core

    _check_lesson(body.data)
    _, reveal, frac, pts = game_answer_core(PREVIEW_SID, body.data, body.item_id, body.q, body.answer, True, None, datetime.utcnow())
    return {"frac": frac, "ok": frac >= 1, "pts": pts, **reveal}
