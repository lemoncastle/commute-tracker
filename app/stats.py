"""Statistics over finished commutes.

Timestamps are stored in UTC. Anything that depends on the wall clock (weekday,
departure hour, "this week") is converted to the TZ environment variable's
timezone first. Commutes that timed out are left out until they are edited. Times exclude stops.
"""

import os
from datetime import datetime, timedelta, timezone
from statistics import mean, median
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
PERIOD_DAYS = {"week": 7, "month": 30, "6months": 182, "all": None}
WEEKLY_BUCKETS = {"6months": 26}      # "all" is sized from the data (4 to 52 weeks)


def _load_tz() -> ZoneInfo:
    name = os.environ.get("TZ", "America/Los_Angeles")
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


TZ = _load_tz()


def _avg(values):
    return round(mean(values), 1) if values else None


def build_stats(rows, direction="all", period="all", now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(TZ).date()
    this_monday = today - timedelta(days=today.weekday())

    trips, excluded = [], 0
    for r in rows:
        if r["timed_out"]:
            excluded += 1
            continue
        start = datetime.fromisoformat(r["started_at"])
        # Moving time: stops (coffee, errands) don't count as commute time.
        seconds = (datetime.fromisoformat(r["ended_at"]) - start).total_seconds() - (r["stop_seconds"] or 0)
        if seconds <= 0:
            continue
        trips.append(
            {"direction": r["direction"], "start": start.astimezone(TZ),
             "seconds": seconds, "rating": r["rating"],
             "target_minutes": r["target_minutes"], "distance_miles": r["distance_miles"]}
        )

    days = PERIOD_DAYS[period]
    window_start = today - timedelta(days=days - 1) if days else None
    selected = [
        t for t in trips
        if (direction == "all" or t["direction"] == direction)
        and (window_start is None or t["start"].date() >= window_start)
    ]

    range_start = window_start or (min(t["start"].date() for t in selected) if selected else None)

    durations = [t["seconds"] for t in selected]
    ratings = [t["rating"] for t in selected if t["rating"]]
    summary = None
    if durations:
        summary = {
            "count": len(durations),
            "avg": round(mean(durations), 1),
            "median": round(median(durations), 1),
            "min": round(min(durations), 1),
            "max": round(max(durations), 1),
            "rating_avg": round(mean(ratings), 2) if ratings else None,
            "rating_count": len(ratings),
        }

    by_day = {i: [] for i in range(7)}
    by_hr = {}
    for t in selected:
        by_day[t["start"].weekday()].append(t["seconds"])
        by_hr.setdefault(t["start"].hour, []).append(t["seconds"])

    target_points = [
        {
            "start": t["start"].isoformat(),
            "direction": t["direction"],
            "difference_seconds": t["seconds"] - t["target_minutes"] * 60,
        }
        for t in sorted(selected, key=lambda trip: trip["start"])
        if t["target_minutes"] is not None
    ]
    differences = [point["difference_seconds"] for point in target_points]
    distances = [t["distance_miles"] for t in selected if t["distance_miles"] is not None]

    # Average over time: per day for week/month, per week for 6 months/all
    if period in ("week", "month"):
        granularity = "day"
        buckets = {}
        for t in selected:
            buckets.setdefault(t["start"].date(), []).append(t["seconds"])
        points = []
        for i in range(days):
            d = window_start + timedelta(days=i)
            points.append((d, buckets.get(d, [])))
    else:
        granularity = "week"
        buckets = {}
        for t in selected:
            d = t["start"].date()
            buckets.setdefault(d - timedelta(days=d.weekday()), []).append(t["seconds"])
        if period == "all":
            earliest = min(buckets) if buckets else this_monday
            n = max(4, min(52, (this_monday - earliest).days // 7 + 1))
        else:
            n = WEEKLY_BUCKETS[period]
        points = [
            (this_monday - timedelta(weeks=i), buckets.get(this_monday - timedelta(weeks=i), []))
            for i in range(n - 1, -1, -1)
        ]

    def total(pred):
        v = [t["seconds"] for t in trips if pred(t["start"].date())]
        return {"seconds": round(sum(v)), "count": len(v)}

    return {
        "direction": direction,
        "period": period,
        "timezone": str(TZ),
        "range": {"start": range_start.isoformat() if range_start else None, "end": today.isoformat()},
        "excluded_timed_out": excluded,
        "summary": summary,
        "by_weekday": [
            {"label": WEEKDAYS[i], "count": len(v), "avg": _avg(v)} for i, v in by_day.items()
        ],
        "by_hour": [
            {"hour": h, "count": len(v), "avg": _avg(v)} for h, v in sorted(by_hr.items())
        ],
        "route": {
            "target_points": target_points,
            "median_difference_seconds": median(differences) if differences else None,
            "within_five_minutes": sum(value <= 5 * 60 for value in differences),
            "distance_miles": round(sum(distances), 2) if distances else None,
            "distance_count": len(distances),
        },
        "trend": {
            "granularity": granularity,
            "points": [
                {"start": d.isoformat(), "count": len(v), "avg": _avg(v)} for d, v in points
            ],
        },
        "totals": {
            "week": total(lambda d: d >= this_monday),
            "month": total(lambda d: (d.year, d.month) == (today.year, today.month)),
            "year": total(lambda d: d.year == today.year),
        },
    }
