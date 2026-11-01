"""Commute Tracker API + static frontend."""

import csv
import io
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import AwareDatetime, BaseModel, Field

from . import service
from .database import get_db, init_db, utc_now_iso
from .stats import build_stats

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"

Direction = Literal["to_work", "to_home"]


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="Commute Tracker", lifespan=lifespan)


class StartRequest(BaseModel):
    direction: Direction


class StopIn(BaseModel):
    started_at: AwareDatetime
    ended_at: AwareDatetime


class NewCommute(BaseModel):
    direction: Direction
    started_at: AwareDatetime
    ended_at: AwareDatetime
    rating: int | None = Field(None, ge=1, le=5)
    notes: str | None = None
    stops: list[StopIn] = []


class CommuteUpdate(BaseModel):
    """Only the fields you send are changed. rating/notes may be null to clear them.
    Sending stops replaces all of the commute's stops (an empty list removes them)."""
    direction: Direction | None = None
    started_at: AwareDatetime | None = None
    ended_at: AwareDatetime | None = None
    rating: int | None = Field(None, ge=1, le=5)
    notes: str | None = None
    stops: list[StopIn] | None = None


def _call(fn, *args, **kwargs):
    """Run a service function in one transaction and turn its errors into HTTP errors."""
    try:
        with get_db() as db:
            return fn(db, *args, **kwargs)
    except service.ServiceError as err:
        raise HTTPException(err.status_code, err.message)


def _timeout_label() -> str:
    hours = service.TIMEOUT.total_seconds() / 3600
    return f"{hours:g} hour" + ("" if hours == 1 else "s")


@app.get("/api/status")
def status():
    """Is a commute running? Also closes a commute that has passed the timeout, and
    returns the server clock so the browser timer is right even if the phone's is off."""

    def run(db):
        timed_out = service.close_stale(db)
        return timed_out, service.get_active(db)

    timed_out, active = _call(run)
    return {
        "active": service.serialize(active) if active else None,
        "just_timed_out": service.serialize(timed_out) if timed_out else None,
        "timeout_seconds": int(service.TIMEOUT.total_seconds()),
        "now": utc_now_iso(),
    }


@app.post("/api/commutes/start", status_code=201)
def start_commute(body: StartRequest):
    return _call(service.start, body.direction)


@app.post("/api/commutes/end")
def end_commute():
    row = _call(service.end)
    if row is None:
        raise HTTPException(409, "No commute is in progress.")
    if row["timed_out"]:
        raise HTTPException(
            409,
            f"That commute timed out after {_timeout_label()} and was saved. "
            "Tap it in Recent commutes to set the real end time.",
        )
    return row


@app.post("/api/commutes", status_code=201)
def add_commute(body: NewCommute):
    """Add a finished commute by hand."""
    return _call(
        service.create,
        direction=body.direction,
        started_at=body.started_at,
        ended_at=body.ended_at,
        rating=body.rating,
        notes=body.notes,
        stops=[s.model_dump() for s in body.stops],
    )


@app.patch("/api/commutes/{commute_id}")
def edit_commute(commute_id: int, body: CommuteUpdate):
    changes = body.model_dump(exclude_unset=True)
    return _call(service.update, commute_id, changes)


@app.get("/api/commutes")
def list_commutes(limit: int = Query(10, ge=1, le=100), offset: int = Query(0, ge=0)):
    """One page of finished commutes, newest first, plus the total count."""

    def run(db):
        service.close_stale(db)
        return service.list_finished(db, limit, offset)

    items, total = _call(run)
    return {"items": items, "total": total}


@app.delete("/api/commutes/{commute_id}", status_code=204)
def delete_commute(commute_id: int):
    """Delete any commute, including one left open by mistake."""
    _call(service.delete, commute_id)
    return Response(status_code=204)


@app.get("/api/stats")
def stats(
    direction: Literal["all", "to_work", "to_home"] = "all",
    period: Literal["week", "month", "6months", "all"] = "all",
):
    def run(db):
        service.close_stale(db)
        return service.stats_rows(db)

    return build_stats(_call(run), direction, period)


@app.get("/api/export.csv")
def export_csv():
    def run(db):
        rows = db.execute("SELECT * FROM commutes ORDER BY started_at").fetchall()
        stops = service._stops_for(db, [r["id"] for r in rows])
        return [service.serialize(r, stops[r["id"]]) for r in rows]

    commutes = _call(run)
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        ["id", "direction", "started_at_utc", "ended_at_utc", "duration_seconds",
         "stop_seconds", "stops", "rating", "notes", "timed_out"]
    )
    for s in commutes:
        stops = ";".join(f"{x['started_at']}|{x['ended_at']}" for x in s["stops"])
        writer.writerow(
            [s["id"], s["direction"], s["started_at"], s["ended_at"] or "",
             s["duration_seconds"] if s["duration_seconds"] is not None else "",
             s["stop_seconds"], stops, s["rating"] or "", s["notes"] or "", int(s["timed_out"])]
        )
    return Response(
        out.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="commutes.csv"'},
    )


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(STATIC_DIR / "index.html")


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
