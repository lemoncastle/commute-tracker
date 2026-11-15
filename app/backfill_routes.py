"""Assign profiles or copy saved route defaults to existing finished commutes."""

import argparse
import sqlite3
from contextlib import closing
from datetime import date, datetime, time, timezone
from pathlib import Path

from .database import DB_PATH
from .profiles import ROUTE_FIELDS, get_profile, list_profiles, route_defaults
from .stats import TZ


def finished_scope(since, before, commute_id):
    filters = ["ended_at IS NOT NULL"]
    params = {}
    for key, day, condition in (("since", since, ">="), ("before", before, "<")):
        if day is not None:
            filters.append(f"started_at {condition} :{key}")
            params[key] = datetime.combine(day, time.min, TZ).astimezone(timezone.utc).isoformat()
    if commute_id is not None:
        filters.append("id = :id")
        params["id"] = commute_id
    return " AND ".join(filters), params


def assign_profile(db, *, apply, scope, params, profile_id):
    where = f"{scope} AND profile_id IS NULL"
    results = dict(db.execute(f"SELECT direction, COUNT(*) FROM commutes WHERE {where} GROUP BY direction", params))
    if apply:
        db.execute(f"UPDATE commutes SET profile_id = :profile WHERE {where}", {**params, "profile": profile_id})
    return results


def backfill(db, *, apply, overwrite, scope, params):
    results = {"to_work": 0, "to_home": 0}
    for profile in list_profiles(db):
        profile_scope = "profile_id = :profile"
        if profile["active"]:
            profile_scope = "(profile_id = :profile OR profile_id IS NULL)"
        for direction in results:
            defaults = {
                field: value for field, value in route_defaults(profile, direction).items()
                if value is not None
            }
            if not defaults:
                continue
            bindings = {**params, **defaults, "direction": direction, "profile": profile["id"]}
            # Use the same value expressions to find and update changed rows.
            values = {field: f":{field}" if overwrite else f"COALESCE({field}, :{field})" for field in defaults}
            needs_update = " OR ".join(f"{field} IS NOT {value}" for field, value in values.items())
            where = f"{scope} AND {profile_scope} AND direction = :direction AND ({needs_update})"
            if apply:
                assignments = ", ".join(f"{field} = {value}" for field, value in values.items())
                results[direction] += db.execute(f"UPDATE commutes SET {assignments} WHERE {where}", bindings).rowcount
            else:
                results[direction] += db.execute(f"SELECT COUNT(*) FROM commutes WHERE {where}", bindings).fetchone()[0]
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=DB_PATH, help="database path (defaults to DB_PATH)")
    parser.add_argument("--since", type=date.fromisoformat, metavar="YYYY-MM-DD",
                        help=f"only trips that started on or after this date in {TZ}")
    parser.add_argument("--before", type=date.fromisoformat, metavar="YYYY-MM-DD",
                        help=f"only trips that started before this date in {TZ}")
    parser.add_argument("--id", type=int, metavar="COMMUTE_ID", help="only update this commute")
    parser.add_argument("--profile", type=int, metavar="PROFILE_ID", help="assign selected unassigned trips to this profile")
    parser.add_argument("--overwrite", action="store_true", help="replace existing values with configured defaults")
    parser.add_argument("--apply", action="store_true", help="write changes (preview only by default)")
    args = parser.parse_args()
    if args.profile is not None and args.overwrite:
        parser.error("--overwrite applies to filling route fields only")
    if args.since is not None and args.before is not None and args.since >= args.before:
        parser.error("--since must be earlier than --before")

    path = args.db.resolve()
    mode = "rw" if args.apply else "ro"
    try:
        with closing(sqlite3.connect(f"{path.as_uri()}?mode={mode}", uri=True, timeout=10)) as db, db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("BEGIN IMMEDIATE" if args.apply else "BEGIN")
            columns = {row["name"] for row in db.execute("PRAGMA table_info(commutes)")}
            has_profiles = db.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'commute_profiles'"
            ).fetchone()
            if not has_profiles or not {"profile_id", *ROUTE_FIELDS}.issubset(columns):
                parser.exit(1, f"Database needs the commute profiles upgrade first: {path}\n")
            scope, params = finished_scope(args.since, args.before, args.id)
            if args.profile is None:
                results = backfill(db, apply=args.apply, overwrite=args.overwrite, scope=scope, params=params)
            else:
                profile = get_profile(db, args.profile)
                if profile is None:
                    parser.exit(1, f"Commute profile {args.profile} was not found in {path}\n")
                results = assign_profile(db, apply=args.apply, scope=scope, params=params, profile_id=args.profile)
    except sqlite3.Error as err:
        parser.exit(1, f"Could not backfill {path}: {err}\n")

    if args.profile is None:
        action = "Updated" if args.apply else "Would update"
        print(f"{action} {sum(results.values())} finished commute(s) in {path}")
    else:
        action = "Assigned" if args.apply else "Would assign"
        print(f"{action} {sum(results.values())} finished commute(s) to {profile['name']} (ID {args.profile}) in {path}")
    print(f"To work: {results.get('to_work', 0)}; to home: {results.get('to_home', 0)}")


if __name__ == "__main__":
    main()


# On ZimaOS, back up the database before applying changes.
# sudo docker exec commute-tracker python -m app.backup

# Assign finished, unassigned trips to a profile and keep their saved route details.
# Find the destination ID under Track → gear → Commute profiles. Replace 1 with that ID.
# sudo docker exec commute-tracker python -m app.backfill_routes --profile 1
# sudo docker exec commute-tracker python -m app.backfill_routes --profile 1 --apply

# For either mode, use --since YYYY-MM-DD (inclusive), --before YYYY-MM-DD
# (exclusive), or --id COMMUTE_ID to narrow the selection. Dates use the app's
# timezone. Check the preview, then use the same filters with --apply.

# Fill blank route fields from each trip's profile, or the active profile for
# unassigned trips. Assign profiles first if your history spans different jobs.
# sudo docker exec commute-tracker python -m app.backfill_routes
# sudo docker exec commute-tracker python -m app.backfill_routes --apply
# Add --overwrite to replace existing route values with configured defaults.
