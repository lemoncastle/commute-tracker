"""Commute rules (timeout, validation, edits, stops). No FastAPI in here, so it is easy to test."""

import os
import sqlite3
from datetime import datetime, timedelta, timezone

TIMEOUT = timedelta(hours=float(os.environ.get("COMMUTE_TIMEOUT_HOURS", "4")))
MAX_DURATION = timedelta(hours=24)
FUTURE_SLACK = timedelta(minutes=5)
MAX_NOTES = 500
MAX_STOPS = 10
ROUTE_FIELDS = ("origin", "destination", "distance_miles", "target_minutes")


class ServiceError(Exception):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.message = message


def _now(now):
    return now or datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds")


def _parse(s: str) -> datetime:
    return datetime.fromisoformat(s)


def get_route_settings(db):
    return dict(db.execute(
        """SELECT home, work, to_work_distance_miles, to_work_target_minutes,
                  to_home_distance_miles, to_home_target_minutes
           FROM route_settings WHERE id = 1"""
    ).fetchone())


def save_route_settings(db, settings):
    db.execute(
        """UPDATE route_settings
           SET home = :home, work = :work,
               to_work_distance_miles = :to_work_distance_miles,
               to_work_target_minutes = :to_work_target_minutes,
               to_home_distance_miles = :to_home_distance_miles,
               to_home_target_minutes = :to_home_target_minutes
           WHERE id = 1""",
        {**settings, "home": settings["home"] or None, "work": settings["work"] or None},
    )
    return get_route_settings(db)


def route_defaults(db, direction):
    settings = get_route_settings(db)
    origin, destination = ("home", "work") if direction == "to_work" else ("work", "home")
    return {
        "origin": settings[origin],
        "destination": settings[destination],
        "distance_miles": settings[f"{direction}_distance_miles"],
        "target_minutes": settings[f"{direction}_target_minutes"],
    }


def serialize(row: sqlite3.Row, stops=()) -> dict:
    duration = None
    if row["ended_at"]:
        duration = int((_parse(row["ended_at"]) - _parse(row["started_at"])).total_seconds())
    stop_list = [
        {
            "started_at": s["started_at"],
            "ended_at": s["ended_at"],
            "seconds": int((_parse(s["ended_at"]) - _parse(s["started_at"])).total_seconds()),
        }
        for s in stops
    ]
    return {
        "id": row["id"],
        "direction": row["direction"],
        "started_at": row["started_at"],
        "ended_at": row["ended_at"],
        "duration_seconds": duration,
        "rating": row["rating"],
        "notes": row["notes"],
        "timed_out": bool(row["timed_out"]),
        "stops": stop_list,
        "stop_seconds": sum(s["seconds"] for s in stop_list),
        **{field: row[field] for field in ROUTE_FIELDS},
    }


def _row(db, commute_id):
    return db.execute("SELECT * FROM commutes WHERE id = ?", (commute_id,)).fetchone()


def _stops_for(db, ids):
    stops = {i: [] for i in ids}
    if ids:
        marks = ",".join("?" * len(ids))
        for s in db.execute(
            f"SELECT * FROM stops WHERE commute_id IN ({marks}) ORDER BY started_at", list(ids)
        ):
            stops[s["commute_id"]].append(s)
    return stops


def _out(db, row):
    """A commute as a dict, with its stops."""
    return serialize(row, _stops_for(db, [row["id"]])[row["id"]])


def _serialize_rows(db, rows):
    stops = _stops_for(db, [row["id"] for row in rows])
    return [serialize(row, stops[row["id"]]) for row in rows]


def get_active(db):
    return db.execute("SELECT * FROM commutes WHERE ended_at IS NULL").fetchone()


def close_stale(db, now=None):
    """If the open commute is older than the timeout, close it at start + timeout
    and flag it so it can be fixed by hand. Returns the closed row, or None."""
    now = _now(now)
    row = get_active(db)
    if row is None:
        return None
    started = _parse(row["started_at"])
    if now - started < TIMEOUT:
        return None
    updated = db.execute(
        "UPDATE commutes SET ended_at = ?, timed_out = 1 WHERE id = ? AND ended_at IS NULL",
        (_iso(started + TIMEOUT), row["id"]),
    )
    return _row(db, row["id"]) if updated.rowcount else None


def start(db, direction, now=None):
    now = _now(now)
    close_stale(db, now)
    if get_active(db):
        raise ServiceError(409, "A commute is already in progress.")
    cur = db.execute(
        """INSERT INTO commutes (direction, started_at, origin, destination, distance_miles, target_minutes)
           VALUES (:direction, :started_at, :origin, :destination, :distance_miles, :target_minutes)""",
        {"direction": direction, "started_at": _iso(now), **route_defaults(db, direction)},
    )
    return _out(db, _row(db, cur.lastrowid))


def end(db, now=None):
    """Returns the finished commute (with timed_out=True if it had already timed out),
    or None when nothing is running."""
    now = _now(now)
    timed_out = close_stale(db, now)
    if timed_out is not None:
        return _out(db, timed_out)
    active = get_active(db)
    if active is None:
        return None
    db.execute("UPDATE commutes SET ended_at = ? WHERE id = ?", (_iso(now), active["id"]))
    return _out(db, _row(db, active["id"]))


def _notes(value):
    if value is None:
        return None
    value = value.strip()
    if len(value) > MAX_NOTES:
        raise ServiceError(400, f"Notes can be at most {MAX_NOTES} characters.")
    return value or None


def _check_times(start, end, now):
    if end <= start:
        raise ServiceError(400, "The end time must be after the start time.")
    if end - start > MAX_DURATION:
        raise ServiceError(400, "A commute can't be longer than 24 hours.")
    if end > now + FUTURE_SLACK:
        raise ServiceError(400, "The end time can't be in the future.")


def _check_stops(stops, start, end):
    """stops: list of {"started_at": dt, "ended_at": dt}. Returns them sorted."""
    if len(stops) > MAX_STOPS:
        raise ServiceError(400, f"A commute can have at most {MAX_STOPS} stops.")
    stops = sorted(stops, key=lambda s: s["started_at"])
    previous_end = None
    for s in stops:
        if s["ended_at"] <= s["started_at"]:
            raise ServiceError(400, "Each stop must end after it starts.")
        if s["started_at"] < start or s["ended_at"] > end:
            raise ServiceError(400, "Stops must happen between leaving and arriving.")
        if previous_end is not None and s["started_at"] < previous_end:
            raise ServiceError(400, "Stops can't overlap.")
        previous_end = s["ended_at"]
    return stops


def _replace_stops(db, commute_id, stops):
    db.execute("DELETE FROM stops WHERE commute_id = ?", (commute_id,))
    db.executemany(
        "INSERT INTO stops (commute_id, started_at, ended_at) VALUES (?, ?, ?)",
        [(commute_id, _iso(s["started_at"]), _iso(s["ended_at"])) for s in stops],
    )


def create(db, *, direction, started_at, ended_at, rating=None, notes=None, stops=None, now=None):
    _check_times(started_at, ended_at, _now(now))
    stops = _check_stops(stops or [], started_at, ended_at)
    cur = db.execute(
        """INSERT INTO commutes (
               direction, started_at, ended_at, rating, notes, origin, destination, distance_miles, target_minutes
           ) VALUES (
               :direction, :started_at, :ended_at, :rating, :notes, :origin, :destination,
               :distance_miles, :target_minutes
           )""",
        {
            "direction": direction, "started_at": _iso(started_at), "ended_at": _iso(ended_at),
            "rating": rating, "notes": _notes(notes), **route_defaults(db, direction),
        },
    )
    _replace_stops(db, cur.lastrowid, stops)
    return _out(db, _row(db, cur.lastrowid))


def update(db, commute_id, changes, now=None):
    now = _now(now)
    row = _row(db, commute_id)
    if row is None:
        raise ServiceError(404, "Commute not found.")
    if row["ended_at"] is None:
        raise ServiceError(409, "End this commute before editing it.")
    for key in ("direction", "started_at", "ended_at"):
        if key in changes and changes[key] is None:
            raise ServiceError(400, f"{key.replace('_', ' ').capitalize()} can't be empty.")

    values = {field: changes[field] or None for field in ROUTE_FIELDS if field in changes}
    if "direction" in changes:
        values["direction"] = changes["direction"]

    times_changed = "started_at" in changes or "ended_at" in changes
    new_stops = None
    if "stops" in changes:
        new_stops = changes["stops"] or []
    if times_changed or new_stops is not None:
        start = changes.get("started_at") or _parse(row["started_at"])
        end = changes.get("ended_at") or _parse(row["ended_at"])
        if times_changed:
            _check_times(start, end, now)
            values["started_at"], values["ended_at"] = _iso(start), _iso(end)
        if new_stops is None:       # times changed: the existing stops must still fit
            new_stops = [
                {"started_at": _parse(s["started_at"]), "ended_at": _parse(s["ended_at"])}
                for s in _stops_for(db, [commute_id])[commute_id]
            ]
            replace = False
        else:
            replace = True
        checked = _check_stops(new_stops, start, end)
        if replace:
            _replace_stops(db, commute_id, checked)

    if "ended_at" in changes:
        values["timed_out"] = 0          # saving an end time confirms it
    if "rating" in changes:
        values["rating"] = changes["rating"]
    if "notes" in changes:
        values["notes"] = _notes(changes["notes"])

    if values:
        assignments = ", ".join(f"{k} = ?" for k in values)   # keys come from the fixed list above
        db.execute(f"UPDATE commutes SET {assignments} WHERE id = ?", (*values.values(), commute_id))
    return _out(db, _row(db, commute_id))


def delete(db, commute_id):
    if db.execute("DELETE FROM commutes WHERE id = ?", (commute_id,)).rowcount == 0:
        raise ServiceError(404, "Commute not found.")


def list_finished(db, limit, offset=0):
    """One page of finished commutes (newest first) and the total count."""
    total = db.execute("SELECT COUNT(*) FROM commutes WHERE ended_at IS NOT NULL").fetchone()[0]
    rows = db.execute(
        "SELECT * FROM commutes WHERE ended_at IS NOT NULL ORDER BY started_at DESC LIMIT ? OFFSET ?",
        (limit, offset),
    ).fetchall()
    return _serialize_rows(db, rows), total


def list_for_export(db):
    rows = db.execute("SELECT * FROM commutes ORDER BY started_at").fetchall()
    return _serialize_rows(db, rows)


def stats_rows(db):
    """Finished commutes plus the total seconds spent on stops."""
    return db.execute(
        """SELECT c.*, COALESCE((SELECT SUM(strftime('%s', s.ended_at) - strftime('%s', s.started_at))
                                 FROM stops s WHERE s.commute_id = c.id), 0) AS stop_seconds
           FROM commutes c WHERE c.ended_at IS NOT NULL"""
    ).fetchall()
