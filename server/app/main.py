from contextlib import asynccontextmanager
from typing import Optional

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlmodel import Session, select

from .db import get_session, init_db
from .models import Lesson, SchoolClass, Student, Teacher
from .seed import seed_demo
from .board import router as board_router
from .classroom import router as classroom_router
from .collab import router as collab_router
from .groups import router as groups_router
from .course import router as course_router
from .ksp import router as ksp_router
from .sessions import router as sessions_router
from .packs import router as packs_router
from .homework import router as homework_router
from .reports import router as reports_router
from .gamify import router as gamify_router


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    seed_demo()
    yield


app = FastAPI(title="BilimAll", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(sessions_router)
app.include_router(board_router)
app.include_router(classroom_router)
app.include_router(groups_router)
app.include_router(collab_router)
app.include_router(course_router)
app.include_router(ksp_router)
app.include_router(packs_router)
app.include_router(homework_router)
app.include_router(reports_router)
app.include_router(gamify_router)


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/classes")
def list_classes(session: Session = Depends(get_session)):
    classes = session.exec(select(SchoolClass).order_by(SchoolClass.grade, SchoolClass.letter)).all()
    return [{"id": c.id, "name": f"{c.grade}{c.letter}", "grade": c.grade} for c in classes]


@app.get("/api/classes/{class_id}/students")
def list_students(class_id: int, session: Session = Depends(get_session)):
    students = session.exec(
        select(Student).where(Student.class_id == class_id).order_by(Student.full_name)
    ).all()
    return [{"id": s.id, "full_name": s.full_name, "has_pin": bool(s.pin)} for s in students]


class LoginIn(BaseModel):
    student_id: int
    pin: Optional[str] = None


@app.post("/api/student/login")
def student_login(body: LoginIn, session: Session = Depends(get_session)):
    student = session.get(Student, body.student_id)
    if not student:
        raise HTTPException(404, "student_not_found")
    if student.pin and student.pin != (body.pin or ""):
        raise HTTPException(401, "wrong_pin")
    cls = session.get(SchoolClass, student.class_id)
    return {
        "id": student.id,
        "full_name": student.full_name,
        "class_id": cls.id,
        "class_name": f"{cls.grade}{cls.letter}",
        "grade": cls.grade,
        "xp": student.xp,
    }


# --- lessons -------------------------------------------------------------
# The browser converts and validates the lesson text (web/src/lesson/convert.ts);
# the server stores both the source and the resulting JSON.


def _current_teacher(session: Session) -> Teacher:
    # single-teacher mode for now; auth comes with multi-teacher support
    teacher = session.exec(select(Teacher)).first()
    if not teacher:
        raise HTTPException(500, "no_teacher")
    return teacher


class LessonIn(BaseModel):
    source_md: str
    data: dict
    quarter_plan_id: Optional[int] = None
    plan_row: Optional[int] = None  # ktp_n of the plan lesson


def _lesson_title(data: dict) -> str:
    meta = data.get("meta") or {}
    topic = (meta.get("topic") or {}).get("ru") or "Без названия"
    return f"{meta.get('grade', '?')} кл. · {topic}"


def _lesson_out(lesson: Lesson, full: bool = False) -> dict:
    meta = lesson.data.get("meta") or {}
    out = {
        "id": lesson.id,
        "title": lesson.title,
        "grade": meta.get("grade"),
        "quarter": meta.get("quarter"),
        "number": meta.get("number"),
        "topic": meta.get("topic"),
        "created_at": lesson.created_at.isoformat(),
        "quarter_plan_id": lesson.quarter_plan_id,
        "plan_row": lesson.plan_row,
    }
    if full:
        out.update(source_md=lesson.source_md, data=lesson.data)
    return out


@app.get("/api/lessons")
def list_lessons(session: Session = Depends(get_session)):
    teacher = _current_teacher(session)
    rows = session.exec(
        select(Lesson).where(Lesson.teacher_id == teacher.id).order_by(Lesson.created_at.desc())
    ).all()
    return [_lesson_out(x) for x in rows]


@app.post("/api/lessons")
def create_lesson(body: LessonIn, session: Session = Depends(get_session)):
    if body.data.get("format") != 1 or "meta" not in body.data:
        raise HTTPException(422, "bad_lesson_json")
    teacher = _current_teacher(session)
    lesson = Lesson(teacher_id=teacher.id, title=_lesson_title(body.data), source_md=body.source_md, data=body.data,
                    quarter_plan_id=body.quarter_plan_id, plan_row=body.plan_row)
    session.add(lesson)
    session.commit()
    session.refresh(lesson)
    return _lesson_out(lesson)


@app.put("/api/lessons/{lesson_id}")
def update_lesson(lesson_id: int, body: LessonIn, session: Session = Depends(get_session)):
    lesson = session.get(Lesson, lesson_id)
    if not lesson:
        raise HTTPException(404, "lesson_not_found")
    lesson.source_md, lesson.data, lesson.title = body.source_md, body.data, _lesson_title(body.data)
    if body.quarter_plan_id is not None:
        lesson.quarter_plan_id, lesson.plan_row = body.quarter_plan_id, body.plan_row
    session.add(lesson)
    session.commit()
    return _lesson_out(lesson)


@app.get("/api/lessons/{lesson_id}")
def get_lesson(lesson_id: int, session: Session = Depends(get_session)):
    lesson = session.get(Lesson, lesson_id)
    if not lesson:
        raise HTTPException(404, "lesson_not_found")
    return _lesson_out(lesson, full=True)
