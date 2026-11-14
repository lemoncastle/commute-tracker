# Commute Tracker

A small self-hosted web app. Tap **Start commute** when you leave and tap again when you arrive. Rate it, add notes and stops, and see your averages.

Python (FastAPI) + SQLite + plain HTML/CSS/JS, in one Docker container. No login: it is meant to be reached only through your WireGuard VPN.

```
app/        Python backend (main.py = routes, service.py = rules, stats.py, database.py, backup.py)
static/     the web page (index.html, style.css, JavaScript modules, icons)
Dockerfile, requirements.txt
docker-compose.yml          build and run from a terminal
docker-compose.zimaos.yml   import into ZimaOS (gives a home screen icon)
docker-compose.dev.yml      optional: develop inside Docker
```

---

## Run locally

Run these commands from the project folder. Choose Python or Docker.

### Python

Requires Python 3.10 or newer. Create the virtual environment and install dependencies once:

**Windows (PowerShell)**

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Then start the app with:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

**Linux / macOS**

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

Then start the app with:

```bash
.venv/bin/python -m uvicorn app.main:app --reload
```

Open [localhost:8000](http://localhost:8000). Press **Ctrl+C** to stop. Next time, run just the start command.

Data is saved in `data/commutes.db`. Python changes reload automatically; refresh the browser after changing HTML, CSS, or JavaScript. The default timezone is `America/Los_Angeles`; set `TZ` before starting if you use another timezone.

To test on your phone, add `--host 0.0.0.0` to the start command. On the same network, open `http://YOUR_COMPUTER_IP:8000`.

### Docker

With Docker and Docker Compose installed and running:

```bash
docker compose -f docker-compose.dev.yml up --build
```

Open [localhost:8000](http://localhost:8000). Data is saved in `data/commutes.db`, and code changes reload as above. Press **Ctrl+C** to stop.

---

## Deploy to your server

These steps use Docker Compose on ZimaOS and store data under `/DATA/AppData`. You need SSH access and Docker Compose on the server. Replace `USER` and `SERVER_IP` in the commands below. Connect WireGuard first if you are away from home.

### 1. Copy the app from your computer

Run from the project folder in PowerShell or a Linux/macOS terminal:

```bash
ssh USER@SERVER_IP "mkdir -p /DATA/AppData/commute-tracker-src"
scp -r app static Dockerfile requirements.txt docker-compose.yml docker-compose.zimaos.yml USER@SERVER_IP:/DATA/AppData/commute-tracker-src/
```

### 2. Build and start it on the server

```bash
ssh USER@SERVER_IP
cd /DATA/AppData/commute-tracker-src
sudo docker compose up -d --build
```

If needed, edit `TZ` in `docker-compose.yml` before starting.

Open `http://SERVER_IP:8099`. The app runs in the background and restarts with the server. On iPhone, use **Share → Add to Home Screen** for quick access.

To check whether it started, run on the server:

```bash
sudo docker compose ps
sudo docker compose logs --tail=50
```

### Optional: install through the ZimaOS home screen

For ZimaOS home-screen integration, use this route **instead of** the `up -d --build` command above:

1. In `/DATA/AppData/commute-tracker-src` on the server, run `sudo docker compose build`.
2. In `docker-compose.zimaos.yml`, change the `icon` URL to `http://SERVER_IP:8099/static/icon.png` using your actual server IP. Check `TZ` too.
3. In ZimaOS, select **+ → Install a customized app → import**, paste the contents of that file, and install.

If you already started the terminal deployment, run `sudo docker compose down` from the server's source folder before importing. Both routes use the same container name and saved data folder.

---

## Update the server after changing code

**On your computer**, run the copy command again from the project folder:

```bash
scp -r app static Dockerfile requirements.txt docker-compose.yml docker-compose.zimaos.yml USER@SERVER_IP:/DATA/AppData/commute-tracker-src/
```

This replaces the server's Compose files too. Keep any custom timezone, port, or icon settings in the files you copy.

**Connect to the server**, then back up the running app, rebuild, and recreate it:

```bash
ssh USER@SERVER_IP
cd /DATA/AppData/commute-tracker-src
sudo docker exec commute-tracker python -m app.backup
sudo docker compose up -d --build
```

If you installed through ZimaOS, replace the last command with:

```bash
sudo docker compose build
sudo docker compose -f docker-compose.zimaos.yml up -d --force-recreate
```

Refresh the browser after updating. Restarting the old container alone does not load new code. Your saved commutes stay in `/DATA/AppData/commute-tracker/data`; the database upgrades itself on startup.

---

## Your data and backups

Everything is in one file: `/DATA/AppData/commute-tracker/data/commutes.db`.

Make a safe backup at any time, even while the app is running:

```bash
sudo docker exec commute-tracker python -m app.backup
```

It writes `data/backups/commutes-YYYY-MM-DD.db`. Copy that folder to another device now and then; a backup on the same drive does not protect you from a dead drive. You can also download everything as CSV from the bottom of the Stats tab.

---

## Settings

On the **Track** screen, tap the gear button to open **Settings** and enter a home and work name or address. Set the distance in miles and the no-traffic target time in minutes for each direction. All fields are optional.

Every new commute copies the defaults for its direction, including trips started by CarPlay and trips added by hand. Changing the defaults affects future commutes. To edit the four values on an existing commute, open it under **Recent commutes** and expand **Route details**. Changing a saved trip's direction leaves its route details as entered. Older commutes start with blank route fields.

The CSV includes distance and target time. Home and work names or addresses are saved in the database and its backups.

### Fill route details on older commutes

After updating the app and saving route defaults, back up the database and preview the one-time update on ZimaOS:

```bash
sudo docker exec commute-tracker python -m app.backup
sudo docker exec commute-tracker python -m app.backfill_routes
```

If the preview looks right, repeat the backfill command with `--apply`. By default it only fills blank fields on finished commutes, using the saved defaults for their direction. Use `--before YYYY-MM-DD` to limit it to departures before that date in the app's timezone, or `--id ID` to target a single commute using the ID in the CSV. Use `--overwrite` if you want configured defaults to replace existing values on the selected trips. Use the same filters on the preview and apply commands.

Locally, run `python -m app.backfill_routes` from the project folder. Add `--db PATH` to work on a specific database file.

Set deployment options under `environment:` in the compose file.

| Variable | Default | Meaning |
| --- | --- | --- |
| `TZ` | `America/Los_Angeles` | Your timezone. Decides which weekday and hour a commute counts in. |
| `COMMUTE_TIMEOUT_HOURS` | `4` | A commute left running this long is closed automatically. |
| `DB_PATH` | `/data/commutes.db` | Database location inside the container. |

## How it behaves

- **Direction:** before 12:00 it selects To work, after 12:00 To home.
- **Timeout:** an unfinished commute is closed at start + 4 hours, marked **Timed out**, and left out of stats until you set or confirm its arrival time. The app checks when it opens and while the Track timer is running.
- **Edit:** tap a recent commute to change times, direction, stops, rating or notes, or delete it. **Add commute** records one by hand.
- **Stops:** in the edit screen, add stops with a stopped and continued time. Stats use moving time (total minus stops); the list shows the full time.
- **Stats:** filter by week (last 7 days), month (last 30), 6 months, or all, and by direction.
- **Time vs. target:** compare moving time against the target saved on each trip. At most 5 min over includes trips that beat their target. Route miles adds the saved distances for the selected trips with a distance.
- **Security:** there is no login. Do not forward port 8099 on your router.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/status` | Running commute (or `null`); also applies the timeout |
| POST | `/api/commutes/start` | `{"direction": "to_work" \| "to_home"}` |
| POST | `/api/commutes/end` | End the running commute |
| POST | `/api/commutes` | Add a finished one: `direction`, `started_at`, `ended_at`, optional `rating`, `notes`, `stops` |
| PATCH | `/api/commutes/{id}` | Change fields, including `origin`, `destination`, `distance_miles`, and `target_minutes`. Send `null` to clear a route field. `stops` replaces all stops. |
| GET | `/api/commutes?limit=10&offset=0` | One page, newest first: `{items, total}` |
| DELETE | `/api/commutes/{id}` | Delete a commute |
| GET | `/api/stats?direction=all&period=month` | Stats (`period`: `week`, `month`, `6months`, `all`) |
| GET | `/api/settings` | Read route defaults |
| PUT | `/api/settings` | Replace the route defaults. Send `home`, `work`, `to_work_distance_miles`, `to_work_target_minutes`, `to_home_distance_miles`, and `to_home_target_minutes`. Use `null` for any blank field. |
| GET | `/api/export.csv` | Download all data |

API clients can call `GET /api/status` before fetching history or stats to apply the timeout. The Docker health check uses `GET /api/health`, which returns 204 without changing data.
