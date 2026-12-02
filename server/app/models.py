"""Core data model. Every record hangs off a school/teacher from day one so the
platform can later serve many teachers without a rewrite."""
from datetime import datetime
from typing import Optional

from sqlmodel import JSON, Column, Field, SQLModel


def _now() -> datetime:
    return datetime.utcnow()


class School(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    ksp_profile: dict = Field(default_factory=dict, sa_column=Column(JSON))


class Teacher(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    school_id: int = Field(foreign_key="school.id", index=True)
    full_name: str
    password_hash: str = ""


class SchoolClass(SQLModel, table=True):
    """A class group such as «5Б». Grade 1–11 decides the age UI mode."""
    id: Optional[int] = Field(default=None, primary_key=True)
    teacher_id: int = Field(foreign_key="teacher.id", index=True)
    grade: int = Field(ge=1, le=11)
    letter: str
    language: str = "ru"  # default content language: ru | kz


class Student(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    class_id: int = Field(foreign_key="schoolclass.id", index=True)
    full_name: str
    pin: Optional[str] = None  # optional 4-digit PIN
    xp: int = 0
    cosmetics: dict = Field(default_factory=dict, sa_column=Column(JSON))


class CourseMap(SQLModel, table=True):
    """Corrected КТП for one grade and school year, with a list of deviations."""
    id: Optional[int] = Field(default=None, primary_key=True)
    teacher_id: int = Field(foreign_key="teacher.id", index=True)
    grade: int
    school_year: str
    data: dict = Field(default_factory=dict, sa_column=Column(JSON))
    deviations: list = Field(default_factory=list, sa_column=Column(JSON))


class QuarterPlan(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    course_map_id: int = Field(foreign_key="coursemap.id", index=True)
    quarter: int = Field(ge=1, le=4)
    variant: str = "normal"  # normal | light
    source_md: str = ""
    data: dict = Field(default_factory=dict, sa_column=Column(JSON))
    approved: bool = False


class Lesson(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    teacher_id: int = Field(foreign_key="teacher.id", index=True)
    quarter_plan_id: Optional[int] = Field(default=None, foreign_key="quarterplan.id")
    plan_row: Optional[int] = None
    title: str
    source_md: str = ""
    data: dict = Field(default_factory=dict, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=_now)


class LessonSession(SQLModel, table=True):
    """One run of a lesson with a class on a date (absences live here)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    lesson_id: int = Field(foreign_key="lesson.id", index=True)
    class_id: int = Field(foreign_key="schoolclass.id", index=True)
    started_at: datetime = Field(default_factory=_now)
    mode: str = "self"  # self | teacher_led
    absent_ids: list = Field(default_factory=list, sa_column=Column(JSON))
    closed: bool = False
    teacher_pin: str = ""  # 4 digits: fallback confirmation typed on a student's PC
    secret: str = ""  # signs offline result files (per-student keys are derived from it), see offline.py
    # teacher-led lesson (M5, classroom.py): open stage, timer, «look at the board», random student, projector view
    control: dict = Field(default_factory=dict, sa_column=Column(JSON))
    # homework given for this lesson (homework.py): {"given": iso time, "due": "YYYY-MM-DD" or None}
    homework: dict = Field(default_factory=dict, sa_column=Column(JSON))


class SessionPresence(SQLModel, table=True):
    """Where each student is in the lesson; also tells who logged in (for absences)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="lessonsession.id", index=True)
    student_id: int = Field(foreign_key="student.id", index=True)
    stage: int = 0
    last_seen: datetime = Field(default_factory=_now)
    # ids of answers already taken from offline sync / result files / QR: the same answer is never applied twice
    applied: list = Field(default_factory=list, sa_column=Column(JSON))
    # the student was absent and did the lesson on their own after it was closed («Догони урок»)
    catchup: bool = Field(default=False, sa_column_kwargs={"server_default": "0"})


class GroupDoc(SQLModel, table=True):
    """The last saved text of a group's shared document (collab.py). One row per lesson, split (epoch) and group."""
    id: Optional[int] = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="lessonsession.id", index=True)
    epoch: int = 0
    group_id: int = 0
    doc: str = "text"
    content: str = ""
    updated_at: datetime = Field(default_factory=_now)


class Attempt(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="lessonsession.id", index=True)
    student_id: int = Field(foreign_key="student.id", index=True)
    task_id: str  # task id, or interactive id for reflections/games
    answer: dict = Field(default_factory=dict, sa_column=Column(JSON))  # {"value": <student answer>}
    descriptor_scores: dict = Field(default_factory=dict, sa_column=Column(JSON))  # checklist: {"ticks": [...]}
    checked_by: str = "auto"  # auto | teacher | interactive | pending
    confirmed: bool = False
    points: float = 0
    max_points: float = 0
    tries: int = 1
    created_at: datetime = Field(default_factory=_now)


class Grade(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="lessonsession.id", index=True)
    student_id: int = Field(foreign_key="student.id", index=True)
    kind: str = "fo"  # fo | sor | soch | hw
    points: float = 0
    max_points: float = 0
    journal_mark: Optional[int] = None  # 10-point mark; None + absent => «н»
    manual_override: bool = False


class Badge(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    student_id: int = Field(foreign_key="student.id", index=True)
    kind: str  # mastery | persistence | help
    code: str
    awarded_at: datetime = Field(default_factory=_now)


class HomeworkWork(SQLModel, table=True):
    """A student's homework for one lesson: photos/files, a note, then the teacher's rubric ticks and comment.
    Online homework tasks are ordinary Attempts of the same session (see homework.py)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="lessonsession.id", index=True)
    student_id: int = Field(foreign_key="student.id", index=True)
    files: list = Field(default_factory=list, sa_column=Column(JSON))  # [{id, name, type, size}]
    note: str = ""
    submitted_at: Optional[datetime] = None
    ticks: list = Field(default_factory=list, sa_column=Column(JSON))
    points: float = 0
    checked: bool = False
    comment: str = ""  # teacher -> student
    mark: Optional[int] = None  # 10-point mark set by the teacher (None: the computed one)
    checked_at: Optional[datetime] = None
