"""Reports over a quarter: the whole class (students × lessons × ЦО) and one student.
Built from the same rows as the lesson board (board._student_rows), so marks and «н» always agree with it."""
import csv
import io
import math
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlmodel import Session, select

from .board import _ctx, _student_rows
from .db import get_session
from .grading import level_of
from .homework import _attempts, _work, summary
from .models import Lesson, LessonSession, SchoolClass, Student

router = APIRouter(prefix="/api")


def _quarter_of(lesson: Lesson, s: LessonSession) -> int:
    q = (lesson.data.get("meta") or {}).get("quarter")
    if isinstance(q, int) and 1 <= q <= 4:
        return q
    m = s.started_at.month  # school year of RK: Sep–Oct, Nov–Dec, Jan–Mar, Apr–May
    return 1 if m >= 9 and m <= 10 else 2 if m >= 11 else 3 if m <= 3 else 4


def _round_half_up(x: float) -> int:
    return int(math.floor(x + 0.5 + 1e-9))


def _collect(db: Session, class_id: int, quarter: int | None):
    cls = db.get(SchoolClass, class_id)
    if not cls:
        raise HTTPException(404, "class_not_found")
    sessions = db.exec(select(LessonSession).where(LessonSession.class_id == class_id).order_by(LessonSession.started_at)).all()
    lessons, per_student = [], {}
    for s in sessions:
        lesson = db.get(Lesson, s.lesson_id)
        if not lesson or (quarter and _quarter_of(lesson, s) != quarter):
            continue
        data = lesson.data
        _, _, _, students, attempts, presence, overrides = _ctx(db, s.id)
        rows = {r["id"]: r for r in _student_rows(s, lesson, students, attempts, presence, overrides)}
        meta = data.get("meta") or {}
        has_hw = bool((s.homework or {}).get("given") and data.get("homework"))
        lessons.append({"sid": s.id, "date": s.started_at.date().isoformat(), "topic": meta.get("topic"),
                        "number": meta.get("number"), "closed": s.closed,
                        "objectives": sorted({d["objective"] for d in data.get("descriptors", []) if d.get("objective")})})
        for st in students:
            r = rows[st.id]
            ps = per_student.setdefault(st.id, {"name": st.full_name, "marks": [], "obj": {}, "hw": []})
            ps["marks"].append({"sid": s.id, "mark": r["journal"], "absent": r["absent"], "manual": r["manual"],
                                "preliminary": r["result"]["preliminary"]})
            if not r["absent"]:
                for d in data.get("descriptors", []):
                    o = ps["obj"].setdefault(d.get("objective") or "—", [0.0, 0.0])
                    o[0] += r["result"]["descriptors"].get(d["id"], 0)
                    o[1] += d["points"]
            if has_hw:
                sm = summary(data, s, _attempts(db, s.id, st.id), _work(db, s.id, st.id))
                ps["hw"].append({"sid": s.id, "status": sm["status"], "mark": sm["mark"], "late": sm["late"]})
    return cls, lessons, per_student


def _student_summary(ps: dict) -> dict:
    nums = [m["mark"] for m in ps["marks"] if isinstance(m["mark"], int)]
    avg = sum(nums) / len(nums) if nums else None
    objectives = {o: {"points": v[0], "max": v[1], "pct": round(v[0] / v[1], 2) if v[1] else None,
                      "level": level_of(v[0], v[1]) if v[1] else None} for o, v in ps["obj"].items()}
    hw_marks = [h["mark"] for h in ps["hw"] if isinstance(h["mark"], int)]
    return {
        "name": ps["name"], "marks": ps["marks"], "absent": sum(1 for m in ps["marks"] if m["absent"]),
        "avg": round(avg, 2) if avg is not None else None,
        # forecast = rounded average of the lesson marks (СОР/СОЧ are not stored yet, see docs/backlog.md)
        "forecast": _round_half_up(avg) if avg is not None else None,
        "preliminary": any(m["preliminary"] for m in ps["marks"]),
        "objectives": objectives,
        "hw": {"given": len(ps["hw"]), "done": sum(1 for h in ps["hw"] if h["status"] in ("checked", "done", "sent")),
               "late": sum(1 for h in ps["hw"] if h["late"]),
               "avg": round(sum(hw_marks) / len(hw_marks), 1) if hw_marks else None, "items": ps["hw"]},
    }


@router.get("/classes/{class_id}/quarter-report")
def quarter_report(class_id: int, quarter: int | None = None, db: Session = Depends(get_session)):
    cls, lessons, per_student = _collect(db, class_id, quarter)
    students = db.exec(select(Student).where(Student.class_id == class_id).order_by(Student.full_name)).all()
    rows = [{"id": st.id, **_student_summary(per_student[st.id])} for st in students if st.id in per_student]
    objectives = sorted({o for r in rows for o in r["objectives"]})
    weak = {o: [r["name"] for r in rows if (r["objectives"].get(o) or {}).get("level") == "low"] for o in objectives}
    avgs = [r["avg"] for r in rows if r["avg"] is not None]
    return {
        "class": {"id": cls.id, "name": f"{cls.grade}{cls.letter}"}, "quarter": quarter, "lessons": lessons,
        "objectives": objectives, "weak": weak, "class_avg": round(sum(avgs) / len(avgs), 2) if avgs else None,
        "students": rows,
    }


@router.get("/students/{student_id}/report")
def student_report(student_id: int, quarter: int | None = None, db: Session = Depends(get_session)):
    st = db.get(Student, student_id)
    if not st:
        raise HTTPException(404, "not_found")
    cls, lessons, per_student = _collect(db, st.class_id, quarter)
    ps = per_student.get(st.id) or {"name": st.full_name, "marks": [], "obj": {}, "hw": []}
    return {"class": {"id": cls.id, "name": f"{cls.grade}{cls.letter}"}, "quarter": quarter, "lessons": lessons,
            "student": {"id": st.id, **_student_summary(ps)}}


@router.get("/classes/{class_id}/quarter-report.csv")
def quarter_csv(class_id: int, quarter: int | None = None, db: Session = Depends(get_session)):
    rep = quarter_report(class_id, quarter, db)
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")
    w.writerow(["ФИО"] + [l["date"] for l in rep["lessons"]] + ["Пропусков", "Средняя", "Прогноз четверти"] + rep["objectives"])
    for r in rep["students"]:
        w.writerow([r["name"]] + [m["mark"] for m in r["marks"]] + [r["absent"], r["avg"] if r["avg"] is not None else "",
                                                                       r["forecast"] if r["forecast"] is not None else ""]
                   + [(f'{round(r["objectives"][o]["pct"] * 100)}%' if o in r["objectives"] and r["objectives"][o]["pct"] is not None else "")
                      for o in rep["objectives"]])
    name = f'quarter_{rep["class"]["name"]}_{quarter or "all"}.csv'
    return Response(content="﻿" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f"attachment; filename=\"quarter.csv\"; filename*=UTF-8''{quote(name)}"})
