import { api, uploadFile, getFileBlob, AuthError } from "./api.js";
import { toast, esc, formatSize, openModal, closeModal, promptModal, confirmModal } from "./ui.js";
import { openViewer, editTextFile } from "./viewers.js";

export const files = {
  path: "/",
  items: [],
  searchMode: false,
  searchResults: [],
  selected: new Set(),
  sort: sessionStorage.getItem("sort") || "name-asc",
  viewMode: sessionStorage.getItem("viewMode") || "list",
};

export function initFiles({ onAuthFail, refreshBadges }) {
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

  function isImage(name) {
    return /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(name);
  }

  function sortedItems() {
    const items = [...(files.searchMode ? files.searchResults : files.items)];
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

  function renderSelectionBar() {
    const bar = $("selection-bar");
    bar.classList.toggle("hidden", files.selected.size === 0);
    $("selection-count").textContent = `${files.selected.size} selected`;
  }

  function itemActions(item) {
    const actions = document.createElement("div");
    actions.className = "actions";
    const add = (label, title, handler) => actions.appendChild(actionButton(label, title, handler));
    if (item.is_dir) {
      add("⬇️", "Download ZIP", () => downloadZip(joinPath(files.path, item.name), item.name));
      add("🔗", "Share link", () => shareItem(item));
    } else {
      add("👁️", "View", () => openFile(item));
      add("🔗", "Share link", () => shareItem(item));
    }
    add("✏️", "Rename", () => renameItem(item));
    add("📦", "Move", () => moveItems([item]));
    add("🗑️", "Delete", () => deleteItems([item]));
    return actions;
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

  function renderList() {
    const list = $("file-list");
    list.innerHTML = "";
    list.classList.toggle("grid", files.viewMode === "grid");
    const empty = $("empty-state");
    const items = sortedItems();
    empty.classList.toggle("hidden", items.length > 0);
    empty.textContent = files.searchMode
      ? `No results for “${files.searchTerm}”.`
      : "This folder is empty.";

    for (const item of items) {
      const itemPath = files.searchMode ? item.path : joinPath(files.path, item.name);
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

      const main = document.createElement("button");
      main.type = "button";
      main.className = "item-main";
      const icon = item.is_dir ? "📁" : isImage(item.name) ? "🖼️" : "📄";
      const meta = item.is_dir ? "" : formatSize(item.size);
      main.innerHTML = `
        <span class="icon">${icon}</span>
        <span class="item-text">
          <span class="item-name">${esc(item.name)}</span>
          ${meta ? `<span class="meta">${meta}</span>` : ""}
          ${files.searchMode ? `<span class="meta">${esc(itemPath)}</span>` : ""}
        </span>`;
      main.addEventListener("click", () => {
        if (item.is_dir) {
          if (files.searchMode) loadPath(itemPath);
          else loadPath(joinPath(files.path, item.name));
        } else {
          openFile(item);
        }
      });
      li.appendChild(main);

      if (files.viewMode === "grid" && isImage(item.name) && !files.searchMode) {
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

  async function loadPath(path) {
    setBusy(true);
    try {
      const data = await api.list(path);
      files.path = data.path;
      files.items = data.items;
      files.searchMode = false;
      files.selected.clear();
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

  function clearSearch() {
    loadPath(files.path || "/");
  }

  /* ---------- item operations ---------- */

  async function openFile(item) {
    const itemPath = files.searchMode ? item.path : joinPath(files.path, item.name);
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
        onMoved: () => (files.searchMode ? runSearch(files.searchTerm) : loadPath(files.path)),
      });
    } catch (error) {
      handleError(error);
    }
  }

  function newFile() {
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
    const itemPath = files.searchMode ? item.path : joinPath(files.path, item.name);
    promptModal({
      title: `✏️ Rename ${item.name}`,
      label: "New name",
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
      title: items.length === 1 ? `🗑️ Delete ${items[0].name}?` : `🗑️ Delete ${items.length} items?`,
      message: `This will move <b>${esc(names)}</b> to the Nextcloud trash.`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: async () => {
        let failures = 0;
        for (const item of items) {
          const itemPath = files.searchMode ? item.path : joinPath(files.path, item.name);
          try {
            await api.remove(itemPath);
            files.selected.delete(itemPath);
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
    let pickerPath = "/";

    async function renderPicker() {
      const data = await api.list(pickerPath);
      const dirs = data.items.filter((entry) => entry.is_dir);
      const movingSelf = items.length === 1 && (files.searchMode ? items[0].path : joinPath(files.path, items[0].name)) === pickerPath;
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
              const itemPath = files.searchMode ? item.path : joinPath(files.path, item.name);
              try {
                await api.move(itemPath, item.name, pickerPath);
                files.selected.delete(itemPath);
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
    const itemPath = files.searchMode ? item.path : joinPath(files.path, item.name);
    try {
      const data = await api.share(itemPath);
      openModal({
        title: `🔗 Share ${item.name}`,
        body: `
          <p class="muted">Anyone with this link can view the file:</p>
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
    const url = `/api/zip?path=${encodeURIComponent(path)}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}.zip`;
    a.click();
    toast(`Preparing ${name}.zip…`);
  }

  function uploadFiles(fileList) {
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

  function handleError(error) {
    closeModal();
    if (error instanceof AuthError) {
      toast(error.message, true);
      onAuthFail();
      return;
    }
    toast(error.message || "Something went wrong", true);
  }

  /* ---------- drag & drop ---------- */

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

  /* ---------- wiring ---------- */

  $("refresh-btn").addEventListener("click", () => loadPath(files.path));
  $("newfile-btn").addEventListener("click", newFile);
  $("newfolder-btn").addEventListener("click", newFolder);
  $("upload-btn").addEventListener("click", () => $("upload-input").click());
  $("upload-input").addEventListener("change", (event) => {
    if (event.target.files.length > 0) uploadFiles(event.target.files);
    event.target.value = "";
  });
  $("zip-btn").addEventListener("click", () => downloadZip(files.path, files.path === "/" ? "DB" : files.path.split("/").pop()));
  $("sort-select").value = files.sort;
  $("sort-select").addEventListener("change", (event) => {
    files.sort = event.target.value;
    sessionStorage.setItem("sort", files.sort);
    renderList();
  });
  $("view-toggle").addEventListener("click", () => {
    files.viewMode = files.viewMode === "list" ? "grid" : "list";
    sessionStorage.setItem("viewMode", files.viewMode);
    $("view-toggle").textContent = files.viewMode === "list" ? "▦" : "☰";
    renderList();
  });
  $("view-toggle").textContent = files.viewMode === "list" ? "▦" : "☰";

  $("search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const term = $("search-input").value.trim();
    if (term) runSearch(term);
  });
  $("search-clear").addEventListener("click", clearSearch);

  $("sel-clear-btn").addEventListener("click", () => {
    files.selected.clear();
    renderList();
  });
  $("sel-delete-btn").addEventListener("click", () => {
    const items = sortedItems().filter((item) => {
      const itemPath = files.searchMode ? item.path : joinPath(files.path, item.name);
      return files.selected.has(itemPath);
    });
    if (items.length > 0) deleteItems(items);
  });
  $("sel-move-btn").addEventListener("click", () => {
    const items = sortedItems().filter((item) => {
      const itemPath = files.searchMode ? item.path : joinPath(files.path, item.name);
      return files.selected.has(itemPath);
    });
    if (items.length > 0) moveItems(items);
  });

  document.addEventListener("keydown", (event) => {
    if (document.getElementById("modal").open) return;
    if (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA") return;
    if (event.key === "F2") {
      const first = sortedItems()[0];
      if (first && !first.is_dir) renameItem(first);
    } else if (event.key === "Delete" && files.selected.size > 0) {
      const items = sortedItems().filter((item) => {
        const itemPath = files.searchMode ? item.path : joinPath(files.path, item.name);
        return files.selected.has(itemPath);
      });
      deleteItems(items);
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      for (const item of sortedItems()) {
        files.selected.add(files.searchMode ? item.path : joinPath(files.path, item.name));
      }
      renderList();
    }
  });

  return {
    loadPath,
    runSearch,
    clearSearch,
    handleError,
  };
}
