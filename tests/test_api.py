"""API tests: run a mock WebDAV server and exercise every endpoint through FastAPI."""

import base64
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

import pytest
from fastapi.testclient import TestClient

from backend.main import app

USER = "testuser"
PREFIX = f"/remote.php/dav/files/{USER}/DB"

FS = {"/": "dir", "/notes.txt": "file", "/projects": "dir", "/projects/readme.txt": "file"}


class MockDAV(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def route(self):
        if not self.path.startswith(PREFIX):
            return None
        return unquote(urlsplit(self.path).path[len(PREFIX):].rstrip("/")) or "/"

    def auth_ok(self):
        expected = "Basic " + base64.b64encode(f"{USER}:secret".encode()).decode()
        return self.headers.get("Authorization") == expected

    def reply(self, status, body=b"", headers=None):
        self.send_response(status)
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_PROPFIND(self):
        if not self.auth_ok():
            return self.reply(401)
        path = self.route()
        if path not in FS:
            return self.reply(404)
        depth = self.headers.get("Depth")
        paths = [path] if depth == "0" else [path] + [
            p for p in FS
            if p != "/" and p != path and (p[:p.rfind("/")] or "/") == (path.rstrip("/") or "/")
        ]
        xml = '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">'
        for p in paths:
            is_dir = FS[p] == "dir"
            xml += (
                f'<d:response><d:href>{PREFIX}{p}</d:href>'
                f'<d:propstat><d:prop><d:resourcetype>{"<d:collection/>" if is_dir else ""}</d:resourcetype>'
                f'<d:getcontentlength>42</d:getcontentlength>'
                f'<d:getlastmodified>Mon, 01 Jan 2026 00:00:00 GMT</d:getlastmodified>'
                f'</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>'
            )
        xml += "</d:multistatus>"
        self.reply(207, xml.encode(), {"Content-Type": "application/xml"})

    def do_GET(self):
        if not self.auth_ok():
            return self.reply(401)
        path = self.route()
        if path not in FS:
            return self.reply(404)
        self.reply(200, b"hello from mock", {"Content-Type": "text/plain"})

    def do_PUT(self):
        if not self.auth_ok():
            return self.reply(401)
        path = self.route()
        length = int(self.headers.get("Content-Length") or 0)
        self.rfile.read(length)
        FS[path] = "file"
        self.reply(201)

    def do_MKCOL(self):
        if not self.auth_ok():
            return self.reply(401)
        FS[self.route()] = "dir"
        self.reply(201)

    def do_DELETE(self):
        if not self.auth_ok():
            return self.reply(401)
        FS.pop(self.route(), None)
        self.reply(204)

    def do_MOVE(self):
        if not self.auth_ok():
            return self.reply(401)
        path = self.route()
        destination = unquote(self.headers.get("Destination", ""))
        destination = destination.split(PREFIX, 1)[1].rstrip("/")
        if destination in FS:
            return self.reply(412)
        FS[destination] = FS.pop(path, "file")
        self.reply(201)


@pytest.fixture(scope="module")
def mock_dav():
    server = ThreadingHTTPServer(("127.0.0.1", 0), MockDAV)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()


@pytest.fixture()
def client(mock_dav):
    with TestClient(app) as test_client:
        response = test_client.post("/api/login", json={
            "server": mock_dav, "username": USER, "password": "secret",
        })
        assert response.status_code == 200
        test_client.headers["Authorization"] = f"Bearer {response.json()['token']}"
        yield test_client


def test_login_rejects_bad_password(mock_dav):
    with TestClient(app) as test_client:
        response = test_client.post("/api/login", json={
            "server": mock_dav, "username": USER, "password": "wrong",
        })
        assert response.status_code == 401


def test_list_root(client):
    response = client.post("/api/list", json={"path": "/"})
    assert response.status_code == 200
    names = {item["name"] for item in response.json()["items"]}
    assert names == {"notes.txt", "projects"}


def test_list_subfolder(client):
    response = client.post("/api/list", json={"path": "/projects"})
    assert response.status_code == 200
    names = {item["name"] for item in response.json()["items"]}
    assert names == {"readme.txt"}


def test_list_rejects_traversal(client):
    response = client.post("/api/list", json={"path": "/../etc"})
    assert response.status_code == 400


def test_download_file(client):
    response = client.get("/api/file", params={"path": "/notes.txt"})
    assert response.status_code == 200
    assert b"hello from mock" in response.content


def test_upload_and_download(client):
    response = client.put("/api/upload", params={"path": "/new.txt"}, content=b"new content")
    assert response.status_code == 200
    assert FS["/new.txt"] == "file"
    downloaded = client.get("/api/file", params={"path": "/new.txt"})
    assert downloaded.status_code == 200


def test_mkdir(client):
    response = client.post("/api/mkdir", json={"path": "/", "name": "newdir"})
    assert response.status_code == 200
    assert FS["/newdir"] == "dir"


def test_rename(client):
    response = client.post("/api/rename", json={"path": "/new.txt", "name": "renamed.txt"})
    assert response.status_code == 200
    assert FS["/renamed.txt"] == "file"


def test_move(client):
    response = client.post("/api/move", json={
        "path": "/renamed.txt", "name": "renamed.txt", "destination": "/projects",
    })
    assert response.status_code == 200
    assert FS["/projects/renamed.txt"] == "file"


def test_move_into_self_rejected(client):
    response = client.post("/api/move", json={
        "path": "/projects", "name": "projects", "destination": "/projects/sub",
    })
    assert response.status_code == 400


def test_delete(client):
    response = client.post("/api/delete", json={"path": "/projects/renamed.txt"})
    assert response.status_code == 200
    assert "/projects/renamed.txt" not in FS


def test_delete_root_rejected(client):
    response = client.post("/api/delete", json={"path": "/"})
    assert response.status_code == 400


def test_requires_auth():
    with TestClient(app) as test_client:
        response = test_client.post("/api/list", json={"path": "/"})
        assert response.status_code == 401


def test_logout_invalidates_token(client):
    response = client.post("/api/logout")
    assert response.status_code == 200
    after = client.post("/api/list", json={"path": "/"})
    assert after.status_code == 401


def test_frontend_served(client):
    response = client.get("/")
    assert response.status_code == 200
    assert b"My Cloud" in response.content
    assert client.get("/manifest.webmanifest").status_code == 200
    assert client.get("/sw.js").status_code == 200
    assert client.get("/icons/icon-192.png").status_code == 200
