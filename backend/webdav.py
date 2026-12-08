"""WebDAV client for the Nextcloud DB folder."""

from __future__ import annotations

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

    def check_login(self) -> None:
        response = self._request("PROPFIND", "/", headers={"Depth": "0"})
        if response.status_code == 401:
            raise WebDAVError(401, "Wrong username or password")
        if response.status_code == 404:
            raise WebDAVError(404, "DB folder not found for this user")
        if response.status_code != 207:
            raise WebDAVError(response.status_code, "Login check failed")
