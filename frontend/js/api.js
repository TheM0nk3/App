const BASE = "";

export async function api(path, options = {}) {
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
    throw new AuthError("Session expired — sign in again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.detail || `Request failed (${response.status})`);
  }
  return data;
}

export async function uploadFile(path, file) {
  const token = sessionStorage.getItem("token");
  const response = await fetch(`${BASE}/api/upload?path=${encodeURIComponent(path)}`, {
    method: "PUT",
    headers: { "Authorization": `Bearer ${token}` },
    body: file,
  });
  if (response.status === 401) {
    sessionStorage.removeItem("token");
    throw new AuthError("Session expired — sign in again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.detail || "Upload failed");
  return data;
}

export class AuthError extends Error {}
