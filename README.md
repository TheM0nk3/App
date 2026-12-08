# My Cloud ☁️

A full-stack Nextcloud client for your own devices. Real backend, real frontend,
installable on your tablet like a native app.

## Features

**Files**
- Browse with breadcrumbs, list **and** grid view (with image thumbnails)
- Full-text **search** across the whole `DB` folder
- Create, view and edit text files (`.txt`, `.md`, code files, …) in the built-in editor
- Upload via button **or drag & drop**, download anything
- Image viewer, PDF viewer, built-in text editor
- Download any folder as a **ZIP**
- Rename, move (with folder picker), delete with confirmation
- **Multi-select** (checkboxes, Ctrl+A) with batch move/delete
- Sort by name / size, public **share links** (via Nextcloud OCS)

**Trash** — view, restore, or permanently delete items from the Nextcloud trashbin

**Settings** — account info, storage quota bar, light/dark theme

**Everywhere**
- Installable **PWA** on tablet and phone (home-screen icon, full-screen, offline shell)
- Touch-first mobile-app UI: bottom navigation, floating action button with speed
  dial, bottom sheets, category chips (Images / Text / Media / Other)
- Dark black × dark purple Material-style design, keyboard shortcuts on desktop
  (Delete, F2, Ctrl+A, Esc)

## Architecture

```
backend/            FastAPI (Python) backend
  main.py           JSON API, serves the frontend
  webdav.py         Nextcloud WebDAV client (files + trashbin, search, zip)
  ocs.py            Nextcloud OCS client (user info, share links)
  sessions.py       Token sessions — passwords live in memory only, 12h expiry
frontend/           Vanilla-JS single-page app (ES modules, no framework)
  js/               app.js (router/auth) · files.js · viewers.js · trash.js · settings.js · ui.js · api.js
  css/styles.css    Dark black × dark purple Material design system
  manifest.webmanifest, sw.js, icons/     PWA install + offline app shell
tests/              21 API tests against a mock WebDAV/OCS server
run.py              Entry point (uvicorn, port 8000)
start.bat / start.sh  One-click start
Dockerfile, docker-compose.yml          Container deployment
.github/workflows/tests.yml             CI: runs pytest on every push
```

## Run it

Requires Python 3.10+.

- **Windows:** double-click `start.bat`
- **Linux/Mac:** `./start.sh`
- **Docker:** `docker compose up -d`

Open `http://localhost:8000` on the laptop, or `http://<laptop-ip>:8000` on the
tablet (same network / Tailscale). On the tablet: browser menu → **Add to Home
screen** to install it as an app.

Sign in with your Nextcloud username and password. Server address defaults to
`http://100.120.132.17:8080`.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/login` | Authenticate, get session token |
| GET | `/api/me` | Display name, server, storage quota |
| POST | `/api/list` | List a folder |
| GET/PUT | `/api/upload?path=` | Download / upload a file |
| GET | `/api/search?term=` | Recursive name search |
| GET | `/api/zip?path=` | Download a folder as ZIP |
| POST | `/api/mkdir` `/api/rename` `/api/move` `/api/delete` | Item operations |
| GET | `/api/trash` | List trash |
| POST | `/api/trash/restore` `/api/trash/delete` `/api/trash/purge` | Trash operations |
| POST | `/api/share` | Create a public link |

## Security

Session tokens only; passwords never touch disk and expire after 12 hours.
Designed for your private Tailscale network — do not expose it to the open internet.

## Development

```
pip install -r requirements.txt -r requirements-dev.txt
pytest
```

CI runs the test suite on every push (GitHub Actions).

