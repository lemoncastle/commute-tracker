# Deployment

[README](../README.md) · [Using the app](usage.md) · [API](api.md)

Commute Tracker runs as one FastAPI process with a SQLite database. Use it on your private network or over a VPN such as WireGuard. It has no login, so keep the app's port private.

## Run locally

### Docker

Requires Docker and Docker Compose. From the project folder, run:

```bash
docker compose -f docker-compose.dev.yml up --build
```

Open [localhost:8000](http://localhost:8000). Python changes reload automatically. Refresh the browser for changes to HTML, CSS, and JavaScript. Data is stored in the project's `data/` folder.

### Python

Requires Python 3.10 or newer.

On Windows with PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

On Linux or macOS:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn app.main:app --reload
```

Open [localhost:8000](http://localhost:8000). Press Ctrl+C to stop. On later runs, use only the final command.

To reach the local app from your phone, add `--host 0.0.0.0` to the uvicorn command and open `http://YOUR_COMPUTER_IP:8000` on the same network.

## First server installation

You need Docker, Docker Compose, and SSH access. Replace `USER` and `SERVER_IP` with your server details.

### Copy the source

Drag these into a server source folder, such as `/DATA/AppData/commute-tracker-src`:

- `app/` and `static/`
- `Dockerfile`, `.dockerignore`, and `requirements.txt`
- `docker-compose.yml` and `docker-compose.zimaos.yml`

Alternatively, from the project folder on your computer:

```bash
ssh USER@SERVER_IP "mkdir -p /DATA/AppData/commute-tracker-src"
scp -r app static Dockerfile .dockerignore requirements.txt docker-compose.yml docker-compose.zimaos.yml USER@SERVER_IP:/DATA/AppData/commute-tracker-src/
```

### Build the local image

SSH into the server and change to the folder containing the uploaded Dockerfile:

```bash
ssh USER@SERVER_IP
cd /DATA/AppData/commute-tracker-src
sudo docker build -t commute-tracker:latest . &&
  sudo docker image inspect commute-tracker:latest --format '{{.Id}}'
```

Continue when the build succeeds and the final command prints a `sha256:` image ID. Both supplied production Compose files use `commute-tracker:latest`.

### Install through ZimaOS

Set the icon URL in `docker-compose.zimaos.yml` to `http://SERVER_IP:8099/static/icon.png`. Check the timezone, port, and host data folder.

In ZimaOS, select **+ → Install a customized app → Import** and import that Compose file. Use this method if your ZimaOS installation supports local images. If the installer attempts a registry pull for `commute-tracker`, use the terminal method below.

### Install from SSH

Check `TZ`, the port, and the host data folder in `docker-compose.yml`. From your source folder:

```bash
sudo docker compose -f docker-compose.yml up -d --no-build --pull never commute-tracker
```

Choose one installation method. Both use the container name `commute-tracker`.

If you switch an existing terminal installation to the ZimaOS import method, back up first and run `sudo docker compose -f docker-compose.yml down` from its original source folder before importing. Keep the same host data mount.

Open `http://SERVER_IP:8099`, or the ZimaOS tile if available. On iPhone, use **Share → Add to Home Screen** for quick access.

The supplied production configurations run in the background and use `restart: unless-stopped`, so Docker restarts the app after a server reboot unless you explicitly stopped it.

## Update an existing installation

Upload the updated `app/`, `static/`, `Dockerfile`, `.dockerignore`, and `requirements.txt` into the same source folder. Carry over custom settings when replacing Compose files.

From that folder over SSH, back up and rebuild:

```bash
sudo docker exec commute-tracker python -m app.backup
sudo docker build -t commute-tracker:latest . &&
  sudo docker image inspect commute-tracker:latest --format '{{.Id}}'
```

Continue after the backup and build succeed.

## Data and backups

| Environment | Database location |
| --- | --- |
| Local Python, default | `data/commutes.db`, relative to the working directory |
| Inside the supplied Docker image | `/data/commutes.db` |
| Server host, supplied production Compose files | `/DATA/AppData/commute-tracker/data/commutes.db` |
| Local development Compose | `data/commutes.db` in the project folder |

Docker maps the host data folder to `/data` in the container. The database contains profiles, trips, stops, notes, and saved location details.

Create a consistent backup while the app is running:

```bash
sudo docker exec commute-tracker python -m app.backup
```

For local Python, run `python -m app.backup` from the project folder with the same `DB_PATH` used by the app.

Backups go into `backups/` beside the database and are named `commutes-YYYY-MM-DD.db`. A successful second backup on the same day replaces that day's copy. With the default server mount, the host backup folder is `/DATA/AppData/commute-tracker/data/backups/`.

Copy backups to another device periodically. Before uninstalling a ZimaOS app, keep a verified backup outside its AppData folder and preserve the original data folder for reinstallation.

CSV export is available from Stats. A database backup includes the complete stored state.

## Configuration

Set these under `environment:` in Compose, or as environment variables before starting Python.

| Variable | Default | Purpose |
| --- | --- | --- |
| `TZ` | `America/Los_Angeles` | Timezone for weekdays, departure hours, and calendar totals |
| `COMMUTE_TIMEOUT_HOURS` | `4` | Age at which a running commute can be closed as timed out |
| `DB_PATH` | `/data/commutes.db` in Docker; `data/commutes.db` in Python | Database path |

Route defaults and the active commute profile are configured in the app. See [Using the app](usage.md#commute-profiles).
