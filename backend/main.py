"""FastAPI application: serves the frontend and the JSON API."""

from __future__ import annotations

from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import io
import zipfile

from .ocs import OCSClient
from .sessions import SessionStore, sessions
from .webdav import WebDAVClient, WebDAVError

FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
DEFAULT_SERVER = "http://100.120.132.17:8080"

app = FastAPI(title="My Cloud", docs_url=None, redoc_url=None)


def get_client(authorization: str = Header(default="")) -> WebDAVClient:
    token = authorization.removeprefix("Bearer ").strip()
    client = sessions.get(token)
    if client is None:
        raise HTTPException(status_code=401, detail="Session expired — sign in again")
    return client


class LoginRequest(BaseModel):
    username: str
    password: str
    server: str = DEFAULT_SERVER


class PathRequest(BaseModel):
    path: str = "/"


class NameRequest(PathRequest):
    name: str


class RenameRequest(PathRequest):
    name: str


class MoveRequest(PathRequest):
    name: str
    destination: str


def sanitize_subpath(path: str) -> str:
    clean = "/" + path.strip().strip("/")
    if ".." in clean.split("/"):
        raise HTTPException(status_code=400, detail="Invalid path")
    return clean


@app.exception_handler(WebDAVError)
async def webdav_error_handler(_request, error: WebDAVError):
    status = error.status if 400 <= error.status < 600 else 502
    return JSONResponse(status_code=status, content={"detail": error.message})


@app.post("/api/login")
def login(body: LoginRequest):
    if not body.username or not body.password:
        raise HTTPException(status_code=400, detail="Username and password are required")
    client = WebDAVClient(body.server, body.username, body.password)
    client.check_login()
    token = sessions.create(body.server, body.username, body.password)
    return {"token": token, "username": body.username}


@app.post("/api/logout")
def logout(authorization: str = Header(default="")):
    token = authorization.removeprefix("Bearer ").strip()
    sessions.drop(token)
    return {"ok": True}


@app.post("/api/list")
def list_dir(body: PathRequest, client: WebDAVClient = Depends(get_client)):
    entries = client.list(sanitize_subpath(body.path))
    return {
        "path": sanitize_subpath(body.path),
        "items": [
            {
                "name": e.name,
                "is_dir": e.is_dir,
                "size": e.size,
                "modified": e.modified,
            }
            for e in entries
        ],
    }


@app.get("/api/file")
def get_file(path: str = Query(...), client: WebDAVClient = Depends(get_client)):
    data, content_type = client.get(sanitize_subpath(path))
    name = sanitize_subpath(path).rstrip("/").rsplit("/", 1)[-1]
    return Response(
        content=data,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@app.post("/api/mkdir")
def mkdir(body: NameRequest, client: WebDAVClient = Depends(get_client)):
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Folder name is required")
    client.mkdir(sanitize_subpath(body.path).rstrip("/") + "/" + body.name.strip())
    return {"ok": True}


@app.post("/api/delete")
def delete(body: PathRequest, client: WebDAVClient = Depends(get_client)):
    clean = sanitize_subpath(body.path)
    if clean == "/":
        raise HTTPException(status_code=400, detail="Cannot delete the DB root")
    client.delete(clean)
    return {"ok": True}


@app.post("/api/rename")
def rename(body: RenameRequest, client: WebDAVClient = Depends(get_client)):
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="New name is required")
    clean = sanitize_subpath(body.path).rstrip("/")
    if clean == "":
        raise HTTPException(status_code=400, detail="Nothing selected")
    parent = clean.rsplit("/", 1)[0] or ""
    client.move(clean, parent + "/" + body.name.strip())
    return {"ok": True}


@app.post("/api/move")
def move(body: MoveRequest, client: WebDAVClient = Depends(get_client)):
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Nothing selected")
    clean = sanitize_subpath(body.path).rstrip("/")
    destination = sanitize_subpath(body.destination).rstrip("/")
    if destination.startswith(clean) and destination != clean:
        raise HTTPException(status_code=400, detail="Cannot move a folder into itself")
    client.move(clean, destination + "/" + body.name.strip())
    return {"ok": True}


@app.put("/api/upload")
async def upload(request: Request, path: str = Query(...), authorization: str = Header(default="")):
    token = authorization.removeprefix("Bearer ").strip()
    client = sessions.get(token)
    if client is None:
        raise HTTPException(status_code=401, detail="Session expired — sign in again")
    body = await request.body()
    client.put(sanitize_subpath(path), body)
    return {"ok": True}



class TrashNameRequest(BaseModel):
    trash_name: str


class ShareRequest(BaseModel):
    path: str


@app.get("/api/search")
def search(term: str = Query(..., min_length=1), client: WebDAVClient = Depends(get_client)):
    results = client.search(term)
    return {"term": term, "results": results[:200]}


@app.get("/api/zip")
def zip_folder(path: str = Query(...), client: WebDAVClient = Depends(get_client)):
    clean = sanitize_subpath(path)
    folder_name = clean.rstrip("/").rsplit("/", 1)[-1] or "DB"
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for child_path, entry in client.walk(clean):
            if entry.is_dir:
                archive.writestr(zipfile.ZipInfo(child_path.strip("/") + "/"), b"")
                continue
            data, _content_type = client.get(child_path)
            archive.writestr(child_path.strip("/") + ("" if not entry.is_dir else "/"), data)
    buffer.seek(0)
    return Response(
        content=buffer.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{folder_name}.zip"'},
    )


@app.get("/api/trash")
def trash_list(client: WebDAVClient = Depends(get_client)):
    items = client.trash_list()
    return {"items": items}


@app.post("/api/trash/restore")
def trash_restore(body: TrashNameRequest, client: WebDAVClient = Depends(get_client)):
    client.trash_restore(body.trash_name)
    return {"ok": True}


@app.post("/api/trash/delete")
def trash_delete(body: TrashNameRequest, client: WebDAVClient = Depends(get_client)):
    client.trash_delete(body.trash_name)
    return {"ok": True}


@app.post("/api/trash/purge")
def trash_purge(client: WebDAVClient = Depends(get_client)):
    client.trash_purge()
    return {"ok": True}


@app.get("/api/me")
def me(client: WebDAVClient = Depends(get_client)):
    ocs = OCSClient(client.base_url, client.username, client.password)
    try:
        info = ocs.user_info()
    except WebDAVError:
        info = {"displayname": client.username, "used": None, "total": None, "free": None}
    info["username"] = client.username
    info["server"] = client.base_url
    return info


@app.post("/api/share")
def share(body: ShareRequest, client: WebDAVClient = Depends(get_client)):
    clean = sanitize_subpath(body.path)
    if clean == "/":
        raise HTTPException(status_code=400, detail="Cannot share the DB root")
    sharer = OCSClient(client.base_url, client.username, client.password)
    return sharer.create_public_link(clean)


app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
