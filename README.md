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

You need SSH access and Docker Compose on the server. Replace `USER` and `SERVER_IP` in the commands below. Connect WireGuard first if you are away from home.

### Copy the source files

In ZimaOS Files, create a source folder such as `/DATA/AppData/commute-tracker-src` and drag in `app/`, `static/`, `Dockerfile`, `.dockerignore`, `requirements.txt`, `docker-compose.yml`, and `docker-compose.zimaos.yml`. You can also run these commands from the project folder on your computer:

```bash
ssh USER@SERVER_IP "mkdir -p /DATA/AppData/commute-tracker-src"
scp -r app static Dockerfile .dockerignore requirements.txt docker-compose.yml docker-compose.zimaos.yml USER@SERVER_IP:/DATA/AppData/commute-tracker-src/
```

### Build the local image

SSH into the server and change to the folder where you uploaded the `Dockerfile`. The app's Compose files expect the local image tag `commute-tracker:latest`.

```bash
ssh USER@SERVER_IP
cd /DATA/AppData/commute-tracker-src
sudo docker build -t commute-tracker:latest . &&
  sudo docker image inspect commute-tracker:latest --format '{{.Id}}'
```

Continue once the build succeeds and the inspect command prints a `sha256:` image ID.

### Install from the terminal

For a local-image install, set `TZ` in `docker-compose.yml`, then start the app from the same source folder over SSH:

```bash
sudo docker compose -f docker-compose.yml up -d --no-build --pull never commute-tracker
```

### Optional ZimaOS Home Screen install

Use this route for a first-time install if your ZimaOS dashboard can install from a local image. In `docker-compose.zimaos.yml`, set the `icon` URL to `http://SERVER_IP:8099/static/icon.png` and check `TZ` and the port. Select **+ → Install a customized app → Import**, then paste the file. If the dashboard reports a registry pull error for `commute-tracker`, use the terminal install above.

Both methods use the same container name and data folder. Open `http://SERVER_IP:8099` or use the ZimaOS Home Screen tile if available. On iPhone, use **Share → Add to Home Screen** for quick access.

---

## Update the server after changing code

Upload the updated source, back up the database, and build `commute-tracker:latest`. Then apply the update from the app's **Settings** in ZimaOS or recreate the container over SSH.

Drag the updated `app/`, `static/`, `Dockerfile`, `.dockerignore`, and `requirements.txt` into your server's source folder, or copy them with `scp` as above. Copy updated Compose files only if you intend to change them. Carry over any custom settings.

SSH into the server and change to your source folder:

```bash
ssh USER@SERVER_IP
cd /DATA/AppData/commute-tracker-src
sudo docker exec commute-tracker python -m app.backup
sudo docker build -t commute-tracker:latest . &&
  sudo docker image inspect commute-tracker:latest --format '{{.Id}}'
```

### Update an app installed from the ZimaOS Home Screen

Once the backup and build succeed, open **Commute Tracker → Settings** from the ZimaOS Home Screen and apply the update there. Keep the image set to `commute-tracker:latest`. When ZimaOS finishes rebuilding the app, open the tile and refresh the page.

#### SSH fallback for a registry pull or rebuild error

Look up the project name and Compose file of the installed app:

```bash
sudo docker inspect commute-tracker --format 'project={{index .Config.Labels "com.docker.compose.project"}} service={{index .Config.Labels "com.docker.compose.service"}} files={{index .Config.Labels "com.docker.compose.project.config_files"}}'
```

Replace `PROJECT_NAME` with the value after `project=`. From `files=`, use the installed `docker-compose.yml` under `/var/lib/casaos/apps/` to keep the app's configured port, data mount, and environment. The service should be `commute-tracker` and its `image:` should be `commute-tracker:latest`. If the image name includes a registry prefix, change that service's `image:` in the installed YAML to `commute-tracker:latest` before running the command.

```bash
sudo docker compose -p PROJECT_NAME -f "/PATH/TO/INSTALLED/docker-compose.yml" \
  up -d --force-recreate --no-build --pull never commute-tracker
```

This recreates the container using the local image. If you see a container-name conflict, check the project and file reported by `docker inspect`.

### Update an app installed from the terminal

After backing up and building the image, run this from the same source folder you used to install it:

```bash
sudo docker compose -f docker-compose.yml up -d --force-recreate --no-build --pull never commute-tracker
```

### Check the update

```bash
sudo docker ps --filter 'name=^/commute-tracker$'
sudo docker logs --tail=50 commute-tracker
curl -sS -o /dev/null -w 'Profiles API: %{http_code}\n' http://127.0.0.1:8099/api/profiles
```

Once the app starts, the Profiles API should return `200`. Use your configured port if it differs from `8099`. Then refresh the app in your browser or open it from the ZimaOS Home Screen. The database upgrades on startup and stays in the existing data mount (`/DATA/AppData/commute-tracker/data` by default).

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

On **Track**, tap the gear to open **Commute profiles**. Select a profile to edit its home and work locations, distances in miles, and no-traffic targets in minutes. Use **New profile** when your route changes and **Make active** to use that profile for future trips. Only the profile name is required.

New trips copy the active profile ID and its defaults for the selected direction. This includes CarPlay starts and trips added by hand. A profile switch leaves running trips and saved trip details as they were. To edit the four route values on an existing trip, open it under **Recent commutes** and expand **Route details**.

An upgrade copies your existing route settings into an active **Default commute** profile. Existing trips are **Unassigned** until you assign them. The database and its backups hold all profiles and trips, and the CSV includes distance, target time, and profile ID.

### Assign profiles to older commutes

Find the destination profile's ID in Settings. For example, to assign unassigned finished trips from before March 1, 2026 to profile 1, back up and preview on ZimaOS:

```bash
sudo docker exec commute-tracker python -m app.backup
sudo docker exec commute-tracker python -m app.backfill_routes --profile 1 --before 2026-03-01
```

Repeat the preview command with `--apply` to write the assignments. Use `--since YYYY-MM-DD` for an inclusive start date, `--before YYYY-MM-DD` for an exclusive end date, or `--id ID` for one commute using its CSV ID. Dates use the app's timezone. Assigning profiles updates only the profile ID.

### Fill route details on older commutes

Run `python -m app.backfill_routes` without `--profile` to preview filling blank route fields. It uses each trip's profile defaults, or the active profile's defaults for unassigned trips. The same date and ID filters work here. Add `--apply` to write the changes or `--overwrite` to replace existing fields with configured defaults.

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
- **Stats:** filter by time, direction, and profile. The profile filter starts on the active profile and applies to summaries, charts, and calendar totals. Select **All profiles** and **All** time for the full history, including unassigned trips.
- **Time vs. target:** compare moving time against the target saved on each trip. At most 5 min over includes trips that beat their target. Route miles adds the saved distances for the selected trips with a distance.
- **Security:** there is no login. Do not forward port 8099 on your router.

## API

### Open a commute from an iPhone shortcut

After **Get Contents of URL** sends `POST /api/commutes/end`, add **Get Dictionary Value** and get `id` from that response. Add a **URL** action with `https://your-website.com/?commute=` followed by the dictionary value variable, then **Open URLs**. Use your actual website address.

The page opens that finished commute's edit dialog with its existing notes and rating. Save to update that trip. The link works for older commutes too, even outside the first page of Recent commutes. A missing or unfinished commute shows an error. The page removes the parameter after reading it, so refreshing or switching tabs does not reopen the dialog.

Keep a network connection until notes are saved. If the shortcut turns on Airplane Mode, enable Wi-Fi and connect to a network that can reach the app.

### Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/status` | Running commute (or `null`); also applies the timeout |
| POST | `/api/commutes/start` | `{"direction": "to_work" \| "to_home"}` |
| POST | `/api/commutes/end` | End the running commute |
| GET | `/api/commutes/{id}` | Read a finished commute, including stops; 404 if missing, 409 if still running |
| POST | `/api/commutes` | Add a finished one: `direction`, `started_at`, `ended_at`, optional `rating`, `notes`, `stops` |
| PATCH | `/api/commutes/{id}` | Change fields, including `origin`, `destination`, `distance_miles`, and `target_minutes`. Send `null` to clear a route field. `stops` replaces all stops. |
| GET | `/api/commutes?limit=10&offset=0` | One page, newest first: `{items, total}` |
| DELETE | `/api/commutes/{id}` | Delete a commute |
| GET | `/api/stats?direction=all&period=month&profile=active` | Stats. `period` accepts `week`, `month`, `6months`, or `all`. `profile` accepts `active`, `unassigned`, a profile ID, or `all` (the API default). |
| GET | `/api/settings` | Read the active profile's route defaults |
| PUT | `/api/settings` | Replace the active profile's route defaults. Send `home`, `work`, `to_work_distance_miles`, `to_work_target_minutes`, `to_home_distance_miles`, and `to_home_target_minutes`. Use `null` for any blank field. |
| GET | `/api/profiles` | List profiles and their active status |
| POST | `/api/profiles` | Create a profile. Send `name` and the six route fields from `/api/settings`. |
| PUT | `/api/profiles/{profile_id}` | Update the profile's name and route defaults |
| POST | `/api/profiles/{profile_id}/activate` | Use this profile for new commutes |
| GET | `/api/export.csv` | Download all data |

API clients can call `GET /api/status` before fetching history or stats to apply the timeout. The Docker health check uses `GET /api/health`, which returns 204 without changing data.
