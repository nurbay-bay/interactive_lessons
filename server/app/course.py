"""Course map: the corrected КТП per grade and school year, with «Отличия от КТП».

The stored data is the corrected version; a rejected deviation is undone on read
(`effective`), so the teacher can change their mind at any time."""
import copy
import tempfile
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlmodel import Session, select

from .db import get_session
from .importers.ktp_xls import import_files
from .models import CourseMap, QuarterPlan, Teacher

router = APIRouter(prefix="/api/course")
DEFAULT_YEAR = "2026-27"


def _teacher(db: Session) -> Teacher:
    t = db.exec(select(Teacher)).first()
    if not t:
        raise HTTPException(500, "no_teacher")
    return t


def save_import(db: Session, data: dict, year: str) -> list[dict]:
    teacher = _teacher(db)
    for old in db.exec(select(CourseMap).where(CourseMap.teacher_id == teacher.id, CourseMap.school_year == year)).all():
        db.delete(old)
    out = []
    for g in data["grades"]:
        devs = [d for d in data["deviations"] if d["grade"] == g["grade"]]
        cm = CourseMap(teacher_id=teacher.id, grade=g["grade"], school_year=year, data=g, deviations=devs)
        db.add(cm)
        out.append({"grade": g["grade"], "lessons": sum(len(v) for v in g["quarters"].values()), "deviations": len(devs)})
    db.commit()
    return out


@router.post("/import")
async def import_ktp(ru: UploadFile = File(...), kz: UploadFile = File(...), year: str = Form(DEFAULT_YEAR),
                     db: Session = Depends(get_session)):
    with tempfile.TemporaryDirectory() as tmp:
        paths = []
        for f, name in ((ru, "ru.xls"), (kz, "kz.xls")):
            p = Path(tmp) / name
            p.write_bytes(await f.read())
            paths.append(p)
        try:
            data = import_files(*paths)
        except Exception as e:  # noqa: BLE001 — show the teacher what went wrong with the file
            raise HTTPException(422, f"import_failed: {e}") from e
    return {"year": year, "grades": save_import(db, data, year)}


PROJECT_ROOT = Path(__file__).resolve().parents[2]


@router.post("/import-local")
def import_local(year: str = DEFAULT_YEAR, db: Session = Depends(get_session)):
    """Import КТП*.xls + КТЖ*.xls lying in the project folder (local single-teacher mode)."""
    ru, kz = next(PROJECT_ROOT.glob("КТП*.xls"), None), next(PROJECT_ROOT.glob("КТЖ*.xls"), None)
    if not ru or not kz:
        raise HTTPException(404, "ktp_files_not_found")
    return {"year": year, "files": [ru.name, kz.name], "grades": save_import(db, import_files(ru, kz), year)}


def _lesson_by_n(data: dict, n: int):
    for q in data["quarters"].values():
        for lesson in q:
            if lesson["n"] == n:
                return lesson
    return None


REVERTIBLE = ("topic.", "section.", "objective[", "objectives.code", "hours", "missing.")


def revertible(d: dict) -> bool:
    return d["kind"] != "note" and d.get("n") is not None and d["field"].startswith(REVERTIBLE) and \
        (d["field"] != "objectives.code" or "alt" in d)


def effective(cm: CourseMap) -> dict:
    """Corrected data with rejected deviations undone."""
    data = copy.deepcopy(cm.data)
    for d in cm.deviations:
        if d.get("accepted", True) or not revertible(d):
            continue
        lesson = _lesson_by_n(data, d["n"])
        if not lesson:
            continue
        f = d["field"]
        if f.startswith(("topic.", "section.")):
            key, lang = f.split(".")
            lesson[key][lang] = d["original"]
        elif f.startswith("objective["):
            code, lang = f[len("objective["):].split("].")
            for o in lesson["objectives"]:
                if o["code"] == code:
                    o["text"][lang] = d["original"]
        elif f == "objectives.code":
            lesson["objectives"] = copy.deepcopy(d["alt"])
        elif f == "hours":
            lesson["hours"] = d["original"]
        elif f.startswith("missing."):  # the teacher says this lesson is an extra one
            for q in data["quarters"].values():
                if lesson in q:
                    q.remove(lesson)
    n = 0  # keep numbering continuous after removals
    for q in sorted(data["quarters"], key=int):
        for lesson in data["quarters"][q]:
            n += 1
            lesson["n"] = n
    return data


def _get(db: Session, grade: int, year: str) -> CourseMap:
    teacher = _teacher(db)
    cm = db.exec(select(CourseMap).where(CourseMap.teacher_id == teacher.id, CourseMap.grade == grade,
                                         CourseMap.school_year == year)).first()
    if not cm:
        raise HTTPException(404, "course_map_not_found")
    return cm


@router.get("")
def overview(year: str = DEFAULT_YEAR, db: Session = Depends(get_session)):
    teacher = _teacher(db)
    rows = db.exec(select(CourseMap).where(CourseMap.teacher_id == teacher.id, CourseMap.school_year == year)
                   .order_by(CourseMap.grade)).all()
    return [{
        "grade": cm.grade,
        "quarters": {q: len(v) for q, v in cm.data["quarters"].items()},
        "deviations": len(cm.deviations),
        "decisions_open": sum(1 for d in cm.deviations if d["kind"] == "decision" and not d.get("reviewed")),
    } for cm in rows]


@router.get("/{grade}")
def grade_map(grade: int, year: str = DEFAULT_YEAR, db: Session = Depends(get_session)):
    cm = _get(db, grade, year)
    devs = [{**d, "revertible": revertible(d)} for d in cm.deviations]
    return {"grade": grade, "year": year, "data": effective(cm), "deviations": devs}


class DeviationIn(BaseModel):
    accepted: bool
    comment: str = ""


@router.post("/{grade}/deviations/{dev_id}")
def decide(grade: int, dev_id: str, body: DeviationIn, year: str = DEFAULT_YEAR, db: Session = Depends(get_session)):
    cm = _get(db, grade, year)
    devs = copy.deepcopy(cm.deviations)
    for d in devs:
        if d["id"] == dev_id:
            d["accepted"], d["reviewed"], d["comment"] = body.accepted, True, body.comment
            break
    else:
        raise HTTPException(404, "deviation_not_found")
    cm.deviations = devs  # reassign so SQLAlchemy notices the JSON change
    db.add(cm)
    db.commit()
    return {"ok": True}


# --- quarter plans ---------------------------------------------------------
# The browser validates the plan against the course map (web/src/lesson/plan.ts).


class PlanIn(BaseModel):
    quarter: int
    variant: str = "normal"
    source_md: str
    data: dict


def _plan_out(p: QuarterPlan, full: bool = True) -> dict:
    out = {"id": p.id, "quarter": p.quarter, "variant": p.variant, "approved": p.approved}
    if full:
        out.update(source_md=p.source_md, data=p.data)
    return out


@router.get("/{grade}/plans")
def list_plans(grade: int, year: str = DEFAULT_YEAR, db: Session = Depends(get_session)):
    cm = _get(db, grade, year)
    rows = db.exec(select(QuarterPlan).where(QuarterPlan.course_map_id == cm.id).order_by(QuarterPlan.quarter)).all()
    return [_plan_out(p) for p in rows]


@router.post("/{grade}/plans")
def save_plan(grade: int, body: PlanIn, year: str = DEFAULT_YEAR, db: Session = Depends(get_session)):
    cm = _get(db, grade, year)
    if body.data.get("format") != 1 or body.data.get("grade") != grade or body.data.get("quarter") != body.quarter:
        raise HTTPException(422, "bad_plan_json")
    p = QuarterPlan(course_map_id=cm.id, quarter=body.quarter, variant=body.variant, source_md=body.source_md, data=body.data)
    others = db.exec(select(QuarterPlan).where(QuarterPlan.course_map_id == cm.id, QuarterPlan.quarter == body.quarter)).all()
    p.approved = not any(o.approved for o in others)  # the first plan of a quarter becomes the active one
    db.add(p)
    db.commit()
    db.refresh(p)
    return _plan_out(p, full=False)


@router.post("/plans/{plan_id}/approve")
def approve_plan(plan_id: int, db: Session = Depends(get_session)):
    p = db.get(QuarterPlan, plan_id)
    if not p:
        raise HTTPException(404, "plan_not_found")
    for o in db.exec(select(QuarterPlan).where(QuarterPlan.course_map_id == p.course_map_id, QuarterPlan.quarter == p.quarter)).all():
        o.approved = o.id == p.id
        db.add(o)
    db.commit()
    return {"ok": True}


@router.delete("/plans/{plan_id}")
def delete_plan(plan_id: int, db: Session = Depends(get_session)):
    p = db.get(QuarterPlan, plan_id)
    if not p:
        raise HTTPException(404, "plan_not_found")
    db.delete(p)
    db.commit()
    return {"ok": True}
