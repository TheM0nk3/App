import { api } from "./api.js";
import { toast, esc, formatSize, formatDate, confirmModal } from "./ui.js";

const $ = (id) => document.getElementById(id);

function setBusy(busy) {
  $("trash-spinner").classList.toggle("hidden", !busy);
}

function renderTrash(items) {
  const list = $("trash-list");
  list.innerHTML = "";
  $("trash-empty").classList.toggle("hidden", items.length > 0);
  for (const item of items) {
    const li = document.createElement("li");

    const main = document.createElement("div");
    main.className = "item-main";
    const icon = item.is_dir ? "📁" : "📄";
    const deleted = formatDate(item.deletion_time);
    main.innerHTML = `
      <span class="icon">${icon}</span>
      <span class="item-text">
        <span class="item-name">${esc(item.name)}</span>
        <span class="meta">from ${esc(item.original_location)}${deleted ? ` • deleted ${esc(deleted)}` : ""}${item.size != null ? ` • ${formatSize(item.size)}` : ""}</span>
      </span>`;
    li.appendChild(main);

    const actions = document.createElement("div");
    actions.className = "actions";

    const restore = document.createElement("button");
    restore.type = "button";
    restore.className = "btn ghost small";
    restore.textContent = "♻️ Restore";
    restore.addEventListener("click", async () => {
      try {
        await api.trashRestore(item.trash_name);
        toast(`Restored ${item.name}`);
        load();
      } catch (error) {
        toast(error.message || "Restore failed", true);
      }
    });
    actions.appendChild(restore);

    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn ghost small";
    del.textContent = "🗑️";
    del.title = "Delete permanently";
    del.addEventListener("click", () => {
      confirmModal({
        title: "Delete permanently?",
        message: `<b>${esc(item.name)}</b> will be gone forever.`,
        confirmLabel: "Delete forever",
        danger: true,
        onConfirm: async () => {
          try {
            await api.trashDelete(item.trash_name);
            toast("Deleted");
            load();
          } catch (error) {
            toast(error.message || "Delete failed", true);
          }
        },
      });
    });
    actions.appendChild(del);

    li.appendChild(actions);
    list.appendChild(li);
  }
}

export async function load() {
  setBusy(true);
  try {
    const data = await api.trashList();
    renderTrash(data.items);
  } catch (error) {
    toast(error.message || "Could not load trash", true);
    $("trash-empty").classList.remove("hidden");
  } finally {
    setBusy(false);
  }
}

export function initTrash() {
  $("trash-refresh-btn").addEventListener("click", load);
  $("trash-purge-btn").addEventListener("click", () => {
    confirmModal({
      title: "🔥 Empty trash?",
      message: "Everything in the trash will be deleted permanently.",
      confirmLabel: "Empty trash",
      danger: true,
      onConfirm: async () => {
        try {
          await api.trashPurge();
          toast("Trash emptied");
          load();
        } catch (error) {
          toast(error.message || "Could not empty trash", true);
        }
      },
    });
  });
}
