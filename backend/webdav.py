"""WebDAV client for the Nextcloud DB folder."""

from __future__ import annotations

import time
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from urllib.parse import quote, unquote, urlsplit

import requests


class WebDAVError(Exception):
    def __init__(self, status: int, message: str | None = None):
        self.status = status
        self.message = message or f"Nextcloud returned {status}"
        super().__init__(self.message)


@dataclass
class Entry:
    name: str
    href: str
    is_dir: bool
    size: int | None = None
    modified: str | None = None


class WebDAVClient:
    def __init__(self, base_url: str, username: str, password: str, timeout: float = 30.0):
        self.base_url = base_url.rstrip("/")
        self.username = username
        self.password = password
        self.timeout = timeout

    def _url(self, subpath: str) -> str:
        return f"{self.base_url}/remote.php/dav/files/{quote(self.username)}/DB{subpath}"

    def _request(self, method: str, subpath: str, *, data: bytes | None = None,
                 headers: dict[str, str] | None = None, stream: bool = False) -> requests.Response:
        try:
            response = requests.request(
                method,
                self._url(subpath),
                auth=(self.username, self.password),
                data=data,
                headers=headers or {},
                timeout=self.timeout,
                stream=stream,
            )
        except requests.RequestException as error:
            raise WebDAVError(502, f"Cannot reach Nextcloud: {error}") from error
        return response

    def list(self, subpath: str) -> list[Entry]:
        response = self._request("PROPFIND", subpath, headers={"Depth": "1"})
        if response.status_code != 207:
            raise WebDAVError(response.status_code, "Could not list folder" if response.status_code != 404 else "Folder not found")
        current = self._dav_path(subpath).rstrip("/")
        entries = [
            e for e in self._parse_propfind(response.content)
            if self._href_path(e.href).rstrip("/") != current
        ]
        entries.sort(key=lambda e: (not e.is_dir, e.name.lower()))
        return entries

    def _dav_path(self, subpath: str) -> str:
        return f"/remote.php/dav/files/{quote(self.username)}/DB{subpath}"

    @staticmethod
    def _href_path(href: str) -> str:
        if href.startswith("http://") or href.startswith("https://"):
            return urlsplit(href).path
        return href

    @staticmethod
    def _parse_propfind(xml_bytes: bytes) -> list[Entry]:
        try:
            root = ET.fromstring(xml_bytes)
        except ET.ParseError as error:
            raise WebDAVError(502, "Invalid response from Nextcloud") from error
        entries = []
        for response in root.iter():
            if not response.tag.endswith("response"):
                continue
            href = None
            is_dir = False
            size = None
            modified = None
            for element in response.iter():
                tag = element.tag
                if tag.endswith("href") and href is None:
                    href = unquote(element.text or "")
                elif tag.endswith("collection"):
                    is_dir = True
                elif tag.endswith("getcontentlength") and element.text:
                    try:
                        size = int(element.text)
                    except ValueError:
                        pass
                elif tag.endswith("getlastmodified") and element.text:
                    modified = element.text
            if href is None:
                continue
            name = href.rstrip("/").rsplit("/", 1)[-1]
            entries.append(Entry(name=name, href=href, is_dir=is_dir, size=size, modified=modified))
        return entries

    def get(self, subpath: str) -> tuple[bytes, str]:
        response = self._request("GET", subpath)
        if response.status_code != 200:
            raise WebDAVError(response.status_code, "Could not download file")
        content_type = response.headers.get("Content-Type", "application/octet-stream")
        return response.content, content_type

    def put(self, subpath: str, data: bytes) -> None:
        response = self._request("PUT", subpath, data=data)
        if response.status_code not in (200, 201, 204):
            raise WebDAVError(response.status_code, "Could not upload file")

    def mkdir(self, subpath: str) -> None:
        response = self._request("MKCOL", subpath)
        if response.status_code not in (201, 204, 405):
            raise WebDAVError(response.status_code, "Could not create folder")

    def delete(self, subpath: str) -> None:
        response = self._request("DELETE", subpath)
        if response.status_code not in (200, 202, 204):
            raise WebDAVError(response.status_code, "Could not delete item")

    def move(self, subpath: str, destination: str) -> None:
        destination_url = self._url(destination)
        response = self._request(
            "MOVE",
            subpath,
            headers={"Destination": destination_url, "Overwrite": "F"},
        )
        if response.status_code == 412:
            raise WebDAVError(412, "An item with that name already exists at the destination")
        if response.status_code not in (201, 204):
            raise WebDAVError(response.status_code, "Could not move item")

    def walk(self, subpath: str = "/", max_depth: int = 8, deadline: float | None = None):
        """Yield (path, Entry) for every descendant of subpath, breadth-first."""
        stack = [(subpath.rstrip("/"), 0)]
        while stack:
            current, depth = stack.pop(0)
            if depth > max_depth:
                continue
            if deadline is not None and time.time() > deadline:
                return
            try:
                entries = self.list(current)
            except WebDAVError:
                continue
            for entry in entries:
                child = current + "/" + entry.name
                yield child, entry
                if entry.is_dir:
                    stack.append((child, depth + 1))

    def search(self, term: str, max_depth: int = 8, time_budget: float = 8.0):
        """Search the whole DB for names containing term (case-insensitive)."""
        needle = term.lower().strip("/")
        deadline = time.time() + time_budget
        results = []
        for path, entry in self.walk("/", max_depth=max_depth, deadline=deadline):
            if needle in entry.name.lower():
                results.append({"path": path, "name": entry.name, "is_dir": entry.is_dir,
                                "size": entry.size, "modified": entry.modified})
        return results

    # ---------- trashbin ----------

    def _trash_url(self, subpath: str = "") -> str:
        return f"{self.base_url}/remote.php/dav/trashbin/{quote(self.username)}/trash{subpath}"

    def trash_list(self) -> list[dict]:
        request = requests.request(
            "PROPFIND",
            self._trash_url("/"),
            auth=(self.username, self.password),
            headers={"Depth": "1"},
            timeout=self.timeout,
        )
        if request.status_code == 404:
            return []
        if request.status_code != 207:
            raise WebDAVError(request.status_code, "Could not list trash")
        root = ET.fromstring(request.content)
        trash_root = urlsplit(self._trash_url("/")).path.rstrip("/")
        items = []
        for response_node in root.iter():
            if not response_node.tag.endswith("response"):
                continue
            href = None
            original_location = None
            deletion_time = None
            is_dir = False
            size = None
            for element in response_node.iter():
                tag = element.tag
                if tag.endswith("href") and href is None:
                    href = unquote(element.text or "")
                elif tag.endswith("trashbin-original-location"):
                    original_location = unquote(element.text or "")
                elif tag.endswith("trashbin-deletion-time") and element.text:
                    try:
                        deletion_time = int(element.text)
                    except ValueError:
                        pass
                elif tag.endswith("collection"):
                    is_dir = True
                elif tag.endswith("getcontentlength") and element.text:
                    try:
                        size = int(element.text)
                    except ValueError:
                        pass
            if href is None:
                continue
            href_path = urlsplit(href).path if href.startswith("http") else href
            if href_path.rstrip("/") == trash_root:
                continue
            full_name = href.rstrip("/").rsplit("/", 1)[-1]
            base_name = full_name.rsplit(".d", 1)[0] if ".d" in full_name else full_name
            items.append({
                "trash_name": full_name,
                "name": base_name,
                "original_location": original_location or base_name,
                "deletion_time": deletion_time,
                "is_dir": is_dir,
                "size": size,
            })
        items.sort(key=lambda item: item["deletion_time"] or 0, reverse=True)
        return items

    def trash_restore(self, trash_name: str) -> None:
        base_name = trash_name.rsplit(".d", 1)[0] if ".d" in trash_name else trash_name
        response = requests.request(
            "MOVE",
            self._trash_url() + "/" + trash_name,
            auth=(self.username, self.password),
            headers={"Destination": self._trash_url(f"/restore/{quote(base_name)}")},
            timeout=self.timeout,
        )
        if response.status_code not in (201, 204):
            raise WebDAVError(response.status_code, "Could not restore item")

    def trash_delete(self, trash_name: str) -> None:
        response = requests.request(
            "DELETE",
            self._trash_url() + "/" + trash_name,
            auth=(self.username, self.password),
            timeout=self.timeout,
        )
        if response.status_code not in (200, 202, 204):
            raise WebDAVError(response.status_code, "Could not delete item from trash")

    def trash_purge(self) -> None:
        for item in self.trash_list():
            self.trash_delete(item["trash_name"])

    def check_login(self) -> None:
        response = self._request("PROPFIND", "/", headers={"Depth": "0"})
        if response.status_code == 401:
            raise WebDAVError(401, "Wrong username or password")
        if response.status_code == 404:
            raise WebDAVError(404, "DB folder not found for this user")
        if response.status_code != 207:
            raise WebDAVError(response.status_code, "Login check failed")
