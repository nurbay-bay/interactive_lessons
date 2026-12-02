"""Gamification (M5): XP, level and badges of a student.
Everything is derived from what is stored (answers, presence, homework), so offline sync, teacher review and
re-checks can never double-award. Badges found are saved once in `Badge` (stable award date); the teacher
may add «help» badges by hand. There is no public rating: a student sees only their own progress."""
import math
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from .db import get_session
from .homework import _work, summary
from .models import Attempt, Badge, Lesson, LessonSession, SessionPresence, Student
from .sessions import compute_result

router = APIRouter(prefix="/api/students")

XP_PER_POINT = 5
XP_PER_LESSON = 10
XP_PER_HOMEWORK = 20
XP_PER_LEVEL = 50  # level n starts at 50*(n-1)^2 XP: 0, 50, 200, 450, ...

# code -> kind. Earned automatically unless listed in MANUAL.
BADGES = {
    "mastery_1": "mastery",      # a lesson done at 80% or better
    "mastery_3": "mastery",      # three such lessons
    "star": "mastery",           # points for a ★ task
    "retry_win": "persistence",  # failed, tried again and got full points
    "streak_3": "persistence",   # three lessons in a row attended
    "hw_3": "persistence",       # three homeworks done
    "peer_help": "help",         # the teacher noticed that the student helped a classmate
    "peer_help_3": "help",       # three times
}
MANUAL = {"peer_help"}


def level_of_xp(xp: int) -> dict:
    lvl = int(math.sqrt(max(xp, 0) / XP_PER_LEVEL)) + 1
    start, nxt = XP_PER_LEVEL * (lvl - 1) ** 2, XP_PER_LEVEL * lvl ** 2
    return {"level": lvl, "from": start, "to": nxt, "into": xp - start, "span": nxt - start}


def _compute(db: Session, st: Student) -> tuple[int, set[str]]:
    sessions = db.exec(select(LessonSession).where(LessonSession.class_id == st.class_id)
                       .order_by(LessonSession.started_at)).all()
    xp, earned = 0, set()
    mastered, hw_done, streak, best_streak = 0, 0, 0, 0
    for s in sessions:
        lesson = db.get(Lesson, s.lesson_id)
        if not lesson:
            continue
        data = lesson.data
        tasks = data.get("tasks", {})
        att = {a.task_id: a for a in db.exec(select(Attempt).where(Attempt.session_id == s.id, Attempt.student_id == st.id)).all()}
        was_present = db.exec(select(SessionPresence).where(SessionPresence.session_id == s.id,
                                                            SessionPresence.student_id == st.id)).first() is not None
        here = was_present and st.id not in (s.absent_ids or [])
        for tid, a in att.items():
            task = tasks.get(tid)
            if not task or a.checked_by not in ("auto", "teacher"):
                continue
            xp += int(a.points * XP_PER_POINT)
            if task.get("level") == "star" and a.points > 0:
                earned.add("star")
            if a.tries > 1 and a.max_points and a.points >= a.max_points:
                earned.add("retry_win")
        if here:
            xp += XP_PER_LESSON
            streak += 1
            best_streak = max(best_streak, streak)
            res = compute_result(data, att)
            if res["max"] and res["points"] / res["max"] >= 0.8:
                mastered += 1
        else:
            streak = 0
        if (s.homework or {}).get("given") and data.get("homework"):
            if summary(data, s, att, _work(db, s.id, st.id))["status"] in ("checked", "done"):
                xp += XP_PER_HOMEWORK
                hw_done += 1
    if mastered >= 1:
        earned.add("mastery_1")
    if mastered >= 3:
        earned.add("mastery_3")
    if best_streak >= 3:
        earned.add("streak_3")
    if hw_done >= 3:
        earned.add("hw_3")
    return xp, earned


def progress(db: Session, st: Student) -> dict:
    xp, earned = _compute(db, st)
    rows = db.exec(select(Badge).where(Badge.student_id == st.id)).all()
    have = {b.code: b for b in rows}
    helps = sum(1 for b in rows if b.code == "peer_help")
    if helps >= 3:
        earned.add("peer_help_3")
    for code in earned - set(have):
        b = Badge(student_id=st.id, kind=BADGES[code], code=code)
        db.add(b)
        have[code] = b
    if st.xp != xp:
        st.xp = xp
        db.add(st)
    db.commit()
    return {"xp": xp, **level_of_xp(xp), "helps": helps,
            "badges": [{"code": c, "kind": BADGES[c], "at": b.awarded_at.isoformat()} for c, b in have.items() if c in BADGES],
            "catalog": [{"code": c, "kind": k} for c, k in BADGES.items()]}


@router.get("/{student_id}/progress")
def get_progress(student_id: int, db: Session = Depends(get_session)):
    st = db.get(Student, student_id)
    if not st:
        raise HTTPException(404, "not_found")
    return progress(db, st)


class AwardIn(BaseModel):
    code: str = "peer_help"


@router.post("/{student_id}/badges")
def award(student_id: int, body: AwardIn, db: Session = Depends(get_session)):
    """The teacher gives a badge by hand (only «help» ones: a machine cannot see kindness)."""
    st = db.get(Student, student_id)
    if not st:
        raise HTTPException(404, "not_found")
    if body.code not in MANUAL:
        raise HTTPException(422, "badge_not_manual")
    db.add(Badge(student_id=st.id, kind=BADGES[body.code], code=body.code, awarded_at=datetime.utcnow()))
    db.commit()
    return progress(db, st)
