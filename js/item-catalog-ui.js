/**
 * Item Catalog modal & `<datalist>` autocomplete wiring for `#view-create`.
 */
import { listItems, addItem, updateItem, archiveItem } from "./items.js";
import { showToast, showValidationToast } from "./toast.js";
import { confirmAction } from "./confirm-dialog.js";

/** @type {Array<object>} */
let cachedItems = [];
let editingItemId = null;

export function clearItemCatalogCache() {
  cachedItems = [];
  editingItemId = null;
  const dl = document.getElementById("invoice-item-catalog-list");
  if (dl) dl.innerHTML = "";
}

function populateDatalist(escapeHtml) {
  const dl = document.getElementById("invoice-item-catalog-list");
  if (!dl) return;
  dl.innerHTML = cachedItems
    .map((it) => `<option value="${escapeHtml(it.name || "")}">${escapeHtml(it.hsn ? `HSN ${it.hsn} · ₹${it.rate}` : `₹${it.rate}`)}</option>`)
    .join("");
}

function findItemByName(name) {
  const needle = String(name || "").trim().toLowerCase();
  if (!needle) return null;
  return cachedItems.find((it) => String(it.name || "").trim().toLowerCase() === needle) || null;
}

export function setupItemCatalogUI({ getDb, getUid, escapeHtml }) {
  const openBtn = document.getElementById("btn-open-item-catalog");
  const modal = document.getElementById("item-catalog-modal");
  const backdrop = document.getElementById("item-catalog-backdrop");
  const closeBtn = document.getElementById("btn-item-catalog-close");
  const form = document.getElementById("form-item-catalog");
  const listEl = document.getElementById("item-catalog-list");
  const searchEl = document.getElementById("item-catalog-search");
  const errEl = document.getElementById("item-catalog-error");
  const saveBtn = document.getElementById("btn-item-catalog-save");
  const cancelEditBtn = document.getElementById("btn-item-catalog-cancel-edit");
  const tbody = document.getElementById("items-tbody");

  let lastTrigger = null;

  function resetForm() {
    editingItemId = null;
    form?.reset();
    const u = document.getElementById("item-cat-unit");
    if (u) u.value = "Kgs";
    if (saveBtn) saveBtn.textContent = "Add item to catalog";
    cancelEditBtn?.classList.add("hidden");
    if (errEl) errEl.textContent = "";
  }

  function renderList() {
    if (!listEl) return;
    const q = String(searchEl?.value || "").trim().toLowerCase();
    const rows = q
      ? cachedItems.filter(
          (it) =>
            String(it.name || "").toLowerCase().includes(q) ||
            String(it.hsn || "").toLowerCase().includes(q)
        )
      : cachedItems;
    if (!rows.length) {
      listEl.innerHTML = `<p class="muted small">${q ? "No items match your search." : "No saved items yet. Add your frequent products/services above for 1-click autofill when billing."}</p>`;
      return;
    }
    listEl.innerHTML = rows
      .map(
        (it) => `<div class="item-catalog-row" data-id="${escapeHtml(it.id)}">
          <div class="item-catalog-info">
            <strong>${escapeHtml(it.name)}</strong>
            <span class="muted small">${it.hsn ? `HSN ${escapeHtml(it.hsn)} · ` : ""}₹${Number(it.rate || 0).toFixed(2)} / ${escapeHtml(it.unit || "Kgs")}</span>
          </div>
          <div class="item-catalog-actions">
            <button type="button" class="btn btn-secondary btn-small" data-action="use">Use</button>
            <button type="button" class="btn btn-secondary btn-small" data-action="edit">Edit</button>
            <button type="button" class="btn btn-ghost btn-small" data-action="archive" aria-label="Archive ${escapeHtml(it.name)}">Archive</button>
          </div>
        </div>`
      )
      .join("");
  }

  async function refresh() {
    const db = getDb();
    const uid = getUid();
    if (!db || !uid) return;
    try {
      cachedItems = await listItems(db, uid);
      populateDatalist(escapeHtml);
      renderList();
    } catch (ex) {
      console.error("[item-catalog]", ex);
      if (errEl) errEl.textContent = ex?.message || "Could not load item catalog.";
    }
  }

  function openModal() {
    if (!modal) return;
    lastTrigger = document.activeElement;
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    void refresh();
    requestAnimationFrame(() => document.getElementById("item-cat-name")?.focus());
  }

  function closeModal() {
    if (!modal) return;
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
    resetForm();
    if (lastTrigger && typeof lastTrigger.focus === "function") {
      requestAnimationFrame(() => lastTrigger.focus());
    }
  }

  openBtn?.addEventListener("click", openModal);
  closeBtn?.addEventListener("click", closeModal);
  backdrop?.addEventListener("click", closeModal);
  cancelEditBtn?.addEventListener("click", resetForm);
  searchEl?.addEventListener("input", renderList);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
      e.preventDefault();
      closeModal();
    }
  });

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const db = getDb();
    const uid = getUid();
    if (!db || !uid) return;
    if (errEl) errEl.textContent = "";

    const name = String(document.getElementById("item-cat-name")?.value || "").trim();
    const hsn = String(document.getElementById("item-cat-hsn")?.value || "").trim();
    const unit = String(document.getElementById("item-cat-unit")?.value || "Kgs").trim() || "Kgs";
    const rateRaw = parseFloat(document.getElementById("item-cat-rate")?.value || "0");
    if (!name) {
      showValidationToast("Enter an item name.", { errEl });
      return;
    }
    if (!Number.isFinite(rateRaw) || rateRaw < 0) {
      showValidationToast("Enter a valid non-negative rate.", { errEl });
      return;
    }
    try {
      if (editingItemId) {
        await updateItem(db, editingItemId, { name, hsn, unit, rate: rateRaw });
        showToast("Item updated.");
      } else {
        await addItem(db, uid, { name, hsn, unit, rate: rateRaw });
        showToast("Item added to catalog.");
      }
      resetForm();
      await refresh();
    } catch (ex) {
      showValidationToast(ex?.message || "Could not save item.", { errEl });
    }
  });

  listEl?.addEventListener("click", async (e) => {
    const btn = e.target.closest?.("button[data-action]");
    if (!btn) return;
    const rowEl = btn.closest(".item-catalog-row");
    const id = rowEl?.getAttribute("data-id");
    const item = cachedItems.find((x) => x.id === id);
    if (!item) return;
    const action = btn.getAttribute("data-action");

    if (action === "edit") {
      editingItemId = item.id;
      document.getElementById("item-cat-name").value = item.name || "";
      document.getElementById("item-cat-hsn").value = item.hsn || "";
      document.getElementById("item-cat-unit").value = item.unit || "Kgs";
      document.getElementById("item-cat-rate").value = String(item.rate ?? 0);
      if (saveBtn) saveBtn.textContent = "Update item";
      cancelEditBtn?.classList.remove("hidden");
      document.getElementById("item-cat-name")?.focus();
      return;
    }

    if (action === "archive") {
      const ok = await confirmAction(`Archive "${item.name}"? Past invoices remain unchanged.`, {
        title: "Archive item?",
        confirmLabel: "Archive",
        cancelLabel: "Cancel",
      });
      if (!ok) return;
      try {
        await archiveItem(getDb(), item.id);
        showToast("Item archived.");
        await refresh();
      } catch (ex) {
        showToast(ex?.message || "Could not archive item.", { type: "error" });
      }
      return;
    }

    if (action === "use") {
      if (tbody) {
        // Fill first blank row or trigger Add item
        let targetRow = [...tbody.querySelectorAll("tr")].find(
          (tr) => !tr.querySelector(".inv-item-name")?.value.trim()
        );
        if (!targetRow) {
          document.getElementById("btn-add-item")?.click();
          const allRows = tbody.querySelectorAll("tr");
          targetRow = allRows[allRows.length - 1];
        }
        if (targetRow) {
          targetRow.querySelector(".inv-item-name").value = item.name || "";
          targetRow.querySelector(".inv-hsn").value = item.hsn || "";
          targetRow.querySelector(".inv-per").value = item.unit || "Kgs";
          const rateEl = targetRow.querySelector(".inv-rate");
          rateEl.value = String(item.rate ?? 0);
          rateEl.dispatchEvent(new Event("input", { bubbles: true }));
          showToast(`Added "${item.name}" to invoice.`);
        }
      }
      closeModal();
    }
  });

  // Autofill HSN, Unit, Rate when picking an item from datalist inside #items-tbody
  tbody?.addEventListener("change", (e) => {
    const input = e.target;
    if (!input?.classList?.contains("inv-item-name")) return;
    const item = findItemByName(input.value);
    if (!item) return;
    const tr = input.closest("tr");
    if (!tr) return;
    const hsnEl = tr.querySelector(".inv-hsn");
    const perEl = tr.querySelector(".inv-per");
    const rateEl = tr.querySelector(".inv-rate");
    if (hsnEl && !hsnEl.value.trim() && item.hsn) hsnEl.value = item.hsn;
    if (perEl && item.unit) perEl.value = item.unit;
    if (rateEl && (Number(rateEl.value) === 0 || !rateEl.value.trim())) {
      rateEl.value = String(item.rate ?? 0);
      rateEl.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });

  // Lazy preload catalog when user focuses an item input
  tbody?.addEventListener("focusin", () => {
    if (!cachedItems.length && getUid()) {
      void refresh();
    }
  });
}
