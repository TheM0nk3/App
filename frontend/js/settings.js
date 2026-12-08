import { api } from "./api.js";
import { esc, formatSize } from "./ui.js";

const $ = (id) => document.getElementById(id);

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("theme", theme);
}

export function initSettings() {
  const savedTheme = localStorage.getItem("theme") || "auto";
  $("theme-select").value = savedTheme;
  applyTheme(savedTheme);
  $("theme-select").addEventListener("change", (event) => applyTheme(event.target.value));
}

export async function loadSettings() {
  const block = $("settings-account");
  block.textContent = "Loading…";
  try {
    const info = await api.me();
    block.innerHTML = `
      <p><b>${esc(info.displayname)}</b> <span class="muted">(${esc(info.username)})</span></p>
      <p>Server: <code>${esc(info.server)}</code></p>
    `;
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
    block.textContent = "Could not load account info.";
    $("quota-text").textContent = "";
    $("quota-bar").classList.add("hidden");
  }
}
