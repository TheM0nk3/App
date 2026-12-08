import { api, AuthError } from "./api.js";
import { toast } from "./ui.js";
import { initFiles, files } from "./files.js";
import { initTrash, load as loadTrash } from "./trash.js";
import { initSettings, loadSettings } from "./settings.js";

const $ = (id) => document.getElementById(id);

let filesApi = null;

/* ---------- routing ---------- */

const views = ["files", "trash", "settings"];

function showView(name) {
  if (!views.includes(name)) name = "files";
  for (const view of views) {
    $(`view-${view}`).classList.toggle("hidden", view !== name);
  }
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.classList.toggle("current", item.dataset.view === name);
  });
  if (name === "trash") loadTrash();
  if (name === "settings") loadSettings();
  history.replaceState(null, "", `#/${name}`);
}

document.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", () => showView(item.dataset.view));
});

window.addEventListener("hashchange", () => {
  const name = location.hash.replace("#/", "");
  if (sessionStorage.getItem("token") && views.includes(name)) showView(name);
});

/* ---------- auth ---------- */

async function login(event) {
  event.preventDefault();
  const server = $("login-server").value.trim().replace(/\/+$/, "");
  const username = $("login-username").value.trim();
  const password = $("login-password").value;
  $("login-error").textContent = "";
  $("login-btn").disabled = true;
  try {
    const data = await api.login({ server, username, password });
    sessionStorage.setItem("token", data.token);
    sessionStorage.setItem("username", data.username);
    enterApp(data.username);
  } catch (error) {
    $("login-error").textContent = error.message;
  } finally {
    $("login-btn").disabled = false;
  }
}

function logout() {
  api.logout().catch(() => {});
  sessionStorage.removeItem("token");
  sessionStorage.removeItem("username");
  $("app").classList.add("hidden");
  $("login-screen").classList.remove("hidden");
  $("login-password").value = "";
}

function onAuthFail() {
  logout();
}

function enterApp(username) {
  $("login-screen").classList.add("hidden");
  $("app").classList.remove("hidden");
  const initial = (username || "?").trim().charAt(0).toUpperCase() || "?";
  $("user-label").textContent = initial;
  $("user-label").title = username;
  filesApi.loadPath(files.path || "/");
  const initialView = location.hash.replace("#/", "");
  showView(views.includes(initialView) ? initialView : "files");
}

/* ---------- boot ---------- */

$("login-form").addEventListener("submit", login);
$("logout-btn").addEventListener("click", logout);

filesApi = initFiles({ onAuthFail });
initTrash();
initSettings();

if (sessionStorage.getItem("token")) {
  api.list("/")
    .then(() => enterApp(sessionStorage.getItem("username") || ""))
    .catch((error) => {
      if (!(error instanceof AuthError)) toast(error.message || "Could not connect", true);
      logout();
    });
} else {
  $("login-screen").classList.remove("hidden");
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
