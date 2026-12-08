import { api } from "./api.js";
import { esc, formatSize } from "./ui.js";

const $ = (id) => document.getElementById(id);

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === "light" ? "#f3f1f9" : "#0a0a10";
  localStorage.setItem("theme", theme);
}

export function initSettings() {
  const savedTheme = localStorage.getItem("theme") || "dark";
  $("theme-select").value = savedTheme;
  applyTheme(savedTheme);
  $("theme-select").addEventListener("change", (event) => applyTheme(event.target.value));
}

export async function loadSettings() {
  const name = $("settings-name");
  name.textContent = "Loading…";
  try {
    const info = await api.me();
    name.textContent = info.displayname || info.username;
    $("settings-server").textContent = info.server;
    $("settings-avatar").textContent = (info.displayname || info.username || "?").charAt(0).toUpperCase();
    $("user-label").textContent = (info.displayname || info.username).charAt(0).toUpperCase();
    if (info.used != null && info.total) {
      const percent = Math.min(100, Math.round((info.used / info.total) * 100));
      $("quota-bar").classList.remove("hidden");
      $("quota-fill").style.width = `${percent}%`;
      $("quota-text").textContent =
        `${formatSize(info.used)} of ${formatSize(info.total)} used (${percent}%)`;
    } else {
      $("quota-bar").classList.add("hidden");
      $("quota-text").textContent = info.used != null
        ? `${formatSize(info.used)} used`
        : "Storage info unavailable.";
    }
  } catch {
    name.textContent = "Could not load account";
    $("quota-bar").classList.add("hidden");
  }
}
