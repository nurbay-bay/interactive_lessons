"""Shared documents for a group (M5), over WebSocket.

The text itself is merged on the students' screens by Yjs (a CRDT: nobody's typing is lost, whatever the order).
The server understands none of it — it is a relay and a memory:
  * binary frame  = one Yjs update: kept in the room's list and sent to the others; a newcomer gets the whole list;
  * JSON {"type": "text", "text": ...} = the plain text as one student sees it: saved (debounced) in GroupDoc so the
    teacher can read it on the board and a restart does not lose it;
  * server → client JSON: «hello» {seed, doc} (before the updates), «ready» (all stored updates sent), «peers» {names}.
«seed»: after a restart the room is empty but the saved text exists — the first student to come gets it and puts it
into the empty document (nobody else, so it is never inserted twice).
Who may come: a member of group `gid` of the *current* split (epoch) of an open lesson. Rooms are in memory, one server
process (start.bat), like the control lock in classroom.py."""
import asyncio
import json
from dataclasses import dataclass, field
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlmodel import Session, select

from .db import engine
from .models import GroupDoc, LessonSession, Student

router = APIRouter(prefix="/api/sessions")
DOCS = ("text", "code")  # a shared text and a shared Python program of the group
MAX_TEXT = 100_000
MAX_UPDATE = 1_000_000
MAX_UPDATES = 50_000
FLUSH_AFTER = 1.5  # s: a burst of typing is written once


@dataclass
class Room:
    key: tuple  # (session id, epoch, group id, doc)
    updates: list[bytes] = field(default_factory=list)
    clients: dict = field(default_factory=dict)  # WebSocket -> student name
    text: Optional[str] = None  # the newest text sent by a student (None: nothing since the room opened)
    saved: bool = True
    seeded: bool = False
    flusher: Optional[asyncio.Task] = None


ROOMS: dict[tuple, Room] = {}


def saved_texts(db: Session, sid: int, epoch: int, doc: str = "text") -> dict[int, dict]:
    """{group id: {text, at}} of this split — for the board."""
    rows = db.exec(select(GroupDoc).where(GroupDoc.session_id == sid, GroupDoc.epoch == epoch, GroupDoc.doc == doc)).all()
    return {r.group_id: {"text": r.content, "at": r.updated_at.isoformat(timespec="seconds") + "Z"} for r in rows}


def _save(room: Room) -> None:
    if room.saved or room.text is None:
        return
    sid, epoch, gid, doc = room.key
    with Session(engine) as db:
        row = db.exec(select(GroupDoc).where(GroupDoc.session_id == sid, GroupDoc.epoch == epoch,
                                             GroupDoc.group_id == gid, GroupDoc.doc == doc)).first()
        if row is None:
            row = GroupDoc(session_id=sid, epoch=epoch, group_id=gid, doc=doc)
        row.content, row.updated_at = room.text, datetime.utcnow()
        db.add(row)
        db.commit()
    room.saved = True


async def _flush_later(room: Room) -> None:
    await asyncio.sleep(FLUSH_AFTER)
    room.flusher = None
    _save(room)


def _member(sid: int, student_id: int, gid: int) -> Optional[tuple[int, str]]:
    """(epoch, student name) if the student is in group `gid` of an open lesson; otherwise None."""
    with Session(engine) as db:
        s = db.get(LessonSession, sid)
        st = db.get(Student, student_id)
        if not s or not st or s.closed:
            return None
        groups = (s.control or {}).get("groups") or {}
        for g in groups.get("list") or []:
            if g["id"] == gid and student_id in g["members"]:
                return int((s.control or {}).get("groups_epoch", 0)), st.full_name
    return None


def _seed_text(sid: int, epoch: int, gid: int, doc: str) -> str:
    with Session(engine) as db:
        return (saved_texts(db, sid, epoch, doc).get(gid) or {}).get("text", "")


async def _peers(room: Room) -> None:
    names = sorted(set(room.clients.values()))
    for ws in list(room.clients):
        try:
            await ws.send_json({"type": "peers", "names": names})
        except Exception:  # a dead socket is removed by its own handler
            pass


@router.websocket("/{sid}/collab/{gid}")
async def collab(ws: WebSocket, sid: int, gid: int, student_id: int, doc: str = "text"):
    who = _member(sid, student_id, gid) if doc in DOCS else None
    if not who:
        await ws.close(code=4403)
        return
    epoch, name = who
    await ws.accept()
    key = (sid, epoch, gid, doc)
    room = ROOMS.setdefault(key, Room(key))
    # joined first, replayed after: an update that arrives meanwhile reaches the newcomer too (a duplicate is harmless to Yjs)
    room.clients[ws] = name
    seed = ""
    if not room.updates and not room.seeded:
        room.seeded = True
        seed = _seed_text(sid, epoch, gid, doc)
    try:
        await ws.send_json({"type": "hello", "doc": doc, "seed": seed})
        for u in list(room.updates):
            await ws.send_bytes(u)
        await ws.send_json({"type": "ready"})
        await _peers(room)
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
            if msg.get("bytes") is not None:
                data = msg["bytes"]
                if len(data) > MAX_UPDATE or len(room.updates) >= MAX_UPDATES:
                    continue
                room.updates.append(data)
                for other in list(room.clients):
                    if other is not ws:
                        try:
                            await other.send_bytes(data)
                        except Exception:
                            pass
            elif msg.get("text") is not None:
                try:
                    m = json.loads(msg["text"])
                except ValueError:
                    continue
                if isinstance(m, dict) and m.get("type") == "text" and isinstance(m.get("text"), str) and len(m["text"]) <= MAX_TEXT:
                    room.text, room.saved = m["text"], False
                    if room.flusher is None:
                        room.flusher = asyncio.create_task(_flush_later(room))
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        room.clients.pop(ws, None)
        if room.clients:
            await _peers(room)
        else:
            if room.flusher:
                room.flusher.cancel()
                room.flusher = None
            _save(room)
