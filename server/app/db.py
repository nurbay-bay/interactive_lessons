"""Database setup. The SQLite file lives outside OneDrive (%LOCALAPPDATA%/BilimAll)
so that sync never touches a database that is being written."""
import os
from pathlib import Path

from sqlmodel import Session, SQLModel, create_engine


def _default_db_url() -> str:
    base = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "BilimAll"
    base.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{(base / 'bilimall.db').as_posix()}"


DATABASE_URL = os.environ.get("BILIMALL_DB", _default_db_url())
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})


def init_db() -> None:
    from . import models  # noqa: F401  (register tables)

    SQLModel.metadata.create_all(engine)
    _add_missing_columns()
    unique_presence()


def _add_missing_columns() -> None:
    """Tiny dev migration: add columns that appeared in models after the DB was created.
    New model fields must have a default. Replace with Alembic before real deployment."""
    from sqlalchemy import inspect, text

    insp = inspect(engine)
    with engine.begin() as conn:
        for table in SQLModel.metadata.sorted_tables:
            existing = {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name in existing:
                    continue
                default = col.default.arg if col.default is not None and not callable(col.default.arg) else None
                ddl = f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {col.type.compile(engine.dialect)}'
                if default is not None:
                    value = int(default) if isinstance(default, bool) else default
                    ddl += f" DEFAULT {value!r}" if not isinstance(value, str) else f" DEFAULT '{value}'"
                conn.execute(text(ddl))


def unique_presence() -> None:
    """One SessionPresence row per student and lesson. Two first heartbeats at the same moment used to
    create two rows (the board then showed a stale stage): merge old duplicates — newest stage, all ids of
    applied offline answers — then let the database forbid new ones (see sessions._presence)."""
    import json

    from sqlalchemy import text

    with engine.begin() as conn:
        rows = conn.execute(text("SELECT id, session_id, student_id, stage, last_seen, applied FROM sessionpresence ORDER BY id")).all()
        groups: dict[tuple, list] = {}
        for r in rows:
            groups.setdefault((r.session_id, r.student_id), []).append(r)
        for dup in (g for g in groups.values() if len(g) > 1):
            newest = max(dup, key=lambda r: str(r.last_seen))
            applied: list = []
            for r in dup:
                for uid in json.loads(r.applied or "[]"):
                    if uid not in applied:
                        applied.append(uid)
            conn.execute(text("UPDATE sessionpresence SET stage = :st, last_seen = :ls, applied = :ap WHERE id = :id"),
                         {"st": newest.stage, "ls": newest.last_seen, "ap": json.dumps(applied), "id": dup[0].id})
            for r in dup[1:]:
                conn.execute(text("DELETE FROM sessionpresence WHERE id = :id"), {"id": r.id})
        conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ux_presence_student ON sessionpresence (session_id, student_id)"))


def get_session():
    with Session(engine) as session:
        yield session
