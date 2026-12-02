"""Groups and roles (M5): the teacher splits the class into groups (random / balanced by level / by hand);
every group member has a role that rotates. Teamwork tools (shared editors, peer review) build on this.

«groups_epoch» (next to it) grows with every new split: shared documents belong to (epoch, group id), so a new split starts
clean documents and the old texts stay in the database.
State lives in LessonSession.control["groups"]:
  {"round": n, "roles": [{"ru","kz"}, ...], "list": [{"id": 1, "members": [student ids]}, ...]}
The role of the member at position i of a group in round r is roles[(i + r) % max(len(members), len(roles))]
(no role when that index is past the list); «rotate» only adds 1 to the round.
A student sees only their own group (/live → «group»); the teacher and the projector see all groups and no results."""
import math
import secrets
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from .classroom import _control_lock, _get
from .db import get_session
from .models import LessonSession, SessionPresence, Student

router = APIRouter(prefix="/api/sessions")
ACTIONS = ("random", "balanced", "manual", "move", "rotate", "clear")
MIN_SIZE, MAX_SIZE = 2, 8
ROLES = [
    {"ru": "Капитан", "kz": "Капитан"},
    {"ru": "Писарь", "kz": "Хатшы"},
    {"ru": "Проверяющий", "kz": "Тексеруші"},
    {"ru": "Спикер", "kz": "Спикер"},
]


def role_of(roles: list, size: int, index: int, rnd: int) -> Optional[dict]:
    if not roles:
        return None
    k = (index + rnd) % max(size, len(roles))
    return roles[k] if k < len(roles) else None


def deal(ids: list[int], size: int) -> list[list[int]]:
    """Cards dealt into ceil(n/size) groups, so sizes differ by at most one (no lonely student)."""
    if not ids:
        return []
    n = max(1, math.ceil(len(ids) / size))
    groups: list[list[int]] = [[] for _ in range(n)]
    for i, sid in enumerate(ids):
        groups[i % n].append(sid)
    return groups


def snake_deal(ids: list[int], size: int) -> list[list[int]]:
    """ids sorted from strongest to weakest, dealt back and forth: every group gets strong and weak ones."""
    if not ids:
        return []
    n = max(1, math.ceil(len(ids) / size))
    groups: list[list[int]] = [[] for _ in range(n)]
    for i, sid in enumerate(ids):
        r, k = divmod(i, n)
        groups[k if r % 2 == 0 else n - 1 - k].append(sid)
    return groups


def _state(c: dict) -> dict:
    g = c.get("groups") or {}
    return {"round": int(g.get("round", 0)), "roles": g.get("roles") or ROLES, "list": g.get("list") or [],
            "epoch": int(c.get("groups_epoch", 0))}


def _who_is_here(db: Session, s: LessonSession) -> list[Student]:
    """Not absent; if somebody has logged in — only those who have (like the random pick)."""
    students = db.exec(select(Student).where(Student.class_id == s.class_id)).all()
    absent = set(s.absent_ids or [])
    joined = {p.student_id for p in db.exec(select(SessionPresence).where(SessionPresence.session_id == s.id)).all()}
    return [st for st in students if st.id not in absent and st.id in joined] or [st for st in students if st.id not in absent]


def teacher_view(db: Session, s: LessonSession, docs: bool = False) -> Optional[dict]:
    """All groups with names and roles; `loose` = students of the class who are in no group.
    docs=True (the board, not the projector): every group's shared text as it was last saved."""
    st = _state(s.control or {})
    if not st["list"]:
        return None
    names = {x.id: x.full_name for x in db.exec(select(Student).where(Student.class_id == s.class_id)).all()}
    absent = set(s.absent_ids or [])
    placed = {m for g in st["list"] for m in g["members"]}
    texts: dict = {}
    codes: dict = {}
    if docs:
        from .collab import saved_texts

        texts = saved_texts(db, s.id, st["epoch"])
        codes = saved_texts(db, s.id, st["epoch"], "code")
    return {
        "round": st["round"],
        "epoch": st["epoch"],
        "roles": st["roles"],
        "list": [{"id": g["id"], "doc": texts.get(g["id"]), "code": codes.get(g["id"]), "members": [
            {"id": m, "name": names.get(m, "?"), "role": role_of(st["roles"], len(g["members"]), i, st["round"])}
            for i, m in enumerate(g["members"])]} for g in st["list"]],
        "loose": [{"id": i, "name": n} for i, n in sorted(names.items(), key=lambda x: x[1]) if i not in placed and i not in absent],
    }


def student_view(s: LessonSession, student_id: int, db: Session) -> Optional[dict]:
    """Only the student's own group: number, mates, own role."""
    st = _state(s.control or {})
    for g in st["list"]:
        if student_id in g["members"]:
            names = {x.id: x.full_name for x in db.exec(select(Student).where(Student.id.in_(g["members"]))).all()}
            size = len(g["members"])
            members = [{"id": m, "name": names.get(m, "?"), "role": role_of(st["roles"], size, i, st["round"])}
                       for i, m in enumerate(g["members"])]
            return {"id": g["id"], "epoch": st["epoch"], "members": members, "me": next(m for m in members if m["id"] == student_id)}
    return None


class GroupsIn(BaseModel):
    action: str
    size: int = 3
    groups: Optional[list[list[int]]] = None  # manual: the whole split
    student_id: Optional[int] = None  # move: this student …
    to: Optional[int] = None  # … to this group id (0 = a new group, None = out of groups)


@router.post("/{sid}/groups")
def set_groups(sid: int, body: GroupsIn, db: Session = Depends(get_session)):
    if body.action not in ACTIONS:
        raise HTTPException(422, "bad_action")
    if not MIN_SIZE <= body.size <= MAX_SIZE:
        raise HTTPException(422, "bad_size")
    with _control_lock:
        s, _ = _get(db, sid)
        db.refresh(s)
        c = dict(s.control or {})
        st = _state(c)
        everyone = {x.id for x in db.exec(select(Student).where(Student.class_id == s.class_id)).all()}
        if body.action == "clear":
            c.pop("groups", None)
        elif body.action == "rotate":
            if not st["list"]:
                raise HTTPException(409, "no_groups")
            c["groups"] = {**st, "round": st["round"] + 1}
        elif body.action in ("random", "balanced"):
            here = _who_is_here(db, s)
            if not here:
                raise HTTPException(409, "nobody_here")
            if body.action == "random":
                ids = [x.id for x in here]
                secrets.SystemRandom().shuffle(ids)
                parts = deal(ids, body.size)
            else:  # strongest first; the same XP is shuffled so the split is not always the same
                order = sorted(here, key=lambda x: (-x.xp, secrets.randbelow(1 << 30)))
                parts = snake_deal([x.id for x in order], body.size)
            c["groups"] = {"round": 0, "roles": st["roles"], "list": [{"id": i + 1, "members": p} for i, p in enumerate(parts)]}
            c["groups_epoch"] = st["epoch"] + 1
        elif body.action == "manual":
            parts = [p for p in (body.groups or []) if p]
            flat = [m for p in parts for m in p]
            if not parts or len(set(flat)) != len(flat) or not set(flat) <= everyone:
                raise HTTPException(422, "bad_groups")
            c["groups"] = {"round": st["round"], "roles": st["roles"], "list": [{"id": i + 1, "members": p} for i, p in enumerate(parts)]}
            c["groups_epoch"] = st["epoch"] + 1
        else:  # move one student between groups (empty groups disappear; ids stay for the others)
            if body.student_id not in everyone:
                raise HTTPException(422, "bad_student")
            lst = [{"id": g["id"], "members": [m for m in g["members"] if m != body.student_id]} for g in st["list"]]
            if body.to is not None:
                if body.to == 0:
                    lst.append({"id": max([g["id"] for g in lst], default=0) + 1, "members": [body.student_id]})
                else:
                    target = next((g for g in lst if g["id"] == body.to), None)
                    if not target:
                        raise HTTPException(422, "bad_group")
                    target["members"].append(body.student_id)
            lst = [g for g in lst if g["members"]]
            if lst:
                c["groups"] = {**st, "list": lst}
            else:
                c.pop("groups", None)
        s.control = c
        db.add(s)
        db.commit()
        return teacher_view(db, s)
