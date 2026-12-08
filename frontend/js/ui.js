const modal = document.getElementById("modal");
const modalTitle = document.getElementById("modal-title");
const modalBody = document.getElementById("modal-body");
const modalButtons = document.getElementById("modal-buttons");
const modalForm = document.getElementById("modal-form");

let toastTimer = null;

export function toast(message, isError = false) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.toggle("toast-error", isError);
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), isError ? 5000 : 2500);
}

export function esc(text) {
  const div = document.createElement("div");
  div.textContent = text ?? "";
  return div.innerHTML;
}

export function formatSize(bytes) {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function openModal({ title, body, buttons }) {
  modalTitle.textContent = title;
  modalBody.innerHTML = body || "";
  modalButtons.innerHTML = "";
  for (const spec of buttons) {
    const btn = document.createElement("button");
    btn.type = spec.submit ? "submit" : "button";
    btn.className = `btn ${spec.style || (spec.primary ? "primary" : "ghost")}`;
    btn.textContent = spec.label;
    if (!spec.submit) btn.addEventListener("click", spec.action);
    modalButtons.appendChild(btn);
  }
  if (!buttons.some((b) => b.submit)) {
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn ghost";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", closeModal);
    modalButtons.appendChild(cancel);
  }
  modal.showModal();
}

export function closeModal() {
  modal.close();
}

modalForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const submit = modalButtons.querySelector('button[type="submit"]');
  if (submit) submit.click();
});

document.getElementById("modal").addEventListener("click", (event) => {
  if (event.target === modal) closeModal();
});

export function promptModal({ title, label, value = "", placeholder = "", onSubmit, primaryLabel = "OK" }) {
  openModal({
    title,
    body: `
      <label>${esc(label)}</label>
      <input id="modal-input" type="text" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">
    `,
    buttons: [
      {
        label: primaryLabel,
        primary: true,
        submit: true,
        action: () => {
          const input = document.getElementById("modal-input");
          onSubmit(input ? input.value.trim() : "");
        },
      },
    ],
  });
  document.getElementById("modal-input")?.focus();
}

export function confirmModal({ title, message, confirmLabel = "Confirm", danger = false, onConfirm }) {
  openModal({
    title,
    body: `<p>${message}</p>`,
    buttons: [
      {
        label: confirmLabel,
        style: danger ? "danger" : "primary",
        submit: true,
        action: onConfirm,
      },
    ],
  });
}
