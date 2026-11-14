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


def profile_options(db):
    return [_as_profile(row) for row in db.execute("SELECT id, name, active FROM commute_profiles ORDER BY id")]


def get_profile(db, profile_id):
    return _as_profile(db.execute("SELECT * FROM commute_profiles WHERE id = ?", (profile_id,)).fetchone())


def active_profile(db):
    return _as_profile(db.execute("SELECT * FROM commute_profiles WHERE active = 1").fetchone())


def _settings_values(settings):
    return {field: settings[field] or None for field in SETTINGS_FIELDS}


def create_profile(db, profile):
    values = {"name": profile["name"], **_settings_values(profile)}
    columns = ", ".join(values)
    placeholders = ", ".join(f":{field}" for field in values)
    row = db.execute(
        f"INSERT INTO commute_profiles ({columns}) VALUES ({placeholders})", values
    )
    return get_profile(db, row.lastrowid)


def update_profile(db, profile_id, profile):
    return _update_fields(db, profile_id, {"name": profile["name"], **_settings_values(profile)})


def _update_fields(db, profile_id, values):
    assignments = ", ".join(f"{field} = :{field}" for field in values)
    changed = db.execute(
        f"UPDATE commute_profiles SET {assignments} WHERE id = :id", {**values, "id": profile_id}
    )
    return get_profile(db, profile_id) if changed.rowcount else None


def activate_profile(db, profile_id):
    db.execute("BEGIN IMMEDIATE")
    profile = get_profile(db, profile_id)
    if profile is None or profile["active"]:
        return profile
    db.execute("UPDATE commute_profiles SET active = 0 WHERE active = 1")
    db.execute("UPDATE commute_profiles SET active = 1 WHERE id = ?", (profile_id,))
    return {**profile, "active": True}


def save_active_settings(db, settings):
    db.execute("BEGIN IMMEDIATE")
    profile_id = db.execute("SELECT id FROM commute_profiles WHERE active = 1").fetchone()["id"]
    return _update_fields(db, profile_id, _settings_values(settings))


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
