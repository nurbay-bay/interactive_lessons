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
  game             — {"id", "q", "phase": question|reveal|end, "at", "board"}: a warm-up game the whole class plays
                     together (games.py); «board» = the teacher allowed the top-5 with names on the projector
Times are UTC ISO strings with «Z»; every answer carries «now» so screens can correct their clocks."""
import json
import secrets
import threading
from datetime import datetime, timedelta
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from .db import get_session
from .games import GAMES, check, points, questions, solution
from .grading import MACHINE_CHECKED
from .models import Attempt, Lesson, LessonSession, SchoolClass, SessionPresence, Student
from .student_view import student_lesson

router = APIRouter(prefix="/api/sessions")
ONLINE = timedelta(seconds=60)
MODES = ("self", "teacher_led")
SHOWS = ("stage", "live", "glossary", "groups")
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
        "game": game_out(c, data),
        "closed": s.closed,
        "now": _iso(datetime.utcnow()),
    }


def game_out(c: dict, data: dict) -> Optional[dict]:
    g = c.get("game")
    item = data.get("interactives", {}).get((g or {}).get("id", ""))
    if not g or not item:
        return None
    qs = questions(item)
    q = min(int(g.get("q", 0)), max(len(qs) - 1, 0))
    return {"id": g["id"], "q": q, "count": len(qs), "phase": g.get("phase", "question"), "at": g.get("at"),
            "seconds": qs[q]["seconds"] if qs else 0, "board": bool(g.get("board"))}


@router.get("/{sid}/live")
def live(sid: int, student_id: Optional[int] = None, db: Session = Depends(get_session)):
    """Polled by every student screen every few seconds: what the teacher has opened.
    With student_id during a game: the student's own score and, once the answer is shown, their result."""
    s, lesson = _get(db, sid)
    out = control_out(s, lesson.data)
    out.pop("pick")
    out.pop("show")
    g = out["game"]
    if student_id is not None:
        from .groups import student_view  # groups imports this module

        out["group"] = student_view(s, student_id, db)
    if g and student_id is not None:
        a = _game_attempt(db, sid, student_id, g["id"])
        v = (a.answer.get("value") if a else None) or {}
        mine = (v.get("live") or {}).get(str(g["q"]))
        me: dict = {"score": int(v.get("score", 0)), "answered": mine is not None}
        if mine is not None and g["phase"] != "question":
            q = questions(lesson.data["interactives"][g["id"]])[g["q"]]
            me["last"] = {"ok": mine["frac"] >= 1, "frac": mine["frac"], "pts": mine["pts"], **solution(q)}
        out["me"] = me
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
    game: Optional[str] = None  # id of a warm-up game to play with the whole class; "" = stop it
    game_step: Optional[str] = None  # reveal | next | end
    q: Optional[int] = None  # game_step for this question only (two screens may send the same step)
    leaderboard: Optional[bool] = None  # top-5 with names on the projector (off by default: no public rating)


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
            c["stage"], c["stage_at"], c["run"], c["game"] = body.stage, _iso(now), None, None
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
    if body.game is not None:
        item = lesson.data.get("interactives", {}).get(body.game)
        if body.game and (not item or item.get("template") not in GAMES or not questions(item)):
            raise HTTPException(422, "bad_game")
        c["game"] = {"id": body.game, "q": 0, "phase": "question", "at": _iso(now), "board": False} if body.game else None
        if body.game:
            _reset_live(db, sid, body.game)
    g = c.get("game")
    if body.game_step and g and (body.q is None or body.q == g.get("q")):
        count = len(questions(lesson.data["interactives"][g["id"]]))
        g = dict(g)
        if body.game_step == "reveal" and g["phase"] == "question":
            g["phase"] = "reveal"
        elif body.game_step == "next" and g["phase"] != "end":
            if g["q"] + 1 < count:
                g.update(q=g["q"] + 1, phase="question", at=_iso(now))
            else:
                g["phase"] = "end"
        elif body.game_step == "end":
            g["phase"] = "end"
        c["game"] = g
    if body.leaderboard is not None and c.get("game"):
        c["game"] = {**c["game"], "board": body.leaderboard}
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
        if item.get("template") not in GAMES:  # games have their own numbers (game_stats)
            values.setdefault(a.task_id, []).append(v)
    for st in present:  # one light per student, like the board: the last reflection of the lesson
        ref = reflection_of(data, {a.task_id: a for a in attempts if a.student_id == st.id})
        if ref and ref.get("light"):
            lights[ref["light"]] = lights.get(ref["light"], 0) + 1
    from .groups import teacher_view

    return {
        "control": control_out(s, data),
        "groups": teacher_view(db, s),
        "total": len(students),
        "present": len(present),
        "joined": sum(1 for st in present if st.id in presence),
        "online": sum(1 for st in present if st.id in presence and now - presence[st.id].last_seen < ONLINE),
        "not_joined": [st.full_name for st in present if st.id not in presence],
        "on_stage": on_stage,
        "tasks": tasks,
        "lights": lights,
        "interactives": values,  # what students did in each interactive, without names
        "game": game_stats(db, s, data, present),
    }


# --- warm-up games ------------------------------------------------------------------------------------


def _game_attempt(db: Session, sid: int, student_id: int, item_id: str) -> Optional[Attempt]:
    return db.exec(select(Attempt).where(Attempt.session_id == sid, Attempt.student_id == student_id,
                                        Attempt.task_id == item_id)).first()


def _reset_live(db: Session, sid: int, item_id: str) -> None:
    """A game started again: the class plays a new round (solo best scores stay)."""
    for a in db.exec(select(Attempt).where(Attempt.session_id == sid, Attempt.task_id == item_id)).all():
        v = dict(a.answer.get("value") or {})
        v.pop("live", None)
        v["score"] = 0
        a.answer = {"value": v}
        db.add(a)


class GameIn(BaseModel):
    student_id: int
    item_id: str
    q: int
    answer: Any = None
    solo: bool = False  # playing alone (at home / self-paced): checked and shown at once, nothing per question is kept


def game_answer_core(s_id: int, data: dict, item_id: str, q: int, answer: Any, solo: bool, game: Optional[dict],
                     now: datetime) -> tuple[dict, dict, float, int]:
    """Checks one answer; returns (question, reveal, fraction, points). Raises like the API."""
    item = data.get("interactives", {}).get(item_id)
    if not item or item.get("template") not in GAMES:
        raise HTTPException(404, "game_not_found")
    qs = questions(item)
    if not 0 <= q < len(qs):
        raise HTTPException(422, "bad_question")
    elapsed = None
    if not solo:
        if not game or game.get("id") != item_id or game.get("q") != q or game.get("phase") != "question":
            raise HTTPException(409, "not_now")
        elapsed = (now - _parse(game["at"])).total_seconds()
        if elapsed > qs[q]["seconds"] + 3:  # a few seconds for the network
            raise HTTPException(409, "time_is_up")
    frac, reveal = check(qs[q], answer, s_id)
    return qs[q], reveal, frac, points(qs[q], frac, elapsed)


@router.post("/{sid}/game")
def game_answer(sid: int, body: GameIn, db: Session = Depends(get_session)):
    """One answer in a game. Live: once per question (a crossword may be re-checked), the result comes with
    «show the answer». Solo: the result and the solution at once; q = -1 saves the final score {score}."""
    from .sessions import _load  # sessions imports nothing from here at module level

    s, lesson, _ = _load(db, sid, body.student_id)
    a = _game_attempt(db, sid, body.student_id, body.item_id)
    v = dict((a.answer.get("value") if a else None) or {})
    if body.solo and body.q == -1:
        if body.item_id not in lesson.data.get("interactives", {}):
            raise HTTPException(404, "game_not_found")
        score = int((body.answer or {}).get("score", 0)) if isinstance(body.answer, dict) else 0
        v["solo_best"] = max(int(v.get("solo_best", 0)), max(0, min(score, 100_000)))
    else:
        game = (s.control or {}).get("game")
        live_now = game and game.get("id") == body.item_id and game.get("phase") != "end"
        if body.solo and live_now:
            raise HTTPException(409, "play_with_class")
        q, reveal, frac, pts = game_answer_core(sid, lesson.data, body.item_id, body.q, body.answer, body.solo, game,
                                                datetime.utcnow())
        if body.solo:
            return {"frac": frac, "ok": frac >= 1, "pts": pts, **reveal}
        lv = dict(v.get("live") or {})
        if str(body.q) in lv and q["type"] != "crossword":
            raise HTTPException(409, "already_answered")
        lv[str(body.q)] = {"frac": frac, "pts": pts, "a": body.answer}
        v["live"], v["score"] = lv, sum(int(x["pts"]) for x in lv.values())
    a = a or Attempt(session_id=sid, student_id=body.student_id, task_id=body.item_id, tries=0, checked_by="interactive")
    a.answer = {"value": v}
    a.tries += 1
    db.add(a)
    db.commit()
    if body.solo:
        return {"ok": True, "solo_best": v["solo_best"]}
    out: dict = {"accepted": True, "score": v["score"]}
    if q["type"] == "crossword":  # a crossword says at once which words are right (letters are not shown)
        out["words_ok"] = reveal["words_ok"]
    return out


def game_stats(db: Session, s: LessonSession, data: dict, present: list) -> Optional[dict]:
    """For the projector: how many answered; after «show the answer» — the split of answers and the solution;
    the class result; the top-5 with names only if the teacher switched it on."""
    g = game_out(s.control or {}, data)
    if not g:
        return None
    qs = questions(data["interactives"][g["id"]])
    q = qs[g["q"]]
    ids = {st.id: st for st in present}
    rows = [(a, (a.answer.get("value") or {})) for a in db.exec(select(Attempt).where(
        Attempt.session_id == s.id, Attempt.task_id == g["id"])).all() if a.student_id in ids]
    cur = [v["live"][str(g["q"])] for _, v in rows if str(g["q"]) in (v.get("live") or {})]
    out: dict = {"answered": len(cur), "players": sum(1 for _, v in rows if v.get("live"))}
    if g["phase"] != "question":
        out["solution"] = solution(q)
        out["right"] = sum(1 for x in cur if x["frac"] >= 1)
        if q["type"] in ("single", "multi"):
            dist = [0] * len(q["options"])
            for x in cur:
                for i in (x["a"] if isinstance(x["a"], list) else [x["a"]]):
                    if isinstance(i, int) and 0 <= i < len(dist):
                        dist[i] += 1
            out["dist"] = dist
    if g["phase"] == "end":
        per_q = []
        for k in range(len(qs)):
            got = [v["live"][str(k)] for _, v in rows if str(k) in (v.get("live") or {})]
            per_q.append(round(sum(x["frac"] for x in got) / len(got), 3) if got else None)
        out["per_question"] = per_q
        scores = sorted(((int(v.get("score", 0)), ids[a.student_id].full_name) for a, v in rows if v.get("live")), reverse=True)
        out["avg_score"] = round(sum(x for x, _ in scores) / len(scores)) if scores else 0
        if g["board"]:
            out["top"] = [{"name": n, "score": sc} for sc, n in scores[:5]]
    return out
