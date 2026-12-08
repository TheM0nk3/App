const BASE = "";

export class AuthError extends Error {}

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = sessionStorage.getItem("token");
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (options.body && !(options.body instanceof Blob) && typeof options.body !== "string") {
    headers["Content-Type"] = "application/json";
    options = { ...options, body: JSON.stringify(options.body) };
  }
  let response;
  try {
    response = await fetch(BASE + path, { ...options, headers });
  } catch {
    throw new Error("Cannot reach the server — check your connection.");
  }
  if (response.status === 401) {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("username");
    throw new AuthError("Session expired — sign in again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.detail || `Request failed (${response.status})`);
  return data;
}

export async function uploadFile(path, file) {
  const token = sessionStorage.getItem("token");
  const response = await fetch(`${BASE}/api/upload?path=${encodeURIComponent(path)}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` },
    body: file,
  });
  if (response.status === 401) {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("username");
    throw new AuthError("Session expired — sign in again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.detail || "Upload failed");
  return data;
}

export async function getFileBlob(path) {
  const token = sessionStorage.getItem("token");
  const response = await fetch(`${BASE}/api/file?path=${encodeURIComponent(path)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.detail || "Could not open file");
  }
  return response.blob();
}

export const api = {
  login: (body) => request("/api/login", { method: "POST", body }),
  logout: () => request("/api/logout", { method: "POST" }),
  me: () => request("/api/me"),
  list: (path) => request("/api/list", { method: "POST", body: { path } }),
  mkdir: (path, name) => request("/api/mkdir", { method: "POST", body: { path, name } }),
  remove: (path) => request("/api/delete", { method: "POST", body: { path } }),
  rename: (path, name) => request("/api/rename", { method: "POST", body: { path, name } }),
  move: (path, name, destination) =>
    request("/api/move", { method: "POST", body: { path, name, destination } }),
  search: (term) => request(`/api/search?term=${encodeURIComponent(term)}`),
  trashList: () => request("/api/trash"),
  trashRestore: (trashName) => request("/api/trash/restore", { method: "POST", body: { trash_name: trashName } }),
  trashDelete: (trashName) => request("/api/trash/delete", { method: "POST", body: { trash_name: trashName } }),
  trashPurge: () => request("/api/trash/purge", { method: "POST" }),
  share: (path) => request("/api/share", { method: "POST", body: { path } }),
};
