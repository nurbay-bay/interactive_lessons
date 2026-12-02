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


def get_session():
    with Session(engine) as session:
        yield session
