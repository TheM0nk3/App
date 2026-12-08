"use strict";

const state = {
  base: "",
  user: "",
  pass: "",
  path: "/",
  items: [],
};

const $ = (id) => document.getElementById(id);

function saveSession() {
  sessionStorage.setItem("cloudapp", JSON.stringify({
    base: state.base, user: state.user, pass: state.pass,
  }));
}

function loadSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem("cloudapp"));
    if (saved && saved.user && saved.pass) {
      Object.assign(state, saved);
      return true;
    }
  } catch (e) {}
  return false;
}

async function api(endpoint, options = {}) {
  const headers = options.headers || {};
  headers["X-NC-User"] = state.user;
  headers["X-NC-Pass"] = state.pass;
  headers["X-NC-Base"] = state.base;
  if (options.body && !(options.body instanceof Blob) && typeof options.body !== "string") {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.body);
  }
  const response = await fetch(endpoint, { ...options, headers });
  const data = await response.json().catch(() => ({ ok: false, error: "Bad response" }));
  return data;
}

function setStatus(message) {
  $("status").textContent = message || "";
}

function esc(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function crumbs(path) {
  const parts = path.split("/").filter(Boolean);
  const list = [{ name: "DB", path: "/" }];
  let current = "";
  for (const part of parts) {
    current += "/" + part;
    list.push({ name: part, path: current });
  }
  return list;
}

function render() {
  const crumbsEl = $("breadcrumbs");
  crumbsEl.innerHTML = "";
  crumbs(state.path).forEach((crumb, index, arr) => {
    const btn = document.createElement("button");
    btn.textContent = crumb.name;
    if (index === arr.length - 1) btn.style.fontWeight = "600";
    btn.onclick = () => loadPath(crumb.path);
    crumbsEl.appendChild(btn);
    if (index < arr.length - 1) {
      const sep = document.createElement("span");
      sep.textContent = "›";
      crumbsEl.appendChild(sep);
    }
  });

  const list = $("file-list");
  list.innerHTML = "";
  if (state.items.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "This folder is empty.";
    list.appendChild(empty);
    return;
  }
  for (const item of state.items) {
    const li = document.createElement("li");
    const main = document.createElement("button");
    main.className = "item-main";
    const icon = item.is_dir ? "📁" : "📄";
    const size = item.size != null && !item.is_dir ? formatSize(item.size) : "";
    main.innerHTML = `<span class="icon">${icon}</span><span><div>${esc(item.name)}</div>` +
      (size ? `<div class="meta">${size}</div>` : "") + `</span>`;
    main.onclick = () => item.is_dir ? loadPath(joinPath(state.path, item.name)) : viewFile(item.name);
    li.appendChild(main);

    const actions = document.createElement("div");
    actions.className = "actions";
    if (!item.is_dir) {
      actions.appendChild(actionBtn("👁️", "View", () => viewFile(item.name)));
    }
    actions.appendChild(actionBtn("✏️", "Rename", () => renameItem(item)));
    actions.appendChild(actionBtn("📦", "Move", () => moveItem(item)));
    actions.appendChild(actionBtn("🗑️", "Delete", () => deleteItem(item)));
    li.appendChild(actions);
    list.appendChild(li);
  }
}

function actionBtn(label, title, onclick) {
  const btn = document.createElement("button");
  btn.textContent = label;
  btn.title = title;
  btn.onclick = (event) => { event.stopPropagation(); onclick(); };
  return btn;
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function joinPath(base, name) {
  return (base === "/" ? "" : base) + "/" + name;
}

async function loadPath(path) {
  setStatus("Loading…");
  const data = await api("/api/list", { method: "POST", body: { path } });
  setStatus("");
  if (!data.ok) {
    setStatus(data.error || "Failed to load folder");
    if (data.status === 401) logout();
    return;
  }
  state.path = path;
  state.items = data.items;
  render();
}

async function viewFile(name) {
  const filePath = joinPath(state.path, name);
  const headers = {
    "X-NC-User": state.user,
    "X-NC-Pass": state.pass,
    "X-NC-Base": state.base,
  };
  const response = await fetch("/api/file?path=" + encodeURIComponent(filePath), { headers });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    setStatus(err.error || "Could not open file");
    return;
  }
  const blob = await response.blob();
  if (name.toLowerCase().endsWith(".txt") || (blob.type || "").startsWith("text/")) {
    const text = await blob.text();
    openModal("📄 " + name, `<div class="file-content">${esc(text)}</div>`, [
      { label: "Download", action: () => downloadBlob(blob, name) },
      { label: "Edit", action: () => editFile(name, filePath, text) },
      { label: "Close", action: closeModal },
    ]);
  } else {
    downloadBlob(blob, name);
  }
}

function editFile(name, filePath, text) {
  closeModal();
  openModal("✏️ Edit " + name, `<textarea id="edit-area">${esc(text)}</textarea>`, [
    {
      label: "Save",
      primary: true,
      action: async () => {
        const content = $("edit-area").value;
        const data = await api("/api/file?path=" + encodeURIComponent(filePath), {
          method: "PUT",
          body: content,
        });
        if (data.ok) {
          closeModal();
          setStatus("Saved " + name);
          setTimeout(() => setStatus(""), 2500);
          loadPath(state.path);
        } else {
          setStatus(data.error || "Save failed");
        }
      },
    },
    { label: "Cancel", action: closeModal },
  ]);
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function newFile() {
  openModal("📄 New text file", `
    <label>Name (must end with .txt)</label>
    <input id="nf-name" type="text" placeholder="notes.txt">
    <label>Content</label>
    <textarea id="nf-content" placeholder="Type your text here…"></textarea>
  `, [
    {
      label: "Create",
      primary: true,
      action: async () => {
        let name = $("nf-name").value.trim();
        if (!name.toLowerCase().endsWith(".txt")) name += ".txt";
        if (!name || name === ".txt") { setStatus("Enter a file name"); return; }
        const data = await api("/api/file?path=" + encodeURIComponent(joinPath(state.path, name)), {
          method: "PUT",
          body: $("nf-content").value,
        });
        if (data.ok) {
          closeModal();
          loadPath(state.path);
        } else {
          setStatus(data.error || "Upload failed");
        }
      },
    },
    { label: "Cancel", action: closeModal },
  ]);
}

function newFolder() {
  openModal("📁 New folder", `
    <label>Folder name</label>
    <input id="nf-folder" type="text" placeholder="My folder">
  `, [
    {
      label: "Create",
      primary: true,
      action: async () => {
        const name = $("nf-folder").value.trim();
        if (!name) { setStatus("Enter a folder name"); return; }
        const data = await api("/api/mkdir", { method: "POST", body: { path: state.path, name } });
        if (data.ok) {
          closeModal();
          loadPath(state.path);
        } else {
          setStatus(data.error || "Folder creation failed");
        }
      },
    },
    { label: "Cancel", action: closeModal },
  ]);
}

function deleteItem(item) {
  openModal("🗑️ Delete " + item.name + "?",
    `<p>This will permanently delete <b>${esc(item.name)}</b>${item.is_dir ? " and everything inside it" : ""}.</p>`,
    [
      {
        label: "Delete",
        danger: true,
        action: async () => {
          const data = await api("/api/delete", {
            method: "POST",
            body: { path: joinPath(state.path, item.name) },
          });
          if (data.ok) {
            closeModal();
            loadPath(state.path);
          } else {
            setStatus(data.error || "Delete failed");
          }
        },
      },
      { label: "Cancel", action: closeModal },
    ]);
}

function renameItem(item) {
  openModal("✏️ Rename " + item.name, `
    <label>New name${item.is_dir ? "" : " (keep the .txt ending)"}</label>
    <input id="rn-name" type="text" value="${esc(item.name)}">
  `, [
    {
      label: "Rename",
      primary: true,
      action: async () => {
        const name = $("rn-name").value.trim();
        if (!name || name === item.name) { closeModal(); return; }
        const data = await api("/api/rename", {
          method: "POST",
          body: { path: joinPath(state.path, item.name), name },
        });
        if (data.ok) {
          closeModal();
          loadPath(state.path);
        } else {
          setStatus(data.error || "Rename failed");
        }
      },
    },
    { label: "Cancel", action: closeModal },
  ]);
}

async function moveItem(item) {
  let pickerPath = "/";
  let pickerItems = [];

  async function renderPicker() {
    const data = await api("/api/list", { method: "POST", body: { path: pickerPath } });
    if (!data.ok) { setStatus(data.error || "Could not open folder picker"); return; }
    pickerItems = data.items.filter((entry) => entry.is_dir);
    const currentTarget = joinPath(pickerPath, item.name);
    const crumbHtml = crumbs(pickerPath)
      .map((c, i, a) => i === a.length - 1
        ? `<b>${esc(c.name)}</b>`
        : `<a href="#" data-p="${esc(c.path)}">${esc(c.name)}</a>`)
      .join(" › ");
    $("modal-body").innerHTML = `
      <p class="picker-path">Moving <b>${esc(item.name)}</b> — choose destination folder:</p>
      <div class="picker-path">${crumbHtml}</div>
      <ul class="picker-list">
        ${pickerItems.length === 0 ? '<li class="muted">No subfolders here</li>' : ""}
        ${pickerItems.map((entry) =>
          `<li data-p="${esc(entry.name)}">📁 ${esc(entry.name)}</li>`).join("")}
      </ul>
      <p class="muted">Current location would place it at: <b>${esc(currentTarget)}</b></p>
    `;
    $("modal-body").querySelectorAll("a[data-p]").forEach((a) => {
      a.onclick = (event) => { event.preventDefault(); pickerPath = a.dataset.p; renderPicker(); };
    });
    $("modal-body").querySelectorAll("li[data-p]").forEach((li) => {
      li.onclick = () => { pickerPath = joinPath(pickerPath, li.dataset.p); renderPicker(); };
    });
  }

  openModal("📦 Move " + item.name, "", [
    {
      label: "Move here",
      primary: true,
      action: async () => {
        const data = await api("/api/move", {
          method: "POST",
          body: { path: joinPath(state.path, item.name), name: item.name, destination: pickerPath },
        });
        if (data.ok) {
          closeModal();
          loadPath(state.path);
        } else {
          setStatus(data.error || "Move failed");
        }
      },
    },
    { label: "Cancel", action: closeModal },
  ]);
  await renderPicker();
}

function uploadFiles(files) {
  const names = [...files].map((f) => f.name);
  openModal("⬆️ Upload " + names.join(", ") + "?",
    `<p>Files will be uploaded to <b>${esc(state.path)}</b>.</p>`, [
    {
      label: "Upload",
      primary: true,
      action: async () => {
        let failures = 0;
        for (const file of files) {
          const filePath = joinPath(state.path, file.name);
          const data = await api("/api/file?path=" + encodeURIComponent(filePath), {
            method: "PUT",
            body: file,
          });
          if (!data.ok) failures++;
        }
        closeModal();
        if (failures === 0) setStatus("Upload complete");
        else setStatus(failures + " upload(s) failed");
        setTimeout(() => setStatus(""), 2500);
        loadPath(state.path);
      },
    },
    { label: "Cancel", action: closeModal },
  ]);
}

function openModal(title, bodyHtml, buttons) {
  $("modal-title").textContent = title;
  $("modal-body").innerHTML = bodyHtml;
  const holder = $("modal-buttons");
  holder.innerHTML = "";
  for (const spec of buttons) {
    const btn = document.createElement("button");
    btn.textContent = spec.label;
    if (spec.primary) btn.className = "primary";
    if (spec.danger) btn.className = "danger";
    btn.onclick = spec.action;
    holder.appendChild(btn);
  }
  $("modal").classList.remove("hidden");
}

function closeModal() {
  $("modal").classList.add("hidden");
}

function login() {
  const base = $("login-base").value.trim() || "http://100.120.132.17:8080";
  const user = $("login-user").value.trim();
  const pass = $("login-pass").value;
  $("login-error").textContent = "";
  if (!user || !pass) {
    $("login-error").textContent = "Enter your username and password.";
    return;
  }
  Object.assign(state, { base: base.replace(/\/+$/, ""), user, pass });
  api("/api/list", { method: "POST", body: { path: "/" } }).then((data) => {
    if (data.ok) {
      saveSession();
      $("login-screen").classList.add("hidden");
      $("app").classList.remove("hidden");
      loadPath("/");
    } else {
      $("login-error").textContent = data.status === 401
        ? "Wrong username or password."
        : (data.error || "Could not reach the server.");
    }
  });
}

function logout() {
  sessionStorage.removeItem("cloudapp");
  Object.assign(state, { user: "", pass: "" });
  $("app").classList.add("hidden");
  $("login-screen").classList.remove("hidden");
}

$("login-btn").onclick = login;
$("login-pass").addEventListener("keydown", (e) => { if (e.key === "Enter") login(); });
$("logout-btn").onclick = logout;
$("refresh-btn").onclick = () => loadPath(state.path);
$("newfile-btn").onclick = newFile;
$("newfolder-btn").onclick = newFolder;
$("upload-btn").onclick = () => $("upload-input").click();
$("upload-input").addEventListener("change", (e) => {
  if (e.target.files.length > 0) uploadFiles(e.target.files);
  e.target.value = "";
});
$("modal").addEventListener("click", (e) => {
  if (e.target === $("modal")) closeModal();
});

if (loadSession()) {
  $("login-screen").classList.add("hidden");
  $("app").classList.remove("hidden");
  $("login-base").value = state.base;
  loadPath("/");
} else {
  $("login-base").value = "http://100.120.132.17:8080";
}
