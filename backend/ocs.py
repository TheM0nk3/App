"""Nextcloud OCS client: user info and public link sharing."""

from __future__ import annotations

import requests

from .webdav import WebDAVError


class OCSClient:
    def __init__(self, base_url: str, username: str, password: str, timeout: float = 30.0):
        self.base_url = base_url.rstrip("/")
        self.username = username
        self.password = password
        self.timeout = timeout

    def _request(self, method: str, path: str, **kwargs) -> dict:
        url = f"{self.base_url}/ocs/v2.php{path}"
        response = requests.request(
            method,
            url,
            auth=(self.username, self.password),
            headers={"OCS-APIRequest": "true", "Accept": "application/json"},
            timeout=self.timeout,
            **kwargs,
        )
        if response.status_code not in (200, 201):
            try:
                message = response.json()["ocs"]["meta"]["message"]
            except Exception:
                message = f"Nextcloud OCS error ({response.status_code})"
            raise WebDAVError(response.status_code, message)
        return response.json()["ocs"]["data"]

    def user_info(self) -> dict:
        data = self._request("GET", "/cloud/user")
        quota = data.get("quota") or {}
        return {
            "displayname": data.get("displayname") or self.username,
            "used": quota.get("used"),
            "total": quota.get("total"),
            "free": quota.get("free"),
        }

    def create_public_link(self, dav_path: str) -> dict:
        data = self._request(
            "POST",
            "/apps/files_sharing/api/v1/shares",
            data={
                "path": f"DB{dav_path}".replace("//", "/"),
                "shareType": 3,
                "permissions": 1,
            },
        )
        return {"url": data.get("url"), "token": data.get("token"), "name": data.get("name")}
