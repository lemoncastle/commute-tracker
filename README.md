# Commute Tracker

A small, self-hosted commute tracker. Start and end trips with one tap or using a shortcut, then review your travel times against your defined targets.

### Tech Stack

- Python FastAPI
- SQLite
- plain HTML/CSS/JavaScript
- Docker

Designed for personal use on a private network or locally through a VPN such as WireGuard. This app has no authentication.

## Screenshots

| Track · Light mode | Stats · Dark mode |
| --- | --- |
| ![Track screen in light mode](docs/images/home_light.jpeg) | ![Statistics screen in dark mode](docs/images/stats_dark.jpeg) |

## Features

- One-tap tracking, manual entry, and editable trip history.
- Stops, moving time, ratings, and notes.
- Commute profiles with separate home/work locations, distances, and target times.
- Statistics by weekday, departure hour, direction, and profile.
- Time vs. target comparisons and route mileage totals.
- Automatic timeout for unfinished trips.
- CSV export, SQLite backups, and iPhone Shortcuts integration.

## Try it locally

With Docker and Docker Compose installed, run this from the project folder:

```bash
docker compose -f docker-compose.dev.yml up --build
```

Open [localhost:8000](http://localhost:8000). Local data is saved in `data/commutes.db`. Press Ctrl+C to stop.

## Documentation

- [Deployment](docs/deployment.md) — local setup, server installation, ZimaOS updates, configuration, and backups.
- [Using the app](docs/usage.md) — tracking, editing, profiles, timeouts, and statistics.
- [API reference](docs/api.md) — requests, responses, field limits, and errors.
- [iPhone Shortcuts](docs/shortcuts.md) — start from CarPlay, end a commute, and open its edit screen.


## Notes
The core features of the app were developed by hand but was later switched to be AI assisted with claude (free)
- Features include profiles, light/darkmode, Settings (route details), and backfilling scripts
- AI assisted in writing `/docs` sorry if it's hallucinated. 