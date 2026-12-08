import { api, uploadFile, getFileBlob, AuthError } from "./api.js";
import { toast, esc, formatSize, openModal, closeModal, promptModal, confirmModal } from "./ui.js";
import { openViewer, editTextFile } from "./viewers.js";

export const files = {
  path: "/",
  items: [],
  searchMode: false,
  searchTerm: "",
  searchResults: [],
  selected: new Set(),
  category: "all",
  sort: sessionStorage.getItem("sort") || "name-asc",
  viewMode: sessionStorage.getItem("viewMode") || "list",
};

const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|heic)$/i;
const TEXT_RE = /\.(txt|md|log|csv|json|xml|yml|yaml|ini|cfg|conf|py|js|css|html|htm|sh|bat|toml|env)$/i;
const MEDIA_RE = /\.(mp3|wav|ogg|flac|m4a|aac|mp4|mkv|avi|mov|webm)$/i;

function categoryOf(item) {
  if (item.is_dir) return "all";
  if (IMAGE_RE.test(item.name)) return "images";
  if (TEXT_RE.test(item.name)) return "text";
  if (MEDIA_RE.test(item.name)) return "media";
  return "other";
}

export function initFiles({ onAuthFail }) {
  const $ = (id) => document.getElementById(id);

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

  function sortedItems() {
    const source = files.searchMode ? files.searchResults : files.items;
    const items = source.filter((item) => files.category === "all" || categoryOf(item) === files.category);
    const [key, dir] = files.sort.split("-");
    const mul = dir === "desc" ? -1 : 1;
    items.sort((a, b) => {
      if (key === "name") return mul * a.name.localeCompare(b.name, undefined, { numeric: true });
      if (key === "size") return mul * ((a.size ?? 0) - (b.size ?? 0));
      return 0;
    });
    if (!files.searchMode) items.sort((a, b) => Number(b.is_dir) - Number(a.is_dir));
    return items;
  }

  /* ---------- rendering ---------- */

  function renderBreadcrumbs() {
    const nav = $("breadcrumbs");
    nav.innerHTML = "";
    nav.classList.toggle("hidden", files.searchMode);
    if (files.searchMode) return;
    crumbs(files.path).forEach((crumb, index, arr) => {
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

  function renderChips() {
    document.querySelectorAll("#category-chips .chip").forEach((chip) => {
      chip.classList.toggle("current", chip.dataset.cat === files.category);
    });
  }

  function renderSelectionBar() {
    const bar = $("selection-bar");
    bar.classList.toggle("hidden", files.selected.size === 0);
    $("selection-count").textContent = `${files.selected.size} selected`;
  }

  function actionButton(label, title, handler) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "icon-btn";
    btn.textContent = label;
    btn.title = title;
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      handler();
    });
    return btn;
  }

  function itemActions(item) {
    const actions = document.createElement("div");
    actions.className = "actions";
    const add = (label, title, handler) => actions.appendChild(actionButton(label, title, handler));
    if (item.is_dir) {
      add("🗜️", "Download ZIP", () => downloadZip(itemPathOf(item), item.name));
    } else {
      add("👁️", "Open", () => openFile(item));
      add("🔗", "Share link", () => shareItem(item));
    }
    add("✏️", "Rename", () => renameItem(item));
    add("📦", "Move", () => moveItems([item]));
    add("🗑️", "Delete", () => deleteItems([item]));
    return actions;
  }

  function itemPathOf(item) {
    return files.searchMode ? item.path : joinPath(files.path, item.name);
  }

  function renderList() {
    const list = $("file-list");
    list.innerHTML = "";
    list.classList.toggle("grid", files.viewMode === "grid");
    const empty = $("empty-state");
    const items = sortedItems();
    empty.classList.toggle("hidden", items.length > 0);
    empty.querySelector("p").textContent = files.searchMode
      ? `No results for “${files.searchTerm}”`
      : files.category !== "all"
        ? "No files in this category"
        : "This folder is empty";

    for (const item of items) {
      const itemPath = itemPathOf(item);
      const li = document.createElement("li");
      li.dataset.path = itemPath;
      li.classList.toggle("selected", files.selected.has(itemPath));

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "item-checkbox";
      checkbox.checked = files.selected.has(itemPath);
      checkbox.setAttribute("aria-label", `Select ${item.name}`);
      checkbox.addEventListener("click", (event) => event.stopPropagation());
      checkbox.addEventListener("change", () => toggleSelect(itemPath, checkbox.checked));
      li.appendChild(checkbox);

      const iconClass = item.is_dir ? "item-icon folder" : "item-icon";
      const iconGlyph = item.is_dir ? "📁" : IMAGE_RE.test(item.name) ? "" : TEXT_RE.test(item.name) ? "📄" : MEDIA_RE.test(item.name) ? "🎵" : "📦";

      const main = document.createElement("button");
      main.type = "button";
      main.className = "item-main";
      const meta = item.is_dir
        ? (files.searchMode ? esc(itemPath) : "Folder")
        : [formatSize(item.size), files.searchMode ? itemPath : null].filter(Boolean).map(esc).join(" • ");
      main.innerHTML = `
        <span class="${iconClass}">${iconGlyph}</span>
        <span class="item-text">
          <span class="item-name">${esc(item.name)}</span>
          ${meta ? `<span class="meta">${meta}</span>` : ""}
        </span>`;
      main.addEventListener("click", () => {
        if (item.is_dir) loadPath(item.is_dir && files.searchMode ? itemPath : joinPath(files.path, item.name));
        else openFile(item);
      });
      li.appendChild(main);

      if (files.viewMode === "grid" && IMAGE_RE.test(item.name) && !files.searchMode) {
        const thumb = document.createElement("img");
        thumb.className = "thumbnail";
        thumb.alt = "";
        thumb.loading = "lazy";
        getFileBlob(itemPath).then((blob) => {
          thumb.src = URL.createObjectURL(blob);
        }).catch(() => {});
        li.classList.add("has-thumb");
        li.insertBefore(thumb, li.firstChild);
      }

      if (!files.searchMode) li.appendChild(itemActions(item));
      list.appendChild(li);
    }
    renderChips();
    renderSelectionBar();
  }

  function toggleSelect(path, checked) {
    if (checked) files.selected.add(path);
    else files.selected.delete(path);
    const li = document.querySelector(`li[data-path="${CSS.escape(path)}"]`);
    if (li) li.classList.toggle("selected", checked);
    renderSelectionBar();
  }

  function setBusy(busy, spinnerId = "spinner") {
    document.getElementById(spinnerId).classList.toggle("hidden", !busy);
  }

  function handleError(error) {
    closeSpeedDial();
    closeModal();
    if (error instanceof AuthError) {
      toast(error.message, true);
      onAuthFail();
      return;
    }
    toast(error.message || "Something went wrong", true);
  }

  /* ---------- data ---------- */

  async function loadPath(path) {
    setBusy(true);
    try {
      const data = await api.list(path);
      files.path = data.path;
      files.items = data.items;
      files.searchMode = false;
      files.selected.clear();
      files.category = "all";
      $("search-results-info").classList.add("hidden");
      $("search-clear").classList.add("hidden");
      $("search-input").value = "";
      renderBreadcrumbs();
      renderList();
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  }

  async function runSearch(term) {
    setBusy(true);
    try {
      const data = await api.search(term);
      files.searchMode = true;
      files.searchTerm = term;
      files.searchResults = data.results;
      files.selected.clear();
      const info = $("search-results-info");
      info.textContent = `${data.results.length} result(s) for “${term}”`;
      info.classList.remove("hidden");
      $("search-clear").classList.remove("hidden");
      renderBreadcrumbs();
      renderList();
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  }

  /* ---------- item operations ---------- */

  async function openFile(item) {
    const itemPath = itemPathOf(item);
    try {
      const blob = await getFileBlob(itemPath);
      openViewer({
        name: item.name,
        path: itemPath,
        blob,
        onEdit: () => editTextFile(item.name, itemPath, {
          onSaved: () => (files.searchMode ? runSearch(files.searchTerm) : loadPath(files.path)),
        }),
        onDelete: () => deleteItems([item]),
      });
    } catch (error) {
      handleError(error);
    }
  }

  function newFile() {
    closeSpeedDial();
    promptModal({
      title: "📄 New text file",
      label: "File name",
      placeholder: "notes.txt",
      primaryLabel: "Next",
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
                  await uploadFile(joinPath(files.path, finalName), blob);
                  closeModal();
                  toast(`Created ${finalName}`);
                  loadPath(files.path);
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
    closeSpeedDial();
    promptModal({
      title: "📁 New folder",
      label: "Folder name",
      placeholder: "My folder",
      primaryLabel: "Create",
      onSubmit: async (name) => {
        if (!name) return;
        try {
          await api.mkdir(files.path, name);
          closeModal();
          toast(`Created folder ${name}`);
          loadPath(files.path);
        } catch (error) {
          handleError(error);
        }
      },
    });
  }

  function renameItem(item) {
    const itemPath = itemPathOf(item);
    promptModal({
      title: `✏️ Rename`,
      label: `New name for ${item.name}`,
      value: item.name,
      primaryLabel: "Rename",
      onSubmit: async (name) => {
        if (!name || name === item.name) { closeModal(); return; }
        try {
          await api.rename(itemPath, name);
          closeModal();
          toast("Renamed");
          files.searchMode ? runSearch(files.searchTerm) : loadPath(files.path);
        } catch (error) {
          handleError(error);
        }
      },
    });
  }

  function deleteItems(items) {
    const names = items.map((item) => item.name).join(", ");
    confirmModal({
      title: items.length === 1 ? `Delete ${items[0].name}?` : `Delete ${items.length} items?`,
      message: `These will be moved to the trash: <b>${esc(names)}</b>`,
      confirmLabel: "Move to trash",
      danger: true,
      onConfirm: async () => {
        let failures = 0;
        for (const item of items) {
          try {
            await api.remove(itemPathOf(item));
            files.selected.delete(itemPathOf(item));
          } catch {
            failures += 1;
          }
        }
        closeModal();
        if (failures === 0) toast("Moved to trash");
        else toast(`${failures} item(s) could not be deleted`, true);
        files.searchMode ? runSearch(files.searchTerm) : loadPath(files.path);
      },
    });
  }

  function moveItems(items) {
    closeSpeedDial();
    let pickerPath = "/";

    async function renderPicker() {
      const data = await api.list(pickerPath);
      const dirs = data.items.filter((entry) => entry.is_dir);
      const movingSelf = items.length === 1 && itemPathOf(items[0]) === pickerPath;
      const crumbHtml = crumbs(pickerPath)
        .map((crumb, index, arr) =>
          index === arr.length - 1
            ? `<b>${esc(crumb.name)}</b>`
            : `<a href="#" data-crumb="${esc(crumb.path)}">${esc(crumb.name)}</a>`)
        .join(" › ");
      $("modal-body").innerHTML = `
        <p class="muted">Moving ${items.length} item(s) — choose destination:</p>
        ${movingSelf ? '<p class="error">That is the folder being moved — pick another one.</p>' : ""}
        <div class="picker-path">${crumbHtml}</div>
        <ul class="picker-list">
          ${dirs.length === 0 ? '<li class="muted picker-empty">No subfolders here</li>' : ""}
          ${dirs.map((dir) => `<li data-dir="${esc(dir.name)}">📁 ${esc(dir.name)}</li>`).join("")}
        </ul>`;
      $("modal-body").querySelectorAll("a[data-crumb]").forEach((a) => {
        a.addEventListener("click", (event) => {
          event.preventDefault();
          pickerPath = a.dataset.crumb;
          renderPicker();
        });
      });
      $("modal-body").querySelectorAll("li[data-dir]").forEach((li) => {
        li.addEventListener("click", () => {
          pickerPath = joinPath(pickerPath, li.dataset.dir);
          renderPicker();
        });
      });
    }

    openModal({
      title: `📦 Move ${items.length} item(s)`,
      body: "",
      buttons: [
        {
          label: "Move here",
          primary: true,
          action: async () => {
            let failures = 0;
            for (const item of items) {
              try {
                await api.move(itemPathOf(item), item.name, pickerPath);
                files.selected.delete(itemPathOf(item));
              } catch {
                failures += 1;
              }
            }
            closeModal();
            if (failures === 0) toast("Moved");
            else toast(`${failures} item(s) could not be moved`, true);
            files.searchMode ? runSearch(files.searchTerm) : loadPath(files.path);
          },
        },
      ],
    });
    renderPicker().catch((error) => handleError(error));
  }

  async function shareItem(item) {
    const itemPath = itemPathOf(item);
    try {
      const data = await api.share(itemPath);
      openModal({
        title: `🔗 Share ${item.name}`,
        body: `
          <p class="muted">Anyone with this link can view it:</p>
          <input type="text" readonly value="${esc(data.url || "")}" id="share-url">
        `,
        buttons: [
          {
            label: "Copy link",
            primary: true,
            action: async () => {
              try {
                await navigator.clipboard.writeText(data.url || "");
                toast("Link copied");
              } catch {
                toast("Copy failed — select the text manually", true);
              }
              closeModal();
            },
          },
        ],
      });
    } catch (error) {
      handleError(error);
    }
  }

  function downloadZip(path, name) {
    const a = document.createElement("a");
    a.href = `/api/zip?path=${encodeURIComponent(path)}`;
    a.download = `${name}.zip`;
    a.click();
    toast(`Preparing ${name}.zip…`);
  }

  function uploadFiles(fileList) {
    closeSpeedDial();
    const filesArray = [...fileList];
    confirmModal({
      title: "⬆️ Upload",
      message: `Upload ${filesArray.length} file(s) to <b>${esc(files.path)}</b>?`,
      confirmLabel: "Upload",
      onConfirm: async () => {
        let failures = 0;
        for (const file of filesArray) {
          try {
            await uploadFile(joinPath(files.path, file.name), file);
          } catch {
            failures += 1;
          }
        }
        closeModal();
        if (failures === 0) toast("Upload complete");
        else toast(`${failures} upload(s) failed`, true);
        loadPath(files.path);
      },
    });
  }

  /* ---------- FAB / speed dial ---------- */

  function closeSpeedDial() {
    $("speed-dial").classList.add("hidden");
  }

  function setupFab() {
    $("fab").addEventListener("click", () => {
      $("speed-dial").classList.toggle("hidden");
    });
    $("sd-upload").addEventListener("click", () => { closeSpeedDial(); $("upload-input").click(); });
    $("sd-newfile").addEventListener("click", newFile);
    $("sd-newfolder").addEventListener("click", newFolder);
    document.addEventListener("click", (event) => {
      if (!$("speed-dial").contains(event.target) && !$("fab").contains(event.target)) closeSpeedDial();
    });
  }

  /* ---------- drag & drop ---------- */

  function setupDragDrop() {
    const dropOverlay = $("drop-overlay");
    let dragDepth = 0;
    document.addEventListener("dragenter", (event) => {
      if (![...event.dataTransfer.types].includes("Files")) return;
      dragDepth += 1;
      dropOverlay.classList.remove("hidden");
    });
    document.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropOverlay.classList.add("hidden");
    });
    document.addEventListener("dragover", (event) => event.preventDefault());
    document.addEventListener("drop", (event) => {
      event.preventDefault();
      dragDepth = 0;
      dropOverlay.classList.add("hidden");
      if (event.dataTransfer.files.length > 0) uploadFiles(event.dataTransfer.files);
    });
  }

  /* ---------- wiring ---------- */

  setupFab();
  setupDragDrop();

  $("refresh-btn").addEventListener("click", () => loadPath(files.path));
  $("upload-input").addEventListener("change", (event) => {
    if (event.target.files.length > 0) uploadFiles(event.target.files);
    event.target.value = "";
  });
  $("zip-btn").addEventListener("click", () => {
    downloadZip(files.path, files.path === "/" ? "DB" : files.path.split("/").pop());
  });

  $("sort-select").value = files.sort;
  $("sort-select").addEventListener("change", (event) => {
    files.sort = event.target.value;
    sessionStorage.setItem("sort", files.sort);
    renderList();
  });

  $("view-toggle").addEventListener("click", () => {
    files.viewMode = files.viewMode === "list" ? "grid" : "list";
    sessionStorage.setItem("viewMode", files.viewMode);
    renderList();
  });

  document.querySelectorAll("#category-chips .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      files.category = chip.dataset.cat;
      renderList();
    });
  });

  $("search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const term = $("search-input").value.trim();
    if (term) runSearch(term);
  });
  $("search-clear").addEventListener("click", () => loadPath(files.path));

  $("sel-clear-btn").addEventListener("click", () => {
    files.selected.clear();
    renderList();
  });

  function selectedItems() {
    return sortedItems().filter((item) => files.selected.has(itemPathOf(item)));
  }
  $("sel-delete-btn").addEventListener("click", () => {
    const items = selectedItems();
    if (items.length > 0) deleteItems(items);
  });
  $("sel-move-btn").addEventListener("click", () => {
    const items = selectedItems();
    if (items.length > 0) moveItems(items);
  });

  document.addEventListener("keydown", (event) => {
    if (document.getElementById("modal").open) return;
    if (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA" || event.target.tagName === "SELECT") return;
    if (event.key === "Delete" && files.selected.size > 0) {
      const items = selectedItems();
      if (items.length > 0) deleteItems(items);
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      for (const item of sortedItems()) files.selected.add(itemPathOf(item));
      renderList();
    }
  });

  return {
    loadPath,
    runSearch,
    handleError,
  };
}
