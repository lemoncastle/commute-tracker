# Commute Tracker

A small self-hosted web app. Tap **Start commute** when you leave and tap again when you arrive. Rate it, add notes and stops, and see your averages.

Python (FastAPI) + SQLite + plain HTML/CSS/JS, in one Docker container. No login: it is meant to be reached only through your WireGuard VPN.

```
app/        Python backend (main.py = routes, service.py = rules, stats.py, database.py, backup.py)
static/     the web page (index.html, style.css, app.js, icons)
Dockerfile, requirements.txt
docker-compose.yml          build and run from a terminal
docker-compose.zimaos.yml   import into ZimaOS (gives a home screen icon)
docker-compose.dev.yml      optional: develop inside Docker
```

---

## 1. Run it on your computer (development)

Needs Python 3.10 or newer. Open a terminal in the project folder.

**Windows (PowerShell)**

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:TZ = "America/Los_Angeles"
uvicorn app.main:app --reload
```

If PowerShell refuses to run `Activate.ps1`, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once and try again.

**Linux**

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export TZ=America/Los_Angeles
uvicorn app.main:app --reload
```

Open http://localhost:8000. The database is created in `data/commutes.db`. Python changes reload automatically; for HTML, CSS or JS just refresh the page.

To try it on your iPhone while developing, add `--host 0.0.0.0` to the `uvicorn` command and open `http://<your-computer-ip>:8000`.

*Prefer Docker?* With Docker Desktop (Windows) or Docker (Linux): `docker compose -f docker-compose.dev.yml up --build`.

---

## 2. Install on ZimaOS (first time)

You need SSH enabled on ZimaOS. Replace `USER` and `SERVER_IP` with your ZimaOS username and its IP address. Connect WireGuard first if you are away from home.

**Step 1: copy the project to the server.** Run this in the project folder on your computer (PowerShell or Linux terminal, same command):

```bash
ssh USER@SERVER_IP "mkdir -p /DATA/AppData/commute-tracker-src"
scp -r app static Dockerfile requirements.txt docker-compose.yml docker-compose.zimaos.yml USER@SERVER_IP:/DATA/AppData/commute-tracker-src/
```

(You can also drag the files into that folder with the ZimaOS Files app.)

**Step 2: build the image on the server.**

```bash
ssh USER@SERVER_IP
cd /DATA/AppData/commute-tracker-src
sudo docker compose build
```

**Step 3: add it to ZimaOS.**

1. Edit `docker-compose.zimaos.yml` (`nano docker-compose.zimaos.yml`): replace `YOUR_SERVER_IP` with the server's IP and check `TZ`.
2. On the ZimaOS home screen click **+**, then **Install a customized app**, then the import icon at the top right.
3. Paste the contents of `docker-compose.zimaos.yml` and click **Install**.

The app appears on the home screen as **Commute Tracker**. Open `http://SERVER_IP:8099` (it is on port 8099) and, on your iPhone, use Share, then **Add to Home Screen**.

> ZimaOS 1.7 and newer only shows apps on the home screen when they were installed through the **+** button. A container started with a plain `docker compose up` works but has no icon.

**If the install says it cannot pull `commute-tracker`**, start it from the terminal instead; it will show under **My Apps**:

```bash
sudo docker run -d --name commute-tracker --restart unless-stopped \
  -p 8099:8000 -e TZ=America/Los_Angeles -e COMMUTE_TIMEOUT_HOURS=4 \
  -v /DATA/AppData/commute-tracker/data:/data commute-tracker:latest
```

---

## 3. Update after changing the code

1. Copy the changed files over (same `scp` command as Step 1) and rebuild:

   ```bash
   ssh USER@SERVER_IP
   cd /DATA/AppData/commute-tracker-src
   sudo docker compose build
   ```

2. Recreate the container so it uses the new image:

   ```bash
   sudo docker compose -f docker-compose.zimaos.yml up -d
   ```

   A plain `docker restart` is **not** enough: it keeps running the old image.

If the home screen icon disappears after this, uninstall the app from ZimaOS and import `docker-compose.zimaos.yml` again (Step 3). Your data is kept either way, because it lives outside the container.

Before big updates, make a backup (below). The database upgrades itself on startup.

---

## 4. Your data and backups

Everything is in one file: `/DATA/AppData/commute-tracker/data/commutes.db`.

Make a safe backup at any time, even while the app is running:

```bash
sudo docker exec commute-tracker python -m app.backup
```

It writes `data/backups/commutes-YYYY-MM-DD.db`. Copy that folder to another device now and then; a backup on the same drive does not protect you from a dead drive. You can also download everything as CSV from the bottom of the Stats tab.

---

## Settings

Set these under `environment:` in the compose file.

| Variable | Default | Meaning |
| --- | --- | --- |
| `TZ` | `America/Los_Angeles` | Your timezone. Decides which weekday and hour a commute counts in. |
| `COMMUTE_TIMEOUT_HOURS` | `4` | A commute left running this long is closed automatically. |
| `DB_PATH` | `/data/commutes.db` | Database location inside the container. |

## How it behaves

- **Direction:** before 12:00 it selects To work, after 12:00 To home.
- **Timeout:** an unfinished commute is closed at start + 4 hours, marked **Timed out**, and left out of stats until you fix its end time. This is checked when you open the app, not in the background.
- **Edit:** tap a recent commute to change times, direction, stops, rating or notes, or delete it. **Add commute** records one by hand.
- **Stops:** in the edit screen, add stops with a stopped and continued time. Stats use moving time (total minus stops); the list shows the full time.
- **Stats:** filter by week (last 7 days), month (last 30), 6 months, or all, and by direction.
- **Security:** there is no login. Do not forward port 8099 on your router.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/status` | Running commute (or `null`); also applies the timeout |
| POST | `/api/commutes/start` | `{"direction": "to_work" \| "to_home"}` |
| POST | `/api/commutes/end` | End the running commute |
| POST | `/api/commutes` | Add a finished one: `direction`, `started_at`, `ended_at`, optional `rating`, `notes`, `stops` |
| PATCH | `/api/commutes/{id}` | Change fields; `stops` replaces all stops |
| GET | `/api/commutes?limit=10&offset=0` | One page, newest first: `{items, total}` |
| DELETE | `/api/commutes/{id}` | Delete a commute |
| GET | `/api/stats?direction=all&period=month` | Stats (`period`: `week`, `month`, `6months`, `all`) |
| GET | `/api/export.csv` | Download all data |