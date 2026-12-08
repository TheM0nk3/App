# My Cloud — Nextcloud web app

A small web app for your Nextcloud `DB` folder. It replaces the Python terminal
script: browse folders, create/open/edit text files, upload, create folders,
rename, move, and delete — from any browser on your laptop or tablet.

## Requirements

- Python 3.8+ (no extra packages needed)
- A device on the same network / Tailscale as the Nextcloud server

## Run it

On the laptop (or any always-on machine):

```
python app.py
```

Then open in a browser:

- On the same machine: `http://localhost:8000`
- From the tablet: `http://<this-machine's-ip>:8000`
  (if this machine is on Tailscale, use its Tailscale IP, e.g. `http://100.x.y.z:8000`)

Sign in with your Nextcloud username and password. The server address defaults
to `http://100.120.132.17:8080` — change it on the login screen if the server
moves.

## What you can do

| Action | How |
|---|---|
| Browse | Tap a folder; use the breadcrumb path at the top to go back |
| New text file | **📄 New .txt** — name + content, saved straight to the cloud |
| Open / view a file | Tap the file name (`.txt` shows in a viewer) |
| Edit a file | Open it, then **Edit** |
| Upload `.txt` files | **⬆️ Upload .txt** |
| New folder | **📁 New folder** |
| Rename | ✏️ button on the row |
| Move | 📦 button — pick a destination folder in the tree |
| Delete | 🗑️ button — asks for confirmation |
| Download | Open a non-text file, or **Download** in the viewer |

Only `.txt` uploads are allowed, matching the original script's behaviour.

## Security notes

- Your password is kept only in that browser tab's session (closed = gone).
  Nothing is written to disk.
- Traffic between your devices and the Nextcloud server runs over Tailscale,
  which is encrypted, so Basic auth over `http://` is acceptable there. Avoid
  exposing this app to the open internet as-is.

## Files

- `app.py` — Python server: serves the UI and proxies WebDAV requests to Nextcloud
- `static/index.html`, `static/style.css`, `static/app.js` — the touch-friendly UI
