import { getFileBlob, uploadFile } from "./api.js";
import { esc, formatSize, openModal, closeModal, confirmModal, toast } from "./ui.js";

const TEXT_RE = /\.(txt|md|log|csv|json|xml|yml|yaml|ini|cfg|conf|py|js|css|html|htm|sh|bat|toml|env)$/i;
const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;

let currentObjectUrl = null;

function revoke() {
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = null;
  }
}

export function isTextFile(name) {
  return TEXT_RE.test(name);
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function openViewer({ name, path, blob, onEdit, onDelete, onMoved }) {
  revoke();
  let body = "";
  const buttons = [
    { label: "⬇️ Download", action: () => downloadBlob(blob, name) },
  ];

  if (IMAGE_RE.test(name)) {
    currentObjectUrl = URL.createObjectURL(blob);
    body = `<img class="viewer-image" src="${currentObjectUrl}" alt="${esc(name)}">`;
  } else if (/\.pdf$/i.test(name)) {
    currentObjectUrl = URL.createObjectURL(blob);
    body = `<object class="viewer-pdf" data="${currentObjectUrl}" type="application/pdf"></object>`;
    buttons.unshift({ label: "Open in tab", action: () => window.open(currentObjectUrl, "_blank") });
  } else if (TEXT_RE.test(name) || (blob.type || "").startsWith("text/")) {
    return blob.text().then((text) => {
      openModal({
        title: `📄 ${name}`,
        body: `<div class="file-content">${esc(text)}</div>`,
        buttons: [
          { label: "⬇️ Download", action: () => downloadBlob(blob, name) },
          { label: "✏️ Edit", action: () => { if (onEdit) onEdit(); } },
          { label: "Close", action: closeModal },
        ],
      });
    });
  } else {
    body = `<p class="muted">${esc(name)} — ${formatSize(blob.size)}</p>
            <p class="muted">No preview available for this file type.</p>`;
  }

  if (onDelete) {
    buttons.push({ label: "🗑️ Delete", style: "danger", action: () => onDelete() });
  }
  buttons.push({ label: "Close", action: () => { revoke(); closeModal(); } });

  openModal({ title: name, body, wide: true, buttons });
}

export function editTextFile(name, path, { onSaved }) {
  closeModal();
  getFileBlob(path)
    .then((blob) => blob.text())
    .then((text) => {
      openModal({
        title: `✏️ ${name}`,
        body: `<textarea id="edit-area">${esc(text)}</textarea>`,
        buttons: [
          {
            label: "💾 Save",
            primary: true,
            submit: true,
            action: async () => {
              try {
                const content = document.getElementById("edit-area")?.value ?? "";
                const newBlob = new Blob([content], { type: "text/plain" });
                await uploadFile(path, newBlob);
                closeModal();
                toast(`Saved ${name}`);
                if (onSaved) onSaved();
              } catch (error) {
                toast(error.message || "Save failed", true);
              }
            },
          },
        ],
      });
    })
    .catch((error) => toast(error.message || "Could not open file", true));
}

export function confirmDelete(name, onDelete) {
  confirmModal({
    title: `🗑️ Delete ${name}?`,
    message: `This will move <b>${esc(name)}</b> to the Nextcloud trash.`,
    confirmLabel: "Delete",
    danger: true,
    onConfirm: onDelete,
  });
}
