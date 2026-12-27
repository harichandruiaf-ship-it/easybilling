/**
 * Global search across pages, invoices, customers, and quick orders.
 */
import { listCustomers } from "./customers.js";
import { listInvoicesForUser, listDeletedInvoicesForUser } from "./invoices.js";
import { listOpenQuickOrders } from "./quick-orders.js";

const PAGE_ACTIONS = [
  { id: "page-dashboard", label: "Dashboard", hint: "Billing overview and charts", href: "#/dashboard", keywords: "home overview kpi charts" },
  { id: "page-reports", label: "Reports", hint: "Period reports, PDF and CSV", href: "#/reports", keywords: "analytics export pdf csv" },
  { id: "page-create", label: "New GST invoice", hint: "Create a tax invoice", href: "#/create", keywords: "bill create new invoice" },
  { id: "page-history", label: "Invoice register", hint: "Search and filter saved invoices", href: "#/history", keywords: "invoices history list zip" },
  { id: "page-quick-orders", label: "Quick orders", hint: "Draft orders to bill later", href: "#/quick-orders", keywords: "reminder order draft" },
  { id: "page-customers", label: "Customers", hint: "Buyers, outstanding, payments", href: "#/customers", keywords: "parties buyers outstanding payment" },
  { id: "page-settings", label: "Business settings", hint: "Seller GST, bank, terms", href: "#/settings", keywords: "profile gstin rates bank" },
  { id: "page-about", label: "About", hint: "About Easy Billing", href: "#/about", keywords: "info product" },
  { id: "page-help", label: "Help centre", hint: "Features, workflows, FAQs", href: "#/help", keywords: "faq guide docs support" },
  { id: "page-add-customer", label: "Add customer", hint: "Open customers and add", href: "#/customers", keywords: "new buyer party" },
];

const CACHE_TTL_MS = 45_000;
const DEBOUNCE_MS = 200;
const MAX_PER_GROUP = 6;

/**
 * @param {{
 *   getDb: () => import('firebase/firestore').Firestore,
 *   getUid: () => string | undefined,
 *   escapeHtml: (s: string) => string,
 * }} opts
 */
export function setupGlobalSearch(opts) {
  const input = document.getElementById("global-search-input");
  const panel = document.getElementById("global-search-results");
  const wrap = document.getElementById("app-global-search");
  if (!input || !panel || !wrap) return;

  let debounceTimer = null;
  let activeIndex = -1;
  let currentItems = [];
  let cache = { at: 0, uid: "", invoices: [], deleted: [], customers: [], quickOrders: [] };
  let loadPromise = null;

  function invalidate() {
    cache = { at: 0, uid: "", invoices: [], deleted: [], customers: [], quickOrders: [] };
  }

  function closePanel() {
    panel.classList.add("hidden");
    panel.innerHTML = "";
    activeIndex = -1;
    currentItems = [];
    input.setAttribute("aria-expanded", "false");
  }

  function openPanel() {
    panel.classList.remove("hidden");
    input.setAttribute("aria-expanded", "true");
  }

  function norm(s) {
    return String(s ?? "")
      .trim()
      .toLowerCase();
  }

  function matches(blob, q) {
    const query = norm(q);
    if (!query) return false;
    const b = norm(blob);
    return query.split(/\s+/).filter(Boolean).every((t) => b.includes(t));
  }

  async function ensureIndex() {
    const uid = opts.getUid?.();
    const db = opts.getDb?.();
    if (!uid || !db) return null;
    const now = Date.now();
    if (cache.uid === uid && now - cache.at < CACHE_TTL_MS) return cache;
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
      const [customers, invoices, deleted, quickOrders] = await Promise.all([
        listCustomers(db, uid).catch(() => []),
        listInvoicesForUser(db, uid).catch(() => []),
        listDeletedInvoicesForUser(db, uid).catch(() => []),
        listOpenQuickOrders(db, uid).catch(() => []),
      ]);
      cache = {
        at: Date.now(),
        uid,
        customers: Array.isArray(customers) ? customers : [],
        invoices: Array.isArray(invoices) ? invoices : [],
        deleted: Array.isArray(deleted) ? deleted : [],
        quickOrders: Array.isArray(quickOrders) ? quickOrders : [],
      };
      return cache;
    })();

    try {
      return await loadPromise;
    } finally {
      loadPromise = null;
    }
  }

  function buildResults(q, index) {
    const items = [];
    const pages = PAGE_ACTIONS.filter((p) => matches(`${p.label} ${p.hint} ${p.keywords}`, q)).slice(0, MAX_PER_GROUP);
    for (const p of pages) {
      items.push({
        type: "page",
        id: p.id,
        label: p.label,
        meta: p.hint,
        href: p.href,
      });
    }

    if (!index) return items;

    const custHits = index.customers
      .filter((c) =>
        matches(
          [c.name, c.phone, c.address, c.gstin, c.buyerPan, c.buyerEmail, c.stateName, c.consigneeName].join(" "),
          q
        )
      )
      .slice(0, MAX_PER_GROUP);
    for (const c of custHits) {
      const bal = Number(c.outstandingBalance) || 0;
      items.push({
        type: "customer",
        id: `cust-${c.id}`,
        label: c.name || "Customer",
        meta: `${c.phone || "No phone"}${bal ? ` · Outstanding ₹ ${bal.toFixed(2)}` : ""}`,
        href: `#/create?customer=${encodeURIComponent(c.id)}`,
      });
    }

    const invLive = index.invoices
      .filter((inv) =>
        matches(
          [
            inv.invoiceNumber,
            inv.customerName,
            inv.buyerGstin,
            inv.buyerPan,
            inv.referenceNo,
            inv.paymentStatus,
            inv.placeOfSupply,
            inv.hsnSearchBlob,
            inv.itemsSummary,
          ].join(" "),
          q
        )
      )
      .slice(0, MAX_PER_GROUP);
    for (const inv of invLive) {
      items.push({
        type: "invoice",
        id: `inv-${inv.id}`,
        label: inv.invoiceNumber || inv.id,
        meta: `${inv.customerName || "—"} · ₹ ${Number(inv.total || 0).toFixed(2)} · ${inv.paymentStatus || ""}`,
        href: `#/invoice/${encodeURIComponent(inv.id)}`,
      });
    }

    const invDel = index.deleted
      .filter((inv) =>
        matches([inv.invoiceNumber, inv.customerName, inv.buyerGstin, "deleted"].join(" "), q)
      )
      .slice(0, 3);
    for (const inv of invDel) {
      items.push({
        type: "invoice-deleted",
        id: `del-${inv.id}`,
        label: `${inv.invoiceNumber || inv.id} (deleted)`,
        meta: inv.customerName || "Archived invoice",
        href: `#/invoice-deleted/${encodeURIComponent(inv.id)}`,
      });
    }

    const qoHits = index.quickOrders
      .filter((o) =>
        matches(
          [
            o.customerName,
            o.customerPhone,
            o.memo,
            ...(Array.isArray(o.lines) ? o.lines.map((l) => l.productName) : []),
          ].join(" "),
          q
        )
      )
      .slice(0, MAX_PER_GROUP);
    for (const o of qoHits) {
      items.push({
        type: "quick-order",
        id: `qo-${o.id}`,
        label: o.customerName || "Quick order",
        meta: `Due ${o.sendDate || "—"} · Open reminder`,
        href: `#/create?quickOrder=${encodeURIComponent(o.id)}`,
      });
    }

    // Shortcut: open register with this query prefilled
    if (q.trim().length >= 2) {
      items.push({
        type: "action",
        id: "action-history-search",
        label: `Search invoices for “${q.trim()}”`,
        meta: "Open invoice register with this search",
        href: `#/history?q=${encodeURIComponent(q.trim())}`,
      });
      items.push({
        type: "action",
        id: "action-customers-search",
        label: `Search customers for “${q.trim()}”`,
        meta: "Open customers with this search",
        href: `#/customers?q=${encodeURIComponent(q.trim())}`,
      });
    }

    return items;
  }

  function typeLabel(type) {
    switch (type) {
      case "page":
        return "Page";
      case "customer":
        return "Customer";
      case "invoice":
        return "Invoice";
      case "invoice-deleted":
        return "Deleted";
      case "quick-order":
        return "Quick order";
      case "action":
        return "Action";
      default:
        return "Result";
    }
  }

  function renderPanel(items, statusHtml = "") {
    currentItems = items;
    activeIndex = items.length ? 0 : -1;
    const esc = opts.escapeHtml;
    if (!items.length && !statusHtml) {
      panel.innerHTML = `<p class="global-search-empty muted">No matches. Try an invoice number, customer name, or page (e.g. Reports).</p>`;
      openPanel();
      return;
    }
    const rows = items
      .map((item, i) => {
        return `<button type="button" class="global-search-item${i === 0 ? " is-active" : ""}" role="option" aria-selected="${i === 0 ? "true" : "false"}" data-index="${i}" id="global-search-opt-${i}">
          <span class="global-search-item-type">${esc(typeLabel(item.type))}</span>
          <span class="global-search-item-body">
            <span class="global-search-item-label">${esc(item.label)}</span>
            <span class="global-search-item-meta muted small">${esc(item.meta || "")}</span>
          </span>
        </button>`;
      })
      .join("");
    panel.innerHTML = `${statusHtml || ""}${rows}`;
    if (items.length) {
      input.setAttribute("aria-activedescendant", "global-search-opt-0");
    } else {
      input.removeAttribute("aria-activedescendant");
    }
    openPanel();
    panel.querySelectorAll(".global-search-item").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-index"));
        goTo(idx);
      });
    });
  }

  function setActive(idx) {
    if (!currentItems.length) return;
    activeIndex = ((idx % currentItems.length) + currentItems.length) % currentItems.length;
    panel.querySelectorAll(".global-search-item").forEach((el, i) => {
      const selected = i === activeIndex;
      el.classList.toggle("is-active", selected);
      el.setAttribute("aria-selected", selected ? "true" : "false");
    });
    input.setAttribute("aria-activedescendant", `global-search-opt-${activeIndex}`);
    panel.querySelector(`.global-search-item[data-index="${activeIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function goTo(idx) {
    const item = currentItems[idx];
    if (!item?.href) return;
    closePanel();
    input.blur();
    if (item.id === "page-add-customer") {
      window.location.hash = "#/customers";
      setTimeout(() => {
        document.getElementById("cust-name")?.focus();
        document.getElementById("form-customer")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
      return;
    }
    if (item.href.startsWith("#/history?q=")) {
      const q = new URLSearchParams(item.href.split("?")[1] || "").get("q") || "";
      try {
        sessionStorage.setItem("easybilling_pending_hist_q", q);
      } catch (_) {
        /* ignore */
      }
      window.location.hash = "#/history";
      setTimeout(() => {
        const hist = document.getElementById("hist-search");
        if (hist) {
          hist.value = q;
          hist.dispatchEvent(new Event("input", { bubbles: true }));
          document.getElementById("btn-history-apply")?.click();
        }
      }, 150);
      return;
    }
    if (item.href.startsWith("#/customers?q=")) {
      const q = new URLSearchParams(item.href.split("?")[1] || "").get("q") || "";
      window.location.hash = "#/customers";
      queueMicrotask(() => {
        const cs = document.getElementById("customers-search");
        if (cs) {
          cs.value = q;
          cs.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
      return;
    }
    window.location.hash = item.href;
  }

  async function runSearch() {
    const q = input.value.trim();
    if (!q) {
      closePanel();
      return;
    }
    renderPanel([], `<p class="global-search-status muted small">Searching…</p>`);
    try {
      const index = await ensureIndex();
      const items = buildResults(q, index);
      renderPanel(items);
    } catch (ex) {
      panel.innerHTML = `<p class="global-search-empty muted">${opts.escapeHtml(ex?.message || "Search failed.")}</p>`;
      openPanel();
    }
  }

  input.addEventListener("input", () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => void runSearch(), DEBOUNCE_MS);
  });

  input.addEventListener("focus", () => {
    if (input.value.trim()) void runSearch();
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closePanel();
      input.blur();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (panel.classList.contains("hidden")) void runSearch();
      else setActive(activeIndex + 1);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(activeIndex - 1);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (activeIndex >= 0) goTo(activeIndex);
      else void runSearch();
    }
  });

  document.addEventListener("click", (e) => {
    if (!wrap.contains(e.target)) closePanel();
  });

  document.addEventListener("keydown", (e) => {
    if (!(e.key === "k" || e.key === "K")) return;
    if (!(e.metaKey || e.ctrlKey)) return;
    const chrome = document.getElementById("app-header-bar");
    if (!chrome || chrome.hidden) return;
    e.preventDefault();
    input.focus();
    input.select();
  });

  return { invalidate };
}

/** Show/hide the app header (search chrome) when auth state changes. */
export function setGlobalSearchVisible(visible) {
  const chrome = document.getElementById("app-header-bar");
  if (!chrome) return;
  if (visible) chrome.removeAttribute("hidden");
  else {
    chrome.setAttribute("hidden", "");
    document.getElementById("global-search-results")?.classList.add("hidden");
  }
}
