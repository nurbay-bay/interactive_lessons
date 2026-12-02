"""Teacher side of a running lesson: live board, absences, practice confirmation,
manual marks, lesson report (+ CSV for Excel)."""
import csv
import io
import secrets
from datetime import datetime, timedelta
from typing import Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel
from sqlmodel import Session, select

from .classroom import HEALTH, control_out, reflection_of
from .groups import teacher_view
from .games import GAMES
from .db import get_session
from .grading import AUTO_TYPES, MACHINE_CHECKED, homework_tasks
from .models import Attempt, Grade, Lesson, LessonSession, SchoolClass, SessionPresence, Student
from .sessions import compute_result

router = APIRouter(prefix="/api/sessions")
ONLINE = timedelta(seconds=60)


def _ctx(db: Session, sid: int):
    s = db.get(LessonSession, sid)
    if not s:
        raise HTTPException(404, "session_not_found")
    if not s.teacher_pin:  # sessions created before PINs existed
        s.teacher_pin = f"{secrets.randbelow(10000):04d}"
        db.add(s)
        db.commit()
    lesson = db.get(Lesson, s.lesson_id)
    cls = db.get(SchoolClass, s.class_id)
    students = db.exec(select(Student).where(Student.class_id == s.class_id).order_by(Student.full_name)).all()
    attempts: dict[int, dict[str, Attempt]] = {st.id: {} for st in students}
    for a in db.exec(select(Attempt).where(Attempt.session_id == sid)).all():
        attempts.setdefault(a.student_id, {})[a.task_id] = a
    presence = {p.student_id: p for p in db.exec(select(SessionPresence).where(SessionPresence.session_id == sid)).all()}
    overrides = {g.student_id: g for g in db.exec(select(Grade).where(Grade.session_id == sid)).all()}
    return s, lesson, cls, students, attempts, presence, overrides


def _student_rows(s, lesson, students, attempts, presence, overrides):
    data = lesson.data
    now = datetime.utcnow()
    absent = set(s.absent_ids or [])
    rows = []
    for st in students:
        att = attempts.get(st.id, {})
        res = compute_result(data, att)
        p = presence.get(st.id)
        g = overrides.get(st.id)
        reflection = reflection_of(data, att)
        lesson_tasks = set(data.get("tasks", {})) - homework_tasks(data)
        caught = st.id in absent and s.closed and any(t in lesson_tasks for t in att)
        rows.append({
            "id": st.id,
            "name": st.full_name,
            "absent": st.id in absent,
            "joined": p is not None,
            "online": bool(p and now - p.last_seen < ONLINE),
            "stage": p.stage if p else None,
            "attempts": {
                tid: {"points": a.points, "max": a.max_points, "status": a.checked_by, "answer": a.answer.get("value"),
                      "ticks": (a.descriptor_scores or {}).get("ticks"),
                      "offline": bool((a.descriptor_scores or {}).get("offline"))}
                for tid, a in att.items() if tid in data.get("tasks", {})
            },
            "result": {
                "points": res["points"], "max": res["max"], "mark": res["mark"], "preliminary": res["preliminary"],
                "descriptors": {d["id"]: d["points"] for d in res["descriptors"]},
                "levels": {d["id"]: d["level"] for d in res["descriptors"]},
            },
            "journal": g.journal_mark if g and g.manual_override else ("н" if st.id in absent else res["mark"]),
            "manual": bool(g and g.manual_override),
            "reflection": reflection,
            # absent, then did the lesson alone: the «н» stays, the teacher sees the work and may put a mark
            "catchup": {"points": res["points"], "max": res["max"], "mark": res["mark"], "preliminary": res["preliminary"]}
            if caught else None,
        })
    return rows


@router.get("/{sid}/board")
def board(sid: int, db: Session = Depends(get_session)):
    s, lesson, cls, students, attempts, presence, overrides = _ctx(db, sid)
    data = lesson.data
    tasks = []
    hw = homework_tasks(data)  # homework is checked on its own tab (homework.py)
    for tid, t in data.get("tasks", {}).items():
        if tid in hw:
            continue
        tasks.append({
            "id": tid, "type": t["type"], "level": t["level"], "graded": t.get("graded", True), "points": t.get("points", 0),
            "question": t.get("question"), "manual": t["type"] not in MACHINE_CHECKED,
            "items": t.get("checklist") or t.get("rubric") or [], "fields": t.get("fields") or [],
        })
    rows = _student_rows(s, lesson, students, attempts, presence, overrides)
    inter = data.get("interactives", {})
    return {
        "homework": {"exists": bool(data.get("homework")), **(s.homework or {})},
        "session": {"id": s.id, "lesson_id": s.lesson_id, "class_name": f"{cls.grade}{cls.letter}", "closed": s.closed, "pin": s.teacher_pin,
                    "started_at": s.started_at.isoformat(), "topic": data["meta"].get("topic")},
        "stages": [{"id": x["id"], "title": x["title"], "minutes": x.get("minutes", 0), "teacher": x.get("teacher"),
                    "offline": bool(x.get("offline")),
                    "health": [{"id": i, "title": inter[i]["title"], "template": inter[i]["template"]}
                               for i in x.get("items", []) if inter.get(i, {}).get("template") in HEALTH],
                    "games": [{"id": i, "title": inter[i]["title"], "template": inter[i]["template"]}
                              for i in x.get("items", []) if inter.get(i, {}).get("template") in GAMES]}
                   for x in data.get("stages", [])],
        "control": control_out(s, data),
        "groups": teacher_view(db, s, docs=True),
        "tasks": tasks,
        "descriptors": [{"id": d["id"], "text": d["text"], "points": d["points"], "objective": d["objective"]}
                        for d in data.get("descriptors", [])],
        "students": rows,
        "not_joined": [r["id"] for r in rows if not r["joined"] and not r["absent"]],
    }


@router.get("/{sid}/mobile")
def mobile(sid: int, pin: str, db: Session = Depends(get_session)):
    """Teacher's phone (QR on the board): who to mark and what to tick, for tasks without a machine check.
    Protected by the lesson PIN; the unplugged stages come first."""
    s, lesson, cls, students, attempts, presence, overrides = _ctx(db, sid)
    if pin != s.teacher_pin:
        raise HTTPException(403, "wrong_pin")
    data = lesson.data
    hw = homework_tasks(data)
    tasks = data.get("tasks", {})
    manual = {tid for tid, t in tasks.items() if t["type"] not in MACHINE_CHECKED and tid not in hw}
    stages = []
    for st in data.get("stages", []):
        ids = [i for i in st.get("items", []) if i in manual]
        if ids:
            stages.append({"id": st["id"], "title": st["title"], "offline": bool(st.get("offline")), "tasks": ids})
    stages.sort(key=lambda x: not x["offline"])  # stable: lesson order inside each group
    absent = set(s.absent_ids or [])
    return {
        "session": {"id": s.id, "class_name": f"{cls.grade}{cls.letter}", "topic": data["meta"].get("topic"), "closed": s.closed},
        "stages": stages,
        "tasks": {tid: {"id": tid, "question": tasks[tid].get("question"), "points": tasks[tid].get("points", 0),
                        "items": tasks[tid].get("checklist") or tasks[tid].get("rubric") or []} for tid in manual},
        "students": [{"id": st.id, "name": st.full_name, "absent": st.id in absent,
                      "ticks": {tid: attempts[st.id][tid].descriptor_scores.get("ticks") for tid in manual
                                if tid in attempts[st.id] and attempts[st.id][tid].checked_by == "teacher"}}
                     for st in students],
    }


class AbsentIn(BaseModel):
    student_ids: list[int]
    absent: bool


@router.post("/{sid}/absent")
def set_absent(sid: int, body: AbsentIn, db: Session = Depends(get_session)):
    s = db.get(LessonSession, sid)
    if not s:
        raise HTTPException(404, "session_not_found")
    current = set(s.absent_ids or [])
    current = current | set(body.student_ids) if body.absent else current - set(body.student_ids)
    s.absent_ids = sorted(current)
    db.add(s)
    db.commit()
    return {"absent_ids": s.absent_ids}


class ReviewIn(BaseModel):
    student_id: int
    task_id: str
    ticks: list[bool]
    pin: str


@router.post("/{sid}/review")
def review(sid: int, body: ReviewIn, db: Session = Depends(get_session)):
    """Teacher confirms a checklist/open task item by item (from the panel or on the student's PC with the PIN)."""
    s = db.get(LessonSession, sid)
    if not s:
        raise HTTPException(404, "session_not_found")
    if not s.teacher_pin or body.pin != s.teacher_pin:
        raise HTTPException(403, "wrong_pin")
    task = db.get(Lesson, s.lesson_id).data.get("tasks", {}).get(body.task_id)
    if not task or task["type"] in AUTO_TYPES:
        raise HTTPException(404, "task_not_reviewable")
    items = task.get("checklist") or task.get("rubric") or []
    if len(body.ticks) != len(items):
        raise HTTPException(422, "ticks_length")
    a = db.exec(select(Attempt).where(Attempt.session_id == sid, Attempt.student_id == body.student_id,
                                      Attempt.task_id == body.task_id)).first()
    if not a:  # e.g. worksheet on paper: the teacher grades without an online answer
        a = Attempt(session_id=sid, student_id=body.student_id, task_id=body.task_id, tries=0)
    a.descriptor_scores = {"ticks": body.ticks}
    a.points = float(sum(i.get("points", 0) for i, tick in zip(items, body.ticks) if tick))
    a.max_points = float(task.get("points", 0))
    a.checked_by, a.confirmed = "teacher", True
    db.add(a)
    db.commit()
    return {"points": a.points, "max": a.max_points}


class MarkIn(BaseModel):
    student_id: int
    mark: Optional[int]  # None = back to the automatic mark


@router.post("/{sid}/mark")
def set_mark(sid: int, body: MarkIn, db: Session = Depends(get_session)):
    if body.mark is not None and not 0 <= body.mark <= 10:
        raise HTTPException(422, "mark_range")
    g = db.exec(select(Grade).where(Grade.session_id == sid, Grade.student_id == body.student_id)).first()
    g = g or Grade(session_id=sid, student_id=body.student_id)
    g.journal_mark, g.manual_override = body.mark, body.mark is not None
    db.add(g)
    db.commit()
    return {"ok": True}


@router.get("/{sid}/report")
def report(sid: int, db: Session = Depends(get_session)):
    s, lesson, cls, students, attempts, presence, overrides = _ctx(db, sid)
    data = lesson.data
    rows = _student_rows(s, lesson, students, attempts, presence, overrides)
    present = [r for r in rows if not r["absent"]]
    descriptors = []
    for d in data.get("descriptors", []):
        vals = [r["result"]["descriptors"].get(d["id"], 0) for r in present]
        levels = [r["result"]["levels"].get(d["id"]) for r in present]
        descriptors.append({
            "id": d["id"], "text": d["text"], "objective": d["objective"], "max": d["points"],
            "avg": round(sum(vals) / len(vals), 2) if vals else 0,
            "high": levels.count("high"), "mid": levels.count("mid"), "low": levels.count("low"),
            "low_students": [r["name"] for r in present if r["result"]["levels"].get(d["id"]) == "low"],
        })
    task_stats = []
    for tid, t in data.get("tasks", {}).items():
        if not t.get("graded") or t["type"] not in MACHINE_CHECKED or tid in homework_tasks(data):
            continue
        done = [r["attempts"][tid] for r in present if tid in r["attempts"]]
        pct = sum(a["points"] / a["max"] for a in done if a["max"]) / len(done) if done else None
        task_stats.append({"id": tid, "question": t["question"], "done": len(done), "avg_pct": pct})
    hardest = sorted([x for x in task_stats if x["avg_pct"] is not None], key=lambda x: x["avg_pct"])[:3]
    lights: dict[str, int] = {}
    phrases = []
    for r in present:
        ref = r["reflection"] or {}
        if ref.get("light"):
            lights[ref["light"]] = lights.get(ref["light"], 0) + 1
        if ref.get("text"):
            phrases.append({"name": r["name"], "text": ref["text"]})
    marks = [r["journal"] for r in present if isinstance(r["journal"], int)]
    return {
        "session": {"class_name": f"{cls.grade}{cls.letter}", "topic": data["meta"].get("topic"),
                    "date": s.started_at.date().isoformat()},
        "present": len(present), "absent": len(rows) - len(present),
        "avg_mark": round(sum(marks) / len(marks), 1) if marks else None,
        "descriptors": descriptors, "hardest_tasks": hardest, "tasks": task_stats,
        "need_help": [{"name": r["name"], "low": [d for d, lv in r["result"]["levels"].items() if lv == "low"]}
                      for r in present if list(r["result"]["levels"].values()).count("low") >= 2],
        "reflection": {"lights": lights, "phrases": phrases},
        "journal": [{"name": r["name"], "mark": r["journal"], "points": r["result"]["points"], "max": r["result"]["max"],
                     "preliminary": r["result"]["preliminary"], "manual": r["manual"]} for r in rows],
    }


@router.get("/{sid}/report.csv")
def report_csv(sid: int, db: Session = Depends(get_session)):
    s, lesson, cls, students, attempts, presence, overrides = _ctx(db, sid)
    data = lesson.data
    rows = _student_rows(s, lesson, students, attempts, presence, overrides)
    descs = data.get("descriptors", [])
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")  # ';' — Excel with Russian locale splits columns by it
    w.writerow(["ФИО"] + [f'{d["id"]} ({d["points"]})' for d in descs] + ["Баллы", "Макс", "В журнал", "Примечание"])
    for r in rows:
        note = "отсутствовал" if r["absent"] else ("предварительно" if r["result"]["preliminary"] else "")
        if r["manual"]:
            note = (note + "; оценка изменена учителем").strip("; ")
        w.writerow([r["name"]] + [("" if r["absent"] else r["result"]["descriptors"].get(d["id"], 0)) for d in descs]
                   + ["" if r["absent"] else r["result"]["points"], r["result"]["max"], r["journal"], note])
    name = f'report_{cls.grade}{cls.letter}_{s.started_at.date().isoformat()}.csv'
    return Response(
        content="﻿" + buf.getvalue(),  # BOM so Excel opens Cyrillic correctly
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename=\"report_{s.id}.csv\"; filename*=UTF-8''{quote(name)}"},
    )
