"""КСП export profiles. The Word file itself is built in the browser
(web/src/ksp/), the server only keeps the per-school profiles.

Stored in School.ksp_profile as {"profiles": [<profile>, ...]}; the profile
shape is owned by the web client (web/src/ksp/profile.ts), the server only
checks the envelope."""
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from .db import get_session
from .models import School, Teacher

router = APIRouter(prefix="/api/ksp")


def _school_and_teacher(session: Session) -> tuple[School, Teacher]:
    # single-teacher mode for now (see main._current_teacher)
    teacher = session.exec(select(Teacher)).first()
    if not teacher:
        raise HTTPException(500, "no_teacher")
    return session.get(School, teacher.school_id), teacher


@router.get("/profiles")
def get_profiles(session: Session = Depends(get_session)):
    school, teacher = _school_and_teacher(session)
    return {
        "profiles": (school.ksp_profile or {}).get("profiles", []),
        "school_name": school.name,
        "teacher_name": teacher.full_name,
    }


class ProfilesIn(BaseModel):
    profiles: list[dict[str, Any]]


@router.put("/profiles")
def put_profiles(body: ProfilesIn, session: Session = Depends(get_session)):
    ids = [p.get("id") for p in body.profiles]
    if any(not isinstance(i, str) or not i for i in ids) or len(set(ids)) != len(ids):
        raise HTTPException(422, "bad_profile_ids")
    if any(not isinstance(p.get("header"), list) or not isinstance(p.get("body"), list) for p in body.profiles):
        raise HTTPException(422, "bad_profile_sections")
    school, _ = _school_and_teacher(session)
    school.ksp_profile = {"profiles": body.profiles}  # reassign: JSON column change tracking
    session.add(school)
    session.commit()
    return {"ok": True, "count": len(body.profiles)}
