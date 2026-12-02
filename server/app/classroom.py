"""Teacher-led lesson (M5): the teacher opens stages one by one, runs a timer, asks the class
to look at the board, picks a random student; the projector screen shows the stage and
class-wide results (no marks, no names next to results).

State lives in LessonSession.control:
  stage, stage_at  — the stage open now and when it was opened
  locked           — «look at the board»: student screens are covered
  timer            — {"ends_at": iso, "total": s} running | {"left": s, "total": s} paused | None
  pick, picked     — the last random student and who was already picked (no repeats until all were)
  show             — what the projector shows: stage | live | glossary
  run              — {"id", "at"}: a physical minute / eye or neuro gymnastics started by the teacher on every screen
Times are UTC ISO strings with «Z»; every answer carries «now» so screens can correct their clocks."""
import json
import secrets
import threading
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from .db import get_session
from .grading import MACHINE_CHECKED
from .models import Attempt, Lesson, LessonSession, SchoolClass, SessionPresence, Student
from .student_view import student_lesson

router = APIRouter(prefix="/api/sessions")
ONLINE = timedelta(seconds=60)
MODES = ("self", "teacher_led")
SHOWS = ("stage", "live", "glossary")
MAX_TIMER = 3 * 60 * 60
HEALTH = ("physminute", "eye_gym", "neuro_gym")
# self-assessment interactives: their saved value has «light» (green/yellow/red) and/or «text» (web/src/interactives)
REFLECTION = ("traffic_light", "three_two_one", "success_ladder", "finish_sentence", "emoji_scale", "success_tree", "target")
# control is one JSON value: two clicks at once (board + projector, two keys) must not overwrite each other.
# One server process (start.bat) — a lock is enough; with several processes this becomes SELECT … FOR UPDATE.
_control_lock = threading.Lock()


def reflection_of(data: dict, att: dict) -> Optional[dict]:
    """The student's self-assessment: light + text from the reflection interactives (the last one in the lesson wins)."""
    out: dict = {}
    for tid, item in data.get("interactives", {}).items():
        v = att[tid].answer.get("value") if tid in att else None
        if item.get("template") not in REFLECTION or not isinstance(v, dict):
            continue
        if v.get("light") in ("green", "yellow", "red"):
            out["light"] = v["light"]
        if isinstance(v.get("text"), str) and v["text"].strip():
            out["text"] = "; ".join(x for x in (out.get("text"), v["text"].strip()) if x)
    return out or None


def _iso(d: datetime) -> str:
    return d.isoformat(timespec="milliseconds") + "Z"


def _parse(s: str) -> datetime:
    return datetime.fromisoformat(s.rstrip("Z"))


def _get(db: Session, sid: int) -> tuple[LessonSession, Lesson]:
    s = db.get(LessonSession, sid)
    if not s:
        raise HTTPException(404, "session_not_found")
    return s, db.get(Lesson, s.lesson_id)


def control_out(s: LessonSession, data: dict) -> dict:
    c = s.control or {}
    last = max(len(data.get("stages", [])) - 1, 0)
    return {
        "mode": s.mode if s.mode in MODES else "self",
        "stage": min(max(int(c.get("stage", 0)), 0), last),
        "stage_at": c.get("stage_at") or _iso(s.started_at),
        "locked": bool(c.get("locked")),
        "timer": c.get("timer") or None,
        "pick": c.get("pick"),
        "show": c.get("show") if c.get("show") in SHOWS else "stage",
        "run": c.get("run") or None,
        "closed": s.closed,
        "now": _iso(datetime.utcnow()),
    }


@router.get("/{sid}/live")
def live(sid: int, db: Session = Depends(get_session)):
    """Polled by every student screen every few seconds: what the teacher has opened."""
    s, lesson = _get(db, sid)
    out = control_out(s, lesson.data)
    out.pop("pick")
    out.pop("show")
    return out


class ControlIn(BaseModel):
    mode: Optional[str] = None  # self | teacher_led
    stage: Optional[int] = None
    move: Optional[int] = None  # +1 / -1: next / previous stage from the current one (quick clicks add up)
    locked: Optional[bool] = None
    show: Optional[str] = None  # stage | live | glossary
    timer: Optional[str] = None  # start | pause | resume | stop | add
    seconds: Optional[int] = None  # start: duration (default: stage minutes); add: +/- seconds
    pick: Optional[bool] = None  # True: pick a random student; False: hide the pick
    run: Optional[str] = None  # id of a health interactive to start on every screen; "" = stop it


@router.post("/{sid}/control")
def control(sid: int, body: ControlIn, db: Session = Depends(get_session)):
    with _control_lock:
        return _apply_control(db, sid, body)


def _apply_control(db: Session, sid: int, body: ControlIn) -> dict:
    s, lesson = _get(db, sid)
    db.refresh(s)  # the newest control, written by a request that held the lock just before
    stages = lesson.data.get("stages", [])
    c = dict(s.control or {})
    now = datetime.utcnow()
    if body.mode is not None:
        if body.mode not in MODES:
            raise HTTPException(422, "bad_mode")
        s.mode = body.mode
    if body.move:
        body.stage = min(max(int(c.get("stage", 0)) + body.move, 0), max(len(stages) - 1, 0))
    if body.stage is not None:
        if not 0 <= body.stage < len(stages):
            raise HTTPException(422, "bad_stage")
        if body.stage != c.get("stage", 0):
            c["stage"], c["stage_at"], c["run"] = body.stage, _iso(now), None
    if body.locked is not None:
        c["locked"] = body.locked
    if body.show is not None:
        if body.show not in SHOWS:
            raise HTTPException(422, "bad_show")
        c["show"] = body.show
    if body.timer is not None:
        c["timer"] = _timer(c.get("timer"), body.timer, body.seconds, stages[min(c.get("stage", 0), len(stages) - 1)] if stages else {}, now)
    if body.run is not None:
        item = lesson.data.get("interactives", {}).get(body.run)
        if body.run and (not item or item.get("template") not in HEALTH):
            raise HTTPException(422, "bad_run")
        c["run"] = {"id": body.run, "at": _iso(now)} if body.run else None
    if body.pick is True:
        c["pick"], c["picked"] = _pick(db, s, c)
    elif body.pick is False:
        c["pick"] = None
    s.control = c  # a new dict: SQLAlchemy only notices reassignment of JSON columns
    db.add(s)
    db.commit()
    return control_out(s, lesson.data)


def _timer(t: Optional[dict], action: str, seconds: Optional[int], stage: dict, now: datetime) -> Optional[dict]:
    def left_of(x: dict) -> float:
        return max(0.0, (_parse(x["ends_at"]) - now).total_seconds()) if x.get("ends_at") else float(x.get("left", 0))

    if action == "start":
        total = int(seconds if seconds is not None else round(float(stage.get("minutes") or 5) * 60))
        if not 0 < total <= MAX_TIMER:
            raise HTTPException(422, "bad_seconds")
        return {"ends_at": _iso(now + timedelta(seconds=total)), "total": total}
    if action == "stop":
        return None
    if not t:
        return None
    if action == "pause" and t.get("ends_at"):
        return {"left": round(left_of(t), 1), "total": t["total"]}
    if action == "resume" and not t.get("ends_at"):
        return {"ends_at": _iso(now + timedelta(seconds=float(t.get("left", 0)))), "total": t["total"]}
    if action == "add":
        left = min(max(left_of(t) + int(seconds or 60), 0), MAX_TIMER)
        total = max(int(t["total"]), int(left))
        return {"ends_at": _iso(now + timedelta(seconds=left)), "total": total} if t.get("ends_at") else {"left": left, "total": total}
    if action in ("pause", "resume"):
        return t
    raise HTTPException(422, "bad_timer")


def _pick(db: Session, s: LessonSession, c: dict) -> tuple[dict, list]:
    """A random student who is here: logged in to this lesson (or anyone not absent if nobody has —
    an unplugged lesson). Nobody is picked twice until everyone was."""
    students = db.exec(select(Student).where(Student.class_id == s.class_id)).all()
    absent = set(s.absent_ids or [])
    joined = {p.student_id for p in db.exec(select(SessionPresence).where(SessionPresence.session_id == s.id)).all()}
    here = [st for st in students if st.id not in absent and st.id in joined] or [st for st in students if st.id not in absent]
    if not here:
        raise HTTPException(409, "nobody_here")
    picked = [x for x in c.get("picked", []) if any(st.id == x for st in here)]
    fresh = [st for st in here if st.id not in picked] or here
    if len(fresh) == len(here):
        picked = []
    st = secrets.choice(fresh)
    n = int((c.get("pick") or {}).get("n", 0)) + 1
    return {"id": st.id, "name": st.full_name, "n": n}, picked + [st.id]


# --- projector ---------------------------------------------------------------------------------


@router.get("/{sid}/projector")
def projector(sid: int, db: Session = Depends(get_session)):
    """Loaded once by the projector screen: the lesson as students see it (no answers)."""
    s, lesson = _get(db, sid)
    cls = db.get(SchoolClass, s.class_id)
    data = lesson.data
    return {
        "session": {"id": s.id, "class_name": f"{cls.grade}{cls.letter}", "topic": data["meta"].get("topic"),
                    "started_at": _iso(s.started_at), "duration": data["meta"].get("duration", 45)},
        "lesson": student_lesson(data, s.id),
    }


@router.get("/{sid}/projector/live")
def projector_live(sid: int, db: Session = Depends(get_session)):
    """Polled by the projector: control state + class-wide numbers. Names only for who has not logged in."""
    s, lesson = _get(db, sid)
    data = lesson.data
    students = db.exec(select(Student).where(Student.class_id == s.class_id).order_by(Student.full_name)).all()
    absent = set(s.absent_ids or [])
    present = [st for st in students if st.id not in absent]
    presence = {p.student_id: p for p in db.exec(select(SessionPresence).where(SessionPresence.session_id == sid)).all()}
    now = datetime.utcnow()
    stages = data.get("stages", [])
    on_stage = [0] * len(stages)
    for st in present:
        p = presence.get(st.id)
        if p and 0 <= p.stage < len(stages):
            on_stage[p.stage] += 1
    ids = {st.id for st in present}
    attempts = [a for a in db.exec(select(Attempt).where(Attempt.session_id == sid)).all() if a.student_id in ids]
    tasks = {}
    for tid, t in data.get("tasks", {}).items():
        mine = [a for a in attempts if a.task_id == tid]
        scored = [a for a in mine if t["type"] in MACHINE_CHECKED and a.checked_by == "auto" and a.max_points]
        tasks[tid] = {"done": len(mine), "avg_pct": round(sum(a.points / a.max_points for a in scored) / len(scored), 3) if scored else None}
    interactives = data.get("interactives", {})
    lights: dict[str, int] = {}
    values: dict[str, list] = {}
    for a in sorted(attempts, key=lambda a: json.dumps(a.answer, sort_keys=True, ensure_ascii=False)):  # order ≠ who answered
        item = interactives.get(a.task_id)
        if not item:
            continue
        v = a.answer.get("value")
        values.setdefault(a.task_id, []).append(v)
    for st in present:  # one light per student, like the board: the last reflection of the lesson
        ref = reflection_of(data, {a.task_id: a for a in attempts if a.student_id == st.id})
        if ref and ref.get("light"):
            lights[ref["light"]] = lights.get(ref["light"], 0) + 1
    return {
        "control": control_out(s, data),
        "total": len(students),
        "present": len(present),
        "joined": sum(1 for st in present if st.id in presence),
        "online": sum(1 for st in present if st.id in presence and now - presence[st.id].last_seen < ONLINE),
        "not_joined": [st.full_name for st in present if st.id not in presence],
        "on_stage": on_stage,
        "tasks": tasks,
        "lights": lights,
        "interactives": values,  # what students did in each interactive, without names
    }
