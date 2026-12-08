# My Cloud ☁️

A full-stack web app for your Nextcloud `DB` folder — with a proper backend and a
proper frontend. Runs on your laptop, and installs to your tablet's home screen
like a native app.

## What it does

- Browse folders with breadcrumb navigation
- Create, view, and edit text files (`.txt`, `.md`, and other text formats)
- Upload and download files of any type
- Create folders, rename, move (with a folder picker), and delete with confirmation
- Dark mode, loading spinners, toasts, and a touch-first layout

## Project layout

```
backend/            FastAPI backend
  main.py           JSON API + serves the frontend
  webdav.py         Nextcloud WebDAV client (service layer)
  sessions.py       Token sessions (passwords stay in memory only)
frontend/           The web app
  index.html        App shell
  css/styles.css    Tablet-first responsive styles (dark mode included)
  js/app.js         App logic (views, navigation, actions)
  js/api.js         API client
  js/ui.js          Modals, toasts, helpers
  manifest.webmanifest + sw.js + icons/   PWA (installable on tablet/phone)
tests/              API tests (mock WebDAV server, no real cloud needed)
run.py              Entry point
start.bat / start.sh  One-click start scripts
```

## Run it

Requires Python 3.10+.

**Windows (laptop):** double-click `start.bat` (or run it in a terminal).

**Linux / Mac:** `./start.sh`

Then open:

- Same machine: `http://localhost:8000`
- Tablet (same network / Tailscale): `http://<laptop-ip>:8000`

**Install as an app on the tablet:** open the page in Chrome, then
menu → *Add to Home screen / Install app*. It then opens full-screen with its
own icon, just like a native app.

Sign in with your Nextcloud username and password. The server address defaults
to `http://100.120.132.17:8080` — change it on the login screen if it moves.

## Architecture notes

- **Backend**: FastAPI (Python). All Nextcloud communication happens server-side
  via WebDAV (`backend/webdav.py`), so the browser never talks to Nextcloud
  directly and there are no CORS issues.
- **Auth**: `POST /api/login` verifies credentials against Nextcloud and returns
  a random session token. The browser sends that token (`Authorization: Bearer`);
  passwords are never stored on disk and expire from memory after 12 hours.
- **Frontend**: dependency-free JavaScript ES modules + a service worker that
  caches the app shell for fast/offline startup (data always comes live from the API).
- **Security**: built for your private Tailscale network. Don't expose it to the
  open internet as-is.

## Development

Run the test suite (uses a mock WebDAV server — no real cloud touched):

```
pip install -r requirements.txt -r requirements-dev.txt
pytest
```
