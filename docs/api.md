# API reference

[README](../README.md) · [Using the app](usage.md) · [iPhone Shortcuts](shortcuts.md)

Requests and responses use JSON, except the CSV export and empty HTTP 204 responses. Send `Content-Type: application/json` with JSON request bodies. The API has no authentication and should be reached through your private network or VPN.

The running app also provides interactive endpoint documentation at `/docs` and its OpenAPI schema at `/openapi.json`.

## Endpoints

| Method | Path | Result |
| --- | --- | --- |
| GET | `/api/status` | Active commute, any trip just timed out, timeout length, and server time |
| POST | `/api/commutes/start` | Start a trip, HTTP 201 |
| POST | `/api/commutes/end` | End the active trip |
| GET | `/api/commutes` | Paginated finished trips |
| GET | `/api/commutes/{id}` | One finished trip |
| POST | `/api/commutes` | Add a finished trip, HTTP 201 |
| PATCH | `/api/commutes/{id}` | Edit supplied fields |
| DELETE | `/api/commutes/{id}` | Delete a trip, HTTP 204 |
| GET | `/api/stats` | Statistics and profile filter options |
| GET | `/api/settings` | Active profile's route defaults |
| PUT | `/api/settings` | Replace active profile's route defaults |
| GET | `/api/profiles` | List profiles |
| POST | `/api/profiles` | Create an inactive profile, HTTP 201 |
| PUT | `/api/profiles/{profile_id}` | Replace a profile's name and route defaults |
| POST | `/api/profiles/{profile_id}/activate` | Make a profile active |
| GET | `/api/export.csv` | Download all trips as CSV |
| GET | `/api/health` | Empty HTTP 204 response if the process can handle the request |

## Start and end a commute

Send `POST /api/commutes/start` with:

```json
{"direction": "to_work"}
```

Direction accepts `to_work` or `to_home`. The server saves the current time and copies the active profile ID and the defaults for that direction.

Send `POST /api/commutes/end` without a body to finish the active trip. Start, end, create, and PATCH responses return a commute object shaped like this:

```json
{
  "id": 42,
  "direction": "to_work",
  "profile_id": 1,
  "started_at": "2026-11-13T16:00:00+00:00",
  "ended_at": "2026-11-13T16:35:00+00:00",
  "duration_seconds": 2100,
  "rating": null,
  "notes": null,
  "timed_out": false,
  "stops": [],
  "stop_seconds": 0,
  "origin": "Home",
  "destination": "Office",
  "distance_miles": 18.5,
  "target_minutes": 25
}
```

A running trip has `ended_at` and `duration_seconds` set to `null`. Each stop in a response contains `started_at`, `ended_at`, and its duration as `seconds`. Trip `duration_seconds` is total elapsed time before subtracting `stop_seconds`.

A second start while a trip is running and below the timeout returns HTTP 409. Starting after the timeout closes the stale trip and creates a new one. Ending with no active trip also returns 409. If end closes a stale trip, it saves the trip as timed out and returns 409 with instructions to correct its arrival time.

## Status and timeout checks

`GET /api/status` returns:

```json
{
  "active": null,
  "just_timed_out": null,
  "timeout_seconds": 14400,
  "now": "2026-11-13T17:00:00+00:00"
}
```

The first two fields contain commute objects when applicable. This endpoint can close a stale trip, as can start and end. History and Stats requests read the stored trips, so call status first when you want to apply the timeout before reading them.

## Trip history

`GET /api/commutes?limit=10&offset=0` returns finished trips, newest first:

```json
{
  "items": [],
  "total": 0
}
```

`limit` defaults to 10 and accepts 1–100. `offset` defaults to 0 and must be nonnegative. `total` counts all finished trips.

`GET /api/commutes/{id}` retrieves a finished trip and its stops, including trips outside the current history page. Missing trips return 404, and running trips return 409.

## Add a finished trip

Send `POST /api/commutes` with timezone-aware timestamps. For example:

```json
{
  "direction": "to_work",
  "started_at": "2026-11-13T08:00:00-08:00",
  "ended_at": "2026-11-13T08:35:00-08:00",
  "rating": 4,
  "notes": "Coffee stop",
  "stops": [
    {
      "started_at": "2026-11-13T08:10:00-08:00",
      "ended_at": "2026-11-13T08:15:00-08:00"
    }
  ]
}
```

Only direction, start, and end are required. The server copies the active profile and route defaults when creating the trip. Use PATCH afterward to override the saved route fields.

## Edit a trip

PATCH changes only supplied fields. For example, `PATCH /api/commutes/42` with:

```json
{
  "origin": "Alternate office",
  "destination": "Home",
  "distance_miles": 21.5,
  "target_minutes": 30,
  "notes": "Different route"
}
```

You can also edit direction, timestamps, rating, and stops. Send `null` to clear rating, notes, or any route field. Send an empty stops list to remove all stops. A supplied stops list replaces the complete existing list.

Saving `ended_at` confirms the arrival time and clears a timeout flag. Changing only notes or route details preserves that flag. Changing direction preserves the stored route fields and profile ID.

## Field limits

| Field or rule | Accepted value |
| --- | --- |
| Direction | `to_work` or `to_home` |
| Timestamps | ISO 8601 with an explicit timezone, such as `Z` or `-08:00` |
| Edited or manually added times | End after start, duration at most 24 hours, end at most five minutes ahead of server time |
| Stops | At most 10, within the trip, positive duration, no overlap |
| Rating | 1–5, or `null` |
| Notes | At most 500 characters after trimming |
| Origin, destination, home, work | At most 200 characters after trimming, or `null` |
| Distance | Finite JSON number, at least 0.01 miles, or `null` |
| Target time | Whole JSON number from 1 to 1440 minutes, or `null` |
| Profile name | 1–80 characters after trimming |

Running trips must be ended before editing. Deleting also supports running trips. PATCH does not expose profile reassignment.

## Profiles and route settings

Create a profile with `POST /api/profiles`:

```json
{
  "name": "Downtown office",
  "home": "Home",
  "work": "Office",
  "to_work_distance_miles": 18.5,
  "to_work_target_minutes": 25,
  "to_home_distance_miles": 20,
  "to_home_target_minutes": 30
}
```

The response adds `id` and `active`. A new profile is inactive. Activate it with `POST /api/profiles/{profile_id}/activate` without a body.

`PUT /api/profiles/{profile_id}` requires the name and all six route fields, using `null` for blank route values. `GET /api/profiles` returns an array of profiles.

`GET /api/settings` returns only the active profile's six route fields. `PUT /api/settings` requires those same six fields, without a name:

```json
{
  "home": "Home",
  "work": "Office",
  "to_work_distance_miles": 18.5,
  "to_work_target_minutes": 25,
  "to_home_distance_miles": null,
  "to_home_target_minutes": null
}
```

Activating or editing a profile affects future trips. Existing and running trips retain their saved profile and route details.

## Statistics

Example request:

```text
/api/stats?direction=all&period=month&profile=active
```

| Parameter | Accepted values | API default |
| --- | --- | --- |
| `direction` | `all`, `to_work`, `to_home` | `all` |
| `period` | `week`, `month`, `6months`, `all` | `all` |
| `profile` | `active`, `unassigned`, a profile ID, `all` | `all` |

The web UI initially selects month and active profile. Unknown profile IDs return 404.

The response includes `summary`, `by_weekday`, `by_hour`, `route`, `totals`, date range, timezone, excluded timeout count, and profile options. Empty selections have `summary: null`.

The `excluded_timed_out` count covers the selected profile across all periods and both directions. Statistics also omit trips with zero or negative moving time.

Profile filtering applies to the entire statistics response. Summary, charts, and route comparisons use the selected time window and direction. The week/month/year `totals` use their own calendar periods and both directions within the selected profile. See [Using the app](usage.md#statistics) for the calculations.

## Export and errors

`GET /api/export.csv` downloads all trips, including unfinished and unassigned ones. It includes IDs, direction, timestamps, elapsed time, stop data, rating, notes, timeout flag, distance, target time, and profile ID.

Export timestamps are UTC. The origin and destination fields and profile definitions are available through JSON endpoints and database backups. CSV omits those location fields and profile definitions.

| Status | Meaning |
| --- | --- |
| 400 | A trip rule failed, such as overlapping stops |
| 404 | The requested trip or profile does not exist |
| 409 | Trip state prevents the action |
| 422 | A request field has an invalid value or a required field is missing |

Errors return a JSON `detail` field. Business errors use a message string. Validation errors use a list with `loc`, `msg`, and `type`.

For complete iPhone examples, see [Shortcuts](shortcuts.md).
