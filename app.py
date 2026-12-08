import json
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

STATIC_DIR = Path(__file__).parent / "static"
DEFAULT_BASE = "http://100.120.132.17:8080"
PORT = 8000

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".webmanifest": "application/manifest+json",
}


def dav_path(user, subpath):
    return f"/remote.php/dav/files/{quote(user)}/DB{subpath}"


def dav_request(method, url, user, password, data=None, headers=None):
    request = urllib.request.Request(url, data=data, method=method)
    import base64

    token = base64.b64encode(f"{user}:{password}".encode()).decode()
    request.add_header("Authorization", f"Basic {token}")
    for key, value in (headers or {}).items():
        request.add_header(key, value)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, response.read(), dict(response.headers)
    except urllib.error.HTTPError as error:
        return error.code, error.read(), dict(error.headers)
    except urllib.error.URLError as error:
        return None, str(error.reason).encode(), {}


def parse_propfind(xml_bytes):
    root = ET.fromstring(xml_bytes)
    entries = []
    for response in root.iter():
        if not response.tag.endswith("response"):
            continue
        href = None
        is_dir = False
        size = None
        modified = None
        for element in response.iter():
            if element.tag.endswith("href") and href is None:
                href = unquote(element.text or "")
            elif element.tag.endswith("collection"):
                is_dir = True
            elif element.tag.endswith("getcontentlength") and element.text:
                try:
                    size = int(element.text)
                except ValueError:
                    size = None
            elif element.tag.endswith("getlastmodified") and element.text:
                modified = element.text
        if href is None:
            continue
        name = href.rstrip("/").rsplit("/", 1)[-1]
        entries.append({"name": name, "href": href, "is_dir": is_dir, "size": size, "modified": modified})
    return entries


class Handler(BaseHTTPRequestHandler):
    server_version = "CloudApp/1.0"

    def log_message(self, fmt, *args):
        pass

    def send_json(self, payload, status=200):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(length) if length else b""

    def credentials(self):
        user = self.headers.get("X-NC-User")
        password = self.headers.get("X-NC-Pass")
        base = self.headers.get("X-NC-Base") or DEFAULT_BASE
        base = base.rstrip("/")
        return user, password, base

    def serve_static(self, rel_path):
        if rel_path in ("", "/"):
            rel_path = "/index.html"
        file_path = (STATIC_DIR / rel_path.lstrip("/")).resolve()
        if not str(file_path).startswith(str(STATIC_DIR.resolve())) or not file_path.is_file():
            self.send_error(404)
            return
        content_type = CONTENT_TYPES.get(file_path.suffix.lower(), "application/octet-stream")
        body = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parts = urlsplit(self.path)
        if parts.path == "/api/file":
            self.api_get_file(parts.query)
        elif parts.path.startswith("/api/"):
            self.send_json({"ok": False, "error": "Unknown endpoint"}, 404)
        else:
            self.serve_static(parts.path)

    def do_PUT(self):
        parts = urlsplit(self.path)
        if parts.path == "/api/file":
            self.api_put_file(parts.query)
        else:
            self.send_json({"ok": False, "error": "Unknown endpoint"}, 404)

    def do_POST(self):
        parts = urlsplit(self.path)
        routes = {
            "/api/list": self.api_list,
            "/api/mkdir": self.api_mkdir,
            "/api/delete": self.api_delete,
            "/api/rename": self.api_rename,
            "/api/move": self.api_move,
        }
        handler = routes.get(parts.path)
        if handler is None:
            self.send_json({"ok": False, "error": "Unknown endpoint"}, 404)
            return
        handler()

    def api_list(self):
        body = json.loads(self.read_body() or b"{}")
        subpath = body.get("path", "/")
        user, password, base = self.credentials()
        if not user or not password:
            self.send_json({"ok": False, "error": "Missing credentials"}, 400)
            return
        url = base + dav_path(user, subpath)
        status, data, _ = dav_request("PROPFIND", url, user, password, headers={"Depth": "1"})
        if status != 207:
            self.send_json({"ok": False, "error": f"Server returned {status}", "status": status})
            return
        entries = parse_propfind(data)
        current = dav_path(user, subpath).rstrip("/")
        items = [
            e for e in entries
            if e["href"].rstrip("/") != current and e["name"] != user
        ]
        items.sort(key=lambda e: (not e["is_dir"], e["name"].lower()))
        self.send_json({"ok": True, "path": subpath, "items": items})

    def api_mkdir(self):
        body = json.loads(self.read_body() or b"{}")
        subpath = body.get("path", "/")
        name = body.get("name", "").strip()
        user, password, base = self.credentials()
        if not name:
            self.send_json({"ok": False, "error": "Missing folder name"}, 400)
            return
        url = base + dav_path(user, subpath.rstrip("/") + "/" + quote(name))
        status, data, _ = dav_request("MKCOL", url, user, password)
        if status in (201, 204):
            self.send_json({"ok": True})
        else:
            self.send_json({"ok": False, "error": f"MKCOL returned {status}", "status": status})

    def api_delete(self):
        body = json.loads(self.read_body() or b"{}")
        subpath = body.get("path", "")
        user, password, base = self.credentials()
        if not subpath or subpath == "/":
            self.send_json({"ok": False, "error": "Cannot delete the DB root"}, 400)
            return
        url = base + dav_path(user, subpath)
        status, data, _ = dav_request("DELETE", url, user, password)
        if status in (200, 202, 204):
            self.send_json({"ok": True})
        else:
            self.send_json({"ok": False, "error": f"DELETE returned {status}", "status": status})

    def _move(self, body, rename):
        subpath = body.get("path", "").rstrip("/")
        new_name = body.get("name", "").strip()
        user, password, base = self.credentials()
        if not subpath or subpath == "/":
            self.send_json({"ok": False, "error": "Nothing selected"}, 400)
            return
        if not new_name:
            self.send_json({"ok": False, "error": "Missing new name"}, 400)
            return
        parent = subpath.rsplit("/", 1)[0] or ""
        destination_subpath = subpath if rename else body.get("destination", "").rstrip("/")
        if rename:
            destination_subpath = parent + "/" + quote(new_name)
        else:
            destination_subpath = destination_subpath + "/" + quote(new_name)
        source_url = base + dav_path(user, subpath)
        destination_url = base + dav_path(user, destination_subpath)
        status, data, _ = dav_request(
            "MOVE",
            source_url,
            user,
            password,
            headers={"Destination": destination_url, "Overwrite": "F"},
        )
        if status in (201, 204):
            self.send_json({"ok": True})
        elif status == 412:
            self.send_json({"ok": False, "error": "An item with that name already exists there", "status": status})
        else:
            self.send_json({"ok": False, "error": f"MOVE returned {status}", "status": status})

    def api_rename(self):
        self._move(json.loads(self.read_body() or b"{}"), rename=True)

    def api_move(self):
        self._move(json.loads(self.read_body() or b"{}"), rename=False)

    def api_get_file(self, query):
        from urllib.parse import parse_qs

        params = parse_qs(query)
        subpath = params.get("path", [""])[0]
        user, password, base = self.credentials()
        if not subpath or subpath == "/":
            self.send_json({"ok": False, "error": "No file selected"}, 400)
            return
        url = base + dav_path(user, subpath)
        status, data, headers = dav_request("GET", url, user, password)
        if status != 200:
            self.send_json({"ok": False, "error": f"GET returned {status}", "status": status})
            return
        name = subpath.rstrip("/").rsplit("/", 1)[-1]
        self.send_response(200)
        self.send_header("Content-Type", headers.get("Content-Type", "application/octet-stream"))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Content-Disposition", f'attachment; filename="{quote(name)}"')
        self.end_headers()
        self.wfile.write(data)

    def api_put_file(self, query):
        from urllib.parse import parse_qs

        params = parse_qs(query)
        subpath = params.get("path", [""])[0]
        user, password, base = self.credentials()
        if not subpath or subpath == "/":
            self.send_json({"ok": False, "error": "No file name given"}, 400)
            return
        if not subpath.endswith(".txt"):
            self.send_json({"ok": False, "error": "Only .txt files are supported"}, 400)
            return
        data = self.read_body()
        url = base + dav_path(user, subpath)
        status, _, _ = dav_request("PUT", url, user, password, data=data)
        if status in (200, 201, 204):
            self.send_json({"ok": True})
        else:
            self.send_json({"ok": False, "error": f"PUT returned {status}", "status": status})


def main():
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"Cloud app running: http://0.0.0.0:{PORT}")
    print("Open it from your laptop or tablet browser.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()


if __name__ == "__main__":
    main()
