import { api, uploadFile, AuthError } from "./api.js";
import { toast, esc, formatSize, openModal, closeModal, promptModal, confirmModal } from "./ui.js";

const state = { path: "/", items: [], user: "" };

const $ = (id) => document.getElementById(id);

/* ---------- navigation ---------- */

function joinPath(base, name) {
  return (base === "/" ? "" : base) + "/" + name;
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

function isTextFile(name) {
  return /\.(txt|md|log|csv|json|xml|yml|yaml|ini|cfg|conf|py|js|css|html|sh|bat)$/i.test(name);
}

/* ---------- rendering ---------- */

function renderBreadcrumbs() {
  const nav = $("breadcrumbs");
  nav.innerHTML = "";
  crumbs(state.path).forEach((crumb, index, arr) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = crumb.name;
    if (index === arr.length - 1) btn.classList.add("current");
    btn.addEventListener("click", () => loadPath(crumb.path));
    nav.appendChild(btn);
    if (index < arr.length - 1) {
      const sep = document.createElement("span");
      sep.textContent = "›";
      nav.appendChild(sep);
    }
  });
}

function renderList() {
  const list = $("file-list");
  list.innerHTML = "";
  const empty = $("empty-state");
  empty.classList.toggle("hidden", state.items.length > 0);

  for (const item of state.items) {
    const li = document.createElement("li");

    const main = document.createElement("button");
    main.type = "button";
    main.className = "item-main";
    const icon = item.is_dir ? "📁" : "📄";
    const meta = item.is_dir ? "" : formatSize(item.size);
    main.innerHTML = `
      <span class="icon">${icon}</span>
      <span class="item-text">
        <span class="item-name">${esc(item.name)}</span>
        ${meta ? `<span class="meta">${meta}</span>` : ""}
      </span>`;
    main.addEventListener("click", () => {
      if (item.is_dir) loadPath(joinPath(state.path, item.name));
      else openFile(item.name);
    });
    li.appendChild(main);

    const actions = document.createElement("div");
    actions.className = "actions";
    if (!item.is_dir) actions.appendChild(actionButton("👁️", "View", () => openFile(item.name)));
    actions.appendChild(actionButton("✏️", "Rename", () => renameItem(item)));
    actions.appendChild(actionButton("📦", "Move", () => moveItem(item)));
    actions.appendChild(actionButton("🗑️", "Delete", () => deleteItem(item)));
    li.appendChild(actions);

    list.appendChild(li);
  }
}

function actionButton(label, title, handler) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  btn.title = title;
  btn.addEventListener("click", (event) => {
    event.stopPropagation();
    handler();
  });
  return btn;
}

function setBusy(busy) {
  $("spinner").classList.toggle("hidden", !busy);
}

/* ---------- data ---------- */

async function loadPath(path) {
  setBusy(true);
  try {
    const data = await api("/api/list", { method: "POST", body: { path } });
    state.path = data.path;
    state.items = data.items;
    renderBreadcrumbs();
    renderList();
  } catch (error) {
    handleError(error);
  } finally {
    setBusy(false);
  }
}

async function openFile(name) {
  const filePath = joinPath(state.path, name);
  try {
    const response = await fetch(`/api/file?path=${encodeURIComponent(filePath)}`, {
      headers: { Authorization: `Bearer ${sessionStorage.getItem("token")}` },
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.detail || "Could not open file");
    }
    const blob = await response.blob();
    if (isTextFile(name)) {
      const text = await blob.text();
      openModal({
        title: `📄 ${name}`,
        body: `<div class="file-content">${esc(text)}</div>`,
        buttons: [
          { label: "Download", action: () => downloadBlob(blob, name) },
          { label: "Edit", action: () => editFile(name, filePath, text) },
          { label: "Close", action: closeModal },
        ],
      });
    } else {
      downloadBlob(blob, name);
    }
  } catch (error) {
    handleError(error);
  }
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function editFile(name, filePath, text) {
  closeModal();
  openModal({
    title: `✏️ Edit ${name}`,
    body: `<textarea id="edit-area">${esc(text)}</textarea>`,
    buttons: [
      {
        label: "Save",
        primary: true,
        submit: true,
        action: async () => {
          try {
            const content = $("edit-area")?.value ?? "";
            const blob = new Blob([content], { type: "text/plain" });
            await uploadFile(filePath, blob);
            closeModal();
            toast(`Saved ${name}`);
            loadPath(state.path);
          } catch (error) {
            handleError(error);
          }
        },
      },
    ],
  });
}

/* ---------- actions ---------- */

function newFile() {
  promptModal({
    title: "📄 New text file",
    label: "File name",
    placeholder: "notes.txt",
    primaryLabel: "Create",
    onSubmit: async (name) => {
      if (!name) return;
      const finalName = /\.(txt|md)$/i.test(name) ? name : `${name}.txt`;
      openModal({
        title: `📄 ${finalName}`,
        body: `<textarea id="newfile-content" placeholder="Type your text here…"></textarea>`,
        buttons: [
          {
            label: "Save to cloud",
            primary: true,
            submit: true,
            action: async () => {
              try {
                const content = $("newfile-content")?.value ?? "";
                const blob = new Blob([content], { type: "text/plain" });
                await uploadFile(joinPath(state.path, finalName), blob);
                closeModal();
                toast(`Created ${finalName}`);
                loadPath(state.path);
              } catch (error) {
                handleError(error);
              }
            },
          },
        ],
      });
    },
  });
}

function newFolder() {
  promptModal({
    title: "📁 New folder",
    label: "Folder name",
    placeholder: "My folder",
    primaryLabel: "Create",
    onSubmit: async (name) => {
      if (!name) return;
      try {
        await api("/api/mkdir", { method: "POST", body: { path: state.path, name } });
        closeModal();
        toast(`Created folder ${name}`);
        loadPath(state.path);
      } catch (error) {
        handleError(error);
      }
    },
  });
}

function renameItem(item) {
  promptModal({
    title: `✏️ Rename ${item.name}`,
    label: "New name",
    value: item.name,
    primaryLabel: "Rename",
    onSubmit: async (name) => {
      if (!name || name === item.name) { closeModal(); return; }
      try {
        await api("/api/rename", {
          method: "POST",
          body: { path: joinPath(state.path, item.name), name },
        });
        closeModal();
        toast("Renamed");
        loadPath(state.path);
      } catch (error) {
        handleError(error);
      }
    },
  });
}

function deleteItem(item) {
  confirmModal({
    title: `🗑️ Delete ${item.name}?`,
    message: `This will permanently delete <b>${esc(item.name)}</b>${item.is_dir ? " and everything inside it" : ""}.`,
    confirmLabel: "Delete",
    danger: true,
    onConfirm: async () => {
      try {
        await api("/api/delete", { method: "POST", body: { path: joinPath(state.path, item.name) } });
        closeModal();
        toast("Deleted");
        loadPath(state.path);
      } catch (error) {
        handleError(error);
      }
    },
  });
}

async function moveItem(item) {
  let pickerPath = "/";

  async function renderPicker() {
    const data = await api("/api/list", { method: "POST", body: { path: pickerPath } });
    const dirs = data.items.filter((entry) => entry.is_dir);
    const crumbHtml = crumbs(pickerPath)
      .map((crumb, index, arr) =>
        index === arr.length - 1
          ? `<b>${esc(crumb.name)}</b>`
          : `<a href="#" data-crumb="${esc(crumb.path)}">${esc(crumb.name)}</a>`)
      .join(" › ");
    document.getElementById("modal-body").innerHTML = `
      <p class="muted">Moving <b>${esc(item.name)}</b> — choose destination:</p>
      <div class="picker-path">${crumbHtml}</div>
      <ul class="picker-list">
        ${dirs.length === 0 ? '<li class="muted picker-empty">No subfolders here</li>' : ""}
        ${dirs.map((dir) => `<li data-dir="${esc(dir.name)}">📁 ${esc(dir.name)}</li>`).join("")}
      </ul>
      <p class="picker-path">Destination: <b>${esc(joinPath(pickerPath, item.name))}</b></p>
    `;
    document.getElementById("modal-body").querySelectorAll("a[data-crumb]").forEach((a) => {
      a.addEventListener("click", (event) => {
        event.preventDefault();
        pickerPath = a.dataset.crumb;
        renderPicker();
      });
    });
    document.getElementById("modal-body").querySelectorAll("li[data-dir]").forEach((li) => {
      li.addEventListener("click", () => {
        pickerPath = joinPath(pickerPath, li.dataset.dir);
        renderPicker();
      });
    });
  }

  openModal({
    title: `📦 Move ${item.name}`,
    body: "",
    buttons: [
      {
        label: "Move here",
        primary: true,
        action: async () => {
          try {
            await api("/api/move", {
              method: "POST",
              body: { path: joinPath(state.path, item.name), name: item.name, destination: pickerPath },
            });
            closeModal();
            toast("Moved");
            loadPath(state.path);
          } catch (error) {
            handleError(error);
          }
        },
      },
    ],
  });
  renderPicker().catch((error) => handleError(error));
}

function uploadFiles(files) {
  const names = [...files].map((file) => file.name).join(", ");
  confirmModal({
    title: "⬆️ Upload",
    message: `Upload <b>${esc(names)}</b> to <b>${esc(state.path)}</b>?`,
    confirmLabel: "Upload",
    onConfirm: async () => {
      let failures = 0;
      for (const file of files) {
        try {
          await uploadFile(joinPath(state.path, file.name), file);
        } catch {
          failures += 1;
        }
      }
      closeModal();
      if (failures === 0) toast("Upload complete");
      else toast(`${failures} upload(s) failed`, true);
      loadPath(state.path);
    },
  });
}

/* ---------- auth ---------- */

async function login(event) {
  event.preventDefault();
  const server = $("login-server").value.trim().replace(/\/+$/, "");
  const username = $("login-username").value.trim();
  const password = $("login-password").value;
  $("login-error").textContent = "";
  $("login-btn").disabled = true;
  try {
    const data = await api("/api/login", {
      method: "POST",
      body: { server, username, password },
    });
    sessionStorage.setItem("token", data.token);
    sessionStorage.setItem("username", data.username);
    state.user = data.username;
    enterApp();
  } catch (error) {
    $("login-error").textContent = error.message;
  } finally {
    $("login-btn").disabled = false;
  }
}

function logout() {
  api("/api/logout", { method: "POST" }).catch(() => {});
  sessionStorage.removeItem("token");
  sessionStorage.removeItem("username");
  $("app").classList.add("hidden");
  $("login-screen").classList.remove("hidden");
  $("login-password").value = "";
}

function enterApp() {
  $("login-screen").classList.add("hidden");
  $("app").classList.remove("hidden");
  $("user-label").textContent = state.user;
  loadPath("/");
}

function handleError(error) {
  closeModal();
  if (error instanceof AuthError) {
    toast(error.message, true);
    logout();
    return;
  }
  toast(error.message || "Something went wrong", true);
}

/* ---------- wiring ---------- */

$("login-form").addEventListener("submit", login);
$("logout-btn").addEventListener("click", logout);
$("refresh-btn").addEventListener("click", () => loadPath(state.path));
$("newfile-btn").addEventListener("click", newFile);
$("newfolder-btn").addEventListener("click", newFolder);
$("upload-btn").addEventListener("click", () => $("upload-input").click());
$("upload-input").addEventListener("change", (event) => {
  if (event.target.files.length > 0) uploadFiles(event.target.files);
  event.target.value = "";
});

if (sessionStorage.getItem("token")) {
  state.user = sessionStorage.getItem("username") || "";
  api("/api/list", { method: "POST", body: { path: "/" } })
    .then(() => enterApp())
    .catch(() => {
      sessionStorage.removeItem("token");
      sessionStorage.removeItem("username");
      $("login-screen").classList.remove("hidden");
    });
} else {
  $("login-screen").classList.remove("hidden");
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
