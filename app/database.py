"""SQLite access. One small file, WAL mode, timestamps stored in UTC."""

import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

DB_PATH = Path(os.environ.get("DB_PATH", "data/commutes.db"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS commute_profiles (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
    home TEXT,
    work TEXT,
    to_work_distance_miles REAL,
    to_work_target_minutes INTEGER,
    to_home_distance_miles REAL,
    to_home_target_minutes INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_profile ON commute_profiles (active) WHERE active = 1;

CREATE TABLE IF NOT EXISTS commutes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    direction  TEXT NOT NULL CHECK (direction IN ('to_work', 'to_home')),
    started_at TEXT NOT NULL,   -- ISO 8601, UTC
    ended_at   TEXT,            -- NULL while the commute is in progress
    rating     INTEGER CHECK (rating BETWEEN 1 AND 5),
    notes      TEXT,
    timed_out  INTEGER NOT NULL DEFAULT 0,  -- 1 = auto-closed after the timeout
    origin     TEXT,
    destination TEXT,
    distance_miles REAL,
    target_minutes INTEGER,
    profile_id INTEGER REFERENCES commute_profiles (id)
);

-- At most one commute can be open (ended_at IS NULL) at any time.
CREATE UNIQUE INDEX IF NOT EXISTS one_open_commute
    ON commutes ((1)) WHERE ended_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_commutes_started ON commutes (started_at);

-- Pauses along the way (only added when editing a commute).
CREATE TABLE IF NOT EXISTS stops (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    commute_id INTEGER NOT NULL REFERENCES commutes (id) ON DELETE CASCADE,
    started_at TEXT NOT NULL,   -- ISO 8601, UTC
    ended_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stops_commute ON stops (commute_id);

"""


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    return conn


@contextmanager
def get_db():
    """Yield a connection; commit on success, roll back on error."""
    conn = _connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# Columns added after the first release; applied to older databases on startup.
MIGRATIONS = {
    "rating": "ALTER TABLE commutes ADD COLUMN rating INTEGER CHECK (rating BETWEEN 1 AND 5)",
    "notes": "ALTER TABLE commutes ADD COLUMN notes TEXT",
    "timed_out": "ALTER TABLE commutes ADD COLUMN timed_out INTEGER NOT NULL DEFAULT 0",
    "origin": "ALTER TABLE commutes ADD COLUMN origin TEXT",
    "destination": "ALTER TABLE commutes ADD COLUMN destination TEXT",
    "distance_miles": "ALTER TABLE commutes ADD COLUMN distance_miles REAL",
    "target_minutes": "ALTER TABLE commutes ADD COLUMN target_minutes INTEGER",
    "profile_id": "ALTER TABLE commutes ADD COLUMN profile_id INTEGER REFERENCES commute_profiles (id)",
}


def init_db() -> None:
    with get_db() as db:
        db.executescript(SCHEMA)
        db.execute("BEGIN IMMEDIATE")
        existing = {r["name"] for r in db.execute("PRAGMA table_info(commutes)")}
        for column, ddl in MIGRATIONS.items():
            if column not in existing:
                db.execute(ddl)
        _seed_profile(db)


def _seed_profile(db):
    if db.execute("SELECT 1 FROM commute_profiles LIMIT 1").fetchone():
        return
    has_legacy_settings = db.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'route_settings'"
    ).fetchone()
    if has_legacy_settings:
        imported = db.execute(
            """INSERT INTO commute_profiles
               (name, active, home, work, to_work_distance_miles, to_work_target_minutes,
                to_home_distance_miles, to_home_target_minutes)
               SELECT 'Default commute', 1, home, work, to_work_distance_miles, to_work_target_minutes,
                      to_home_distance_miles, to_home_target_minutes FROM route_settings WHERE id = 1"""
        )
        if imported.rowcount:
            return
    db.execute("INSERT INTO commute_profiles (name, active) VALUES ('Default commute', 1)")
