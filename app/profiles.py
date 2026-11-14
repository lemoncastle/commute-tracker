"""Commute profiles and the route values copied onto each trip."""

ROUTE_FIELDS = ("origin", "destination", "distance_miles", "target_minutes")
SETTINGS_FIELDS = (
    "home", "work", "to_work_distance_miles", "to_work_target_minutes",
    "to_home_distance_miles", "to_home_target_minutes",
)


def _as_profile(row):
    return {**dict(row), "active": bool(row["active"])} if row else None


def list_profiles(db):
    return [_as_profile(row) for row in db.execute("SELECT * FROM commute_profiles ORDER BY id")]


def get_profile(db, profile_id):
    return _as_profile(db.execute("SELECT * FROM commute_profiles WHERE id = ?", (profile_id,)).fetchone())


def active_profile(db):
    return _as_profile(db.execute("SELECT * FROM commute_profiles WHERE active = 1").fetchone())


def _settings_values(settings):
    return {field: settings[field] or None for field in SETTINGS_FIELDS}


def create_profile(db, profile):
    row = db.execute(
        """INSERT INTO commute_profiles
           (name, home, work, to_work_distance_miles, to_work_target_minutes,
            to_home_distance_miles, to_home_target_minutes)
           VALUES (:name, :home, :work, :to_work_distance_miles, :to_work_target_minutes,
                   :to_home_distance_miles, :to_home_target_minutes)""",
        {"name": profile["name"], **_settings_values(profile)},
    )
    return get_profile(db, row.lastrowid)


def update_profile(db, profile_id, profile):
    changed = db.execute(
        """UPDATE commute_profiles
           SET name = :name, home = :home, work = :work,
               to_work_distance_miles = :to_work_distance_miles,
               to_work_target_minutes = :to_work_target_minutes,
               to_home_distance_miles = :to_home_distance_miles,
               to_home_target_minutes = :to_home_target_minutes
           WHERE id = :id""",
        {"id": profile_id, "name": profile["name"], **_settings_values(profile)},
    )
    return get_profile(db, profile_id) if changed.rowcount else None


def activate_profile(db, profile_id):
    db.execute("BEGIN IMMEDIATE")
    profile = get_profile(db, profile_id)
    if profile is None:
        return None
    db.execute("UPDATE commute_profiles SET active = 0 WHERE active = 1")
    db.execute("UPDATE commute_profiles SET active = 1 WHERE id = ?", (profile_id,))
    return {**profile, "active": True}


def save_active_settings(db, settings):
    db.execute("BEGIN IMMEDIATE")
    profile = active_profile(db)
    return update_profile(db, profile["id"], {**settings, "name": profile["name"]})


def route_defaults(profile, direction):
    origin, destination = ("home", "work") if direction == "to_work" else ("work", "home")
    return {
        "origin": profile[origin],
        "destination": profile[destination],
        "distance_miles": profile[f"{direction}_distance_miles"],
        "target_minutes": profile[f"{direction}_target_minutes"],
    }


def active_route(db, direction):
    profile = active_profile(db)
    return {"profile_id": profile["id"], **route_defaults(profile, direction)}
