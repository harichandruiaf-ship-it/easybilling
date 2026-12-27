/**
 * App-wide confirmation dialog (Proceed / Cancel).
 * @param {string} message
 * @param {{ title?: string, confirmLabel?: string, cancelLabel?: string, danger?: boolean }} [options]
 * @returns {Promise<boolean>}
 */
export function confirmAction(message, options = {}) {
  const {
    title = "Please confirm",
    confirmLabel = "Proceed",
    cancelLabel = "Cancel",
    danger = false,
  } = options;

  ensureConfirmModal();
  const modal = document.getElementById("app-confirm-modal");
  const titleEl = document.getElementById("app-confirm-title-text");
  const msgEl = document.getElementById("app-confirm-message");
  const okBtn = document.getElementById("app-confirm-ok");
  const cancelBtn = document.getElementById("app-confirm-cancel");
  if (!modal || !msgEl || !okBtn || !cancelBtn) return Promise.resolve(false);

  if (titleEl) titleEl.textContent = title;
  msgEl.textContent = message;
  okBtn.textContent = confirmLabel;
  cancelBtn.textContent = cancelLabel;
  okBtn.classList.toggle("btn-danger", danger);
  okBtn.classList.toggle("btn-primary", !danger);

  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    document.body.classList.add("modal-open");
    const finish = (result) => {
      modal.classList.add("hidden");
      modal.setAttribute("aria-hidden", "true");
      document.body.classList.remove("modal-open");
      document.removeEventListener("keydown", onKey, true);
      okBtn.removeEventListener("click", onOk);
      cancelBtn.removeEventListener("click", onCancel);
      backdrop?.removeEventListener("click", onCancel);
      if (prevFocus && typeof prevFocus.focus === "function") {
        requestAnimationFrame(() => prevFocus.focus());
      }
      resolve(result);
    };
    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      } else if (e.key === "Tab") {
        const focusable = [cancelBtn, okBtn];
        const idx = focusable.indexOf(document.activeElement);
        e.preventDefault();
        if (e.shiftKey) {
          focusable[idx <= 0 ? focusable.length - 1 : idx - 1].focus();
        } else {
          focusable[(idx + 1) % focusable.length].focus();
        }
      } else if (e.key === "Enter") {
        if (document.activeElement === cancelBtn) {
          e.preventDefault();
          finish(false);
        } else if (document.activeElement !== okBtn) {
          e.preventDefault();
          finish(true);
        }
      }
    };
    const backdrop = document.getElementById("app-confirm-backdrop");
    okBtn.addEventListener("click", onOk);
    cancelBtn.addEventListener("click", onCancel);
    backdrop?.addEventListener("click", onCancel);
    document.addEventListener("keydown", onKey, true);

    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    requestAnimationFrame(() => cancelBtn.focus());
  });
}

function ensureConfirmModal() {
  if (document.getElementById("app-confirm-modal")) return;
  const wrap = document.createElement("div");
  wrap.id = "app-confirm-modal";
  wrap.className = "customer-edit-modal app-confirm-modal hidden";
  wrap.setAttribute("aria-hidden", "true");
  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-modal", "true");
  wrap.setAttribute("aria-labelledby", "app-confirm-title");
  wrap.innerHTML = `
    <div class="customer-edit-backdrop" id="app-confirm-backdrop" tabindex="-1"></div>
    <div class="customer-edit-panel card form-block app-confirm-panel">
      <h2 id="app-confirm-title" class="modal-heading">
        <span class="modal-heading-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
        </span>
        <span class="modal-heading-text" id="app-confirm-title-text">Please confirm</span>
      </h2>
      <p class="app-confirm-message" id="app-confirm-message"></p>
      <div class="btn-row wrap app-confirm-actions">
        <button type="button" class="btn btn-secondary" id="app-confirm-cancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="app-confirm-ok">Proceed</button>
      </div>
    </div>
  `;
  document.body.appendChild(wrap);
}
