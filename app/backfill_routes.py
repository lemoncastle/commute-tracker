"""Copy saved route defaults to existing finished commutes."""

import argparse
import sqlite3
from contextlib import closing
from datetime import date, datetime, time, timezone
from pathlib import Path

from .database import DB_PATH
from .service import ROUTE_FIELDS, route_defaults
from .stats import TZ


def backfill(db, *, apply, overwrite, before, commute_id):
    results = {}
    for direction in ("to_work", "to_home"):
        defaults = route_defaults(db, direction)
        fields = [field for field in ROUTE_FIELDS if defaults[field] is not None]
        results[direction] = 0
        if not fields:
            continue

        params = {**defaults, "direction": direction}
        filters = ["direction = :direction", "ended_at IS NOT NULL"]
        if before is not None:
            filters.append("started_at < :before")
            params["before"] = datetime.combine(before, time.min, TZ).astimezone(timezone.utc).isoformat()
        if commute_id is not None:
            filters.append("id = :id")
            params["id"] = commute_id

        # Only configured fields participate. All SQL identifiers come from ROUTE_FIELDS.
        needs_update = [
            f"{field} IS NOT :{field}" if overwrite else f"{field} IS NULL"
            for field in fields
        ]
        filters.append("(" + " OR ".join(needs_update) + ")")
        where = " AND ".join(filters)
        if apply:
            assignments = ", ".join(
                f"{field} = :{field}" if overwrite else f"{field} = COALESCE({field}, :{field})"
                for field in fields
            )
            results[direction] = db.execute(f"UPDATE commutes SET {assignments} WHERE {where}", params).rowcount
        else:
            results[direction] = db.execute(f"SELECT COUNT(*) FROM commutes WHERE {where}", params).fetchone()[0]
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=DB_PATH, help="database path (defaults to DB_PATH)")
    parser.add_argument("--before", type=date.fromisoformat, metavar="YYYY-MM-DD",
                        help=f"only trips that started before this date in {TZ}")
    parser.add_argument("--id", type=int, metavar="COMMUTE_ID", help="only update this commute")
    parser.add_argument("--overwrite", action="store_true", help="replace existing values with configured defaults")
    parser.add_argument("--apply", action="store_true", help="write changes (preview only by default)")
    args = parser.parse_args()

    path = args.db.resolve()
    mode = "rw" if args.apply else "ro"
    try:
        with closing(sqlite3.connect(f"{path.as_uri()}?mode={mode}", uri=True, timeout=10)) as db, db:
            db.row_factory = sqlite3.Row
            db.execute("BEGIN IMMEDIATE" if args.apply else "BEGIN")
            columns = {row["name"] for row in db.execute("PRAGMA table_info(commutes)")}
            has_settings = db.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'route_settings'"
            ).fetchone()
            if not has_settings or not set(ROUTE_FIELDS).issubset(columns):
                parser.exit(1, f"Database needs the route settings upgrade first: {path}\n")
            results = backfill(db, apply=args.apply, overwrite=args.overwrite,
                               before=args.before, commute_id=args.id)
    except sqlite3.Error as err:
        parser.exit(1, f"Could not backfill {path}: {err}\n")

    action = "Updated" if args.apply else "Would update"
    print(f"{action} {sum(results.values())} finished commute(s) in {path}")
    print(f"To work: {results['to_work']}; to home: {results['to_home']}")


if __name__ == "__main__":
    main()


# create a back first
# sudo docker exec commute-tracker python -m app.backup

# dry run to check if good
# sudo docker exec commute-tracker python -m app.backfill_routes

# apply it
# sudo docker exec commute-tracker python -m app.backfill_routes --apply