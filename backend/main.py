"""FastAPI application: serves the frontend and the JSON API."""

from __future__ import annotations

from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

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


app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
