"""In-memory token sessions. Passwords are never persisted to disk."""

from __future__ import annotations

import secrets
import threading
import time

from .webdav import WebDAVClient

SESSION_TTL_SECONDS = 12 * 60 * 60


class SessionStore:
    def __init__(self):
        self._sessions: dict[str, tuple[str, str, str, float]] = {}
        self._lock = threading.Lock()

    def create(self, base_url: str, username: str, password: str) -> str:
        token = secrets.token_urlsafe(32)
        with self._lock:
            self._evict_expired()
            self._sessions[token] = (base_url.rstrip("/"), username, password, time.time())
        return token

    def get(self, token: str) -> WebDAVClient | None:
        with self._lock:
            session = self._sessions.get(token)
            if session is None:
                return None
            base_url, username, password, created = session
            if time.time() - created > SESSION_TTL_SECONDS:
                del self._sessions[token]
                return None
            return WebDAVClient(base_url, username, password)

    def drop(self, token: str) -> None:
        with self._lock:
            self._sessions.pop(token, None)

    def _evict_expired(self) -> None:
        now = time.time()
        expired = [t for t, (_, _, _, created) in self._sessions.items() if now - created > SESSION_TTL_SECONDS]
        for token in expired:
            del self._sessions[token]


sessions = SessionStore()
