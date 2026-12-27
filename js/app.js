import { initializeApp } from "firebase/app";
import { firebaseConfig } from "../firebase-config.js";
import {
  initAuthServices,
  onUserChanged,
  signUpUser,
  signInUser,
  signInWithGoogle,
  completeGoogleRedirectIfAny,
  mapAuthError,
  signOutUser,
  sendPasswordResetToEmail,
  loadUserSettings,
  saveUserSettings,
  userSupportsPasswordChange,
  updateUserFullName,
  updateUserPhoto,
  changePasswordWithReauth,
} from "./auth.js";
import {
  saveInvoice,
  updateInvoice,
  deleteInvoice,
  deleteInvoiceDocumentOnly,
  listInvoicesForUser,
  listDeletedInvoicesForUser,
  getInvoiceById,
  getDeletedInvoiceArchiveById,
  invoiceViewModelFromDeletedArchive,
  formatInvoiceDate,
  formatInvoiceDateTime,
  computeInvoicePaymentAmounts,
  round2,
  enumerateIndiaFYLabels,
  isInvoiceFullyPaidByAmounts,
} from "./invoices.js";
import { formatRule46InvoiceNumber } from "./invoice-math.js";
import {
  recordCustomerPayment,
  listMoneyTransactionsForCustomer,
  listOpenInvoicesForPaymentSelect,
  mergeOpeningRowIntoPaymentSelect,
  revokeCustomerPayment,
  findLatestActiveStandalonePayment,
  todayIsoDate,
} from "./payments.js";
import { paginateSlice, mountPaginationBar } from "./pagination.js";
import { initInvoiceForm, isValidGstinOptional, isValidPanOptional } from "./invoice-form.js";
import {
  GST_STATES,
  stateFromGstin,
  buildUpiUri,
  buildWhatsAppInvoiceShareUrl,
  isValidUpiId,
} from "./gst-helpers.js";
import { compressImageFileToDataUrl } from "./branding-media.js";
import { syncAllUserAvatars, getInitials, pickAvatarColor } from "./avatar-ui.js";
import { setupSettingsTabs } from "./settings-tabs.js";
import {
  renderInvoiceDocument,
  printInvoice,
  prepareInvoiceStampImagesForPdf,
  applyCachedStampPngToStampImages,
} from "./invoice-pdf.js";
import { shouldForceLoginView, canAccessInvoice } from "./auth-guard.js";
import {
  listCustomers,
  addCustomer,
  updateCustomer,
  deleteCustomer,
  assertCustomerCanDelete,
  getCustomerById,
} from "./customers.js";
import { APP_VERSION } from "./app-version.js";
import { withLoading, showLoading, hideLoading } from "./loading.js";
import { showToast, showValidationToast } from "./toast.js";
import { confirmAction } from "./confirm-dialog.js";
import {
  mountDashboard,
  closeDashboardDetail,
  closeDashboardQuickOrderModal,
  clearDashboardCaches,
} from "./dashboard.js";
import { mountAboutPage, mountHelpPage } from "./docs-pages.js";
import { setupGlobalSearch, setGlobalSearchVisible } from "./global-search.js";
import { setupItemCatalogUI, clearItemCatalogCache } from "./item-catalog-ui.js";
import { setupVoiceDictation } from "./voice-input.js";
import { setupInfoTips } from "./info-tip.js";
import {
  getQuickOrderById,
  listOpenQuickOrders,
  addQuickOrder,
  updateQuickOrder,
  deleteQuickOrder,
  markQuickOrderDone,
} from "./quick-orders.js";

const app = initializeApp(firebaseConfig);
const { auth, db } = initAuthServices(app);

/** Lazy-loaded so a bad/failed `reports.js` fetch does not block the whole app. */
let reportsModule = null;
async function loadReportsModule() {
  if (!reportsModule) {
    try {
      reportsModule = await import("./reports.js");
    } catch (ex) {
      console.error("[loadReportsModule]", ex);
      throw new Error(
        ex?.message?.includes("Failed to fetch") || ex?.name === "TypeError"
          ? "Could not load Reports (check network or refresh)."
          : ex?.message || "Could not load Reports."
      );
    }
  }
  return reportsModule;
}

/** Shown in the browser tab; keep in sync with visible screen names. */
const APP_NAME = "Easy Billing";
const BRAND_NAME_STORAGE_KEY = "easybilling_brand_name_v1";
let currentBusinessBrandName = "";

function setBrandBusinessName(name, { uid = currentUser?.uid || "", persist = true } = {}) {
  const clean = String(name || "").trim();
  currentBusinessBrandName = clean;
  document.querySelectorAll("[data-brand-business-name]").forEach((el) => {
    el.textContent = clean;
    el.hidden = !clean;
  });
  document.querySelectorAll("[data-brand-business-tagline]").forEach((el) => {
    el.textContent = clean
      ? `GST invoicing, customer balances, payments, and reports for ${clean} — built for clear daily billing.`
      : "GST invoicing, customer balances, payments, and reports for Indian small businesses — built for clear daily billing.";
  });
  document.querySelectorAll("[data-brand-business-copyright]").forEach((el) => {
    el.textContent = clean ? ` · ${clean}` : "";
  });
  document.querySelectorAll("[data-brand-business-about]").forEach((el) => {
    el.textContent = "";
    if (clean) {
      el.append(" Configured for ");
      const strong = document.createElement("strong");
      strong.textContent = clean;
      el.append(strong, ".");
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  });
  if (persist) {
    try {
      if (clean && uid) {
        localStorage.setItem(BRAND_NAME_STORAGE_KEY, JSON.stringify({ uid, name: clean }));
      } else {
        localStorage.removeItem(BRAND_NAME_STORAGE_KEY);
      }
    } catch (_) {
      /* ignore */
    }
  }
  updateDocumentTitle();
}

function hydrateCachedBrandName(uid) {
  if (!uid) {
    setBrandBusinessName("", { persist: false });
    return;
  }
  try {
    const raw = localStorage.getItem(BRAND_NAME_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.uid === uid && typeof parsed.name === "string") {
      setBrandBusinessName(parsed.name, { uid, persist: false });
    } else {
      setBrandBusinessName("", { persist: false });
    }
  } catch (_) {
    /* ignore */
  }
}

const bootEl = document.getElementById("boot-loading");
const navMain = document.getElementById("nav-main");
/** @type {{ invalidate: () => void } | null} */
let globalSearchApi = null;

const views = {
  login: document.getElementById("view-login"),
  dashboard: document.getElementById("view-dashboard"),
  reports: document.getElementById("view-reports"),
  quickOrders: document.getElementById("view-quick-orders"),
  settings: document.getElementById("view-settings"),
  about: document.getElementById("view-about"),
  help: document.getElementById("view-help"),
  create: document.getElementById("view-create"),
  customers: document.getElementById("view-customers"),
  history: document.getElementById("view-history"),
  invoice: document.getElementById("view-invoice"),
};

/** Full invoice rows for history filtering (cleared when leaving / reload). */
let historyCache = null;
let historyPageIndex = 0;
const HISTORY_PAGE_SIZE = 25;

let customersListPageIndex = 0;
let customersListSearchKey = "";
const CUSTOMERS_PAGE_SIZE = 25;

let qoListPageIndex = 0;
const QO_PAGE_SIZE = 15;
/** Open quick orders for the Quick orders page (paginated client-side). */
let quickOrdersOpenCache = [];

let custInvModalRows = [];
let custInvModalPageIndex = 0;
const CUST_INV_MODAL_PAGE_SIZE = 12;

let payTxModalList = [];
let payTxModalPageIndex = 0;
const PAY_TX_PAGE_SIZE = 12;
let historyFiltersWired = false;
let historyFilterDebounce = null;
let historySortWired = false;
/** @type {"date"|"amount"|"number"|"customer"|"status"} */
let historySortBy = "date";
/** @type {"asc"|"desc"} */
let historySortDir = "desc";

let customersSortWired = false;
/** @type {"name"|"outstanding"} */
let customersSortBy = "name";
/** @type {"asc"|"desc"} */
let customersSortDir = "asc";

/** Document click handler (capture) to close nav profile menu when clicking outside. */
let navProfileOutsideClose = null;

function rowInvoiceDate(row) {
  const v = row.date;
  if (v) {
    if (typeof v.toDate === "function") return v.toDate();
    if (v instanceof Date) return v;
  }
  if (row.isDeleted && row.deletedAt) {
    const d = row.deletedAt;
    if (typeof d.toDate === "function") return d.toDate();
  }
  return null;
}

function startOfLocalDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfLocalDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function parseLocalYmd(s) {
  if (!s || typeof s !== "string") return null;
  const p = s.split("-").map(Number);
  if (p.length !== 3 || p.some((n) => Number.isNaN(n))) return null;
  return new Date(p[0], p[1] - 1, p[2]);
}

/** Local calendar yyyy-mm-dd for filenames (avoid UTC shift from toISOString). */
function formatLocalYmd(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Human-readable payment method for ledger / recent transactions. */
function paymentMethodLabel(code) {
  const m = {
    credit_sale: "Credit sale",
    cash: "Cash",
    upi: "UPI",
    bank_transfer: "Bank transfer",
    cheque: "Cheque",
    card: "Card",
    other: "Other",
  };
  const k = String(code ?? "").trim();
  return m[k] || (k ? k.replace(/_/g, " ") : "");
}

function historyDateRange(criteria) {
  const preset = criteria.preset || "all";
  const now = new Date();
  const endToday = endOfLocalDay(now);
  if (preset === "all") return null;
  if (preset === "custom") {
    let a = parseLocalYmd(criteria.dateFrom);
    let b = parseLocalYmd(criteria.dateTo);
    if (!a || !b) return null;
    if (a.getTime() > b.getTime()) {
      const t = a;
      a = b;
      b = t;
    }
    return { start: startOfLocalDay(a), end: endOfLocalDay(b) };
  }
  if (preset === "today") return { start: startOfLocalDay(now), end: endToday };
  if (preset === "7d") {
    const s = new Date(now);
    s.setDate(s.getDate() - 7);
    return { start: startOfLocalDay(s), end: endToday };
  }
  if (preset === "30d") {
    const s = new Date(now);
    s.setDate(s.getDate() - 30);
    return { start: startOfLocalDay(s), end: endToday };
  }
  if (preset === "90d") {
    const s = new Date(now);
    s.setDate(s.getDate() - 90);
    return { start: startOfLocalDay(s), end: endToday };
  }
  if (preset === "month") {
    const s = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start: startOfLocalDay(s), end: endToday };
  }
  return null;
}

function normLower(s) {
  return String(s ?? "")
    .trim()
    .toLowerCase();
}

function normTaxId(s) {
  return String(s ?? "")
    .replace(/\s/g, "")
    .toUpperCase();
}

function includesLoose(hay, needle) {
  if (!needle) return true;
  return normLower(hay).includes(normLower(needle));
}

function includesTaxId(hay, needle) {
  if (!needle) return true;
  return normTaxId(hay).includes(normTaxId(needle));
}

/** Multi-word AND: every token must appear as substring in the normalized blob. */
function matchesSearchTokens(blob, raw) {
  const q = normLower(raw).trim();
  if (!q) return true;
  const b = normLower(blob);
  const tokens = q.split(/\s+/).filter(Boolean);
  return tokens.every((t) => b.includes(t));
}

function customerSearchBlob(row) {
  return [
    row.name,
    row.phone,
    row.address,
    row.gstin,
    row.buyerPan,
    row.placeOfSupply,
    row.buyerContact,
    row.buyerEmail,
    row.stateName,
    row.stateCode,
    row.consigneeName,
    row.consigneeAddress,
    row.consigneeGstin,
  ].join(" ");
}

function historyQuickSearchBlob(row) {
  return [
    row.invoiceNumber,
    row.accountPeriodLabel,
    row.customerName,
    row.consigneeName,
    row.referenceNo,
    row.buyerGstin,
    row.buyerPan,
    row.placeOfSupply,
    row.buyerAddress,
    row.destination,
    row.deliveryNote,
    row.paymentStatus,
    row.paymentMethod,
    row.hsnSearchBlob,
    row.sellerGstin,
    row.sellerPan,
    row.itemsSummary || "",
    row.originalInvoiceId || "",
    row.isDeleted ? "deleted removed" : "",
  ].join(" ");
}

function filterHistoryRows(rows, c) {
  const range = historyDateRange(c);
  return rows.filter((row) => {
    const d = rowInvoiceDate(row);
    if (range) {
      if (!d) return false;
      if (d.getTime() < range.start.getTime() || d.getTime() > range.end.getTime()) return false;
    }
    if (!matchesSearchTokens(historyQuickSearchBlob(row), c.quickSearch || "")) return false;
    if (c.customer) {
      const target = normLower(c.customer);
      const buyer = normLower(row.customerName || "");
      const consignee = normLower(row.consigneeName || "");
      if (buyer !== target && consignee !== target) return false;
    }
    const minStr = c.amountMin == null ? "" : String(c.amountMin).trim();
    const maxStr = c.amountMax == null ? "" : String(c.amountMax).trim();
    if (minStr !== "" && Number.isFinite(Number(minStr)) && row.total < Number(minStr)) return false;
    if (maxStr !== "" && Number.isFinite(Number(maxStr)) && row.total > Number(maxStr)) return false;
    if (c.paymentStatus) {
      if (c.paymentStatus === "__deleted__") {
        if (!row.isDeleted) return false;
      } else {
        if (row.isDeleted) return false;
        if (String(row.paymentStatus || "") !== c.paymentStatus) return false;
      }
    }
    if (c.paymentMethod && String(row.paymentMethod || "") !== c.paymentMethod) return false;
    const ap = (c.accountPeriod || "").trim();
    if (ap && String(row.accountPeriodLabel || "").trim() !== ap) return false;
    if (c.mode === "advanced") {
      if (!includesLoose(row.invoiceNumber, c.invoiceNo)) return false;
      if (!includesTaxId(row.buyerGstin, c.buyerGstin)) return false;
      if (!includesTaxId(row.buyerPan, c.buyerPan)) return false;
      if (!includesTaxId(row.sellerGstin, c.sellerGstin)) return false;
      if (!includesTaxId(row.sellerPan, c.sellerPan)) return false;
      if (!includesLoose(row.placeOfSupply, c.place)) return false;
      const locBlob = [row.buyerAddress, row.destination].join(" ");
      if (!includesLoose(locBlob, c.location)) return false;
      const transportBlob = [row.dispatchedThrough, row.motorVehicleNo, row.ewayBillNo, row.billOfLadingNo].join(" ");
      if (!includesLoose(transportBlob, c.transport)) return false;
      if (!includesLoose(row.referenceNo, c.reference)) return false;
      if (!includesLoose(row.hsnSearchBlob, c.hsn)) return false;
      if (!includesLoose(row.deliveryNote, c.deliveryNote)) return false;
    }
    return true;
  });
}

function readHistoryCriteria() {
  const v = (id) => document.getElementById(id)?.value?.trim() ?? "";
  return {
    mode: document.getElementById("hist-filter-mode")?.value || "normal",
    preset: document.getElementById("hist-date-preset")?.value || "all",
    dateFrom: document.getElementById("hist-date-from")?.value || "",
    dateTo: document.getElementById("hist-date-to")?.value || "",
    invoiceNo: v("hist-invoice-no"),
    customer: document.getElementById("hist-customer")?.value || "",
    buyerGstin: v("hist-buyer-gstin"),
    buyerPan: v("hist-buyer-pan"),
    sellerGstin: v("hist-seller-gstin"),
    sellerPan: v("hist-seller-pan"),
    place: v("hist-place"),
    location: v("hist-location"),
    transport: v("hist-transport"),
    reference: v("hist-reference"),
    hsn: v("hist-hsn"),
    deliveryNote: v("hist-delivery-note"),
    amountMin: document.getElementById("hist-amount-min")?.value ?? "",
    amountMax: document.getElementById("hist-amount-max")?.value ?? "",
    paymentStatus: document.getElementById("hist-payment-status")?.value || "",
    paymentMethod: document.getElementById("hist-payment-method")?.value || "",
    accountPeriod: document.getElementById("hist-account-period")?.value || "",
    quickSearch: v("hist-search"),
  };
}

function clearHistoryFiltersForm() {
  const mode = document.getElementById("hist-filter-mode");
  if (mode) mode.value = "normal";
  const preset = document.getElementById("hist-date-preset");
  if (preset) preset.value = "all";
  const ids = [
    "hist-date-from",
    "hist-date-to",
    "hist-invoice-no",
    "hist-customer",
    "hist-buyer-gstin",
    "hist-buyer-pan",
    "hist-seller-gstin",
    "hist-seller-pan",
    "hist-place",
    "hist-location",
    "hist-transport",
    "hist-reference",
    "hist-hsn",
    "hist-delivery-note",
    "hist-amount-min",
    "hist-amount-max",
    "hist-payment-status",
    "hist-payment-method",
    "hist-account-period",
    "hist-search",
  ];
  ids.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const customer = document.getElementById("hist-customer");
  if (customer) customer.value = "";
  toggleHistoryAdvancedVisibility();
  toggleHistoryCustomDateVisibility();
}

function toggleHistoryCustomDateVisibility() {
  const preset = document.getElementById("hist-date-preset")?.value;
  const show = preset === "custom";
  document.getElementById("hist-date-from-wrap")?.classList.toggle("hidden", !show);
  document.getElementById("hist-date-to-wrap")?.classList.toggle("hidden", !show);
}

function toggleHistoryAdvancedVisibility() {
  const mode = document.getElementById("hist-filter-mode")?.value || "normal";
  const adv = document.getElementById("history-advanced-fields");
  adv?.classList.toggle("hidden", mode !== "advanced");
}

function populateHistoryAccountPeriodSelect() {
  const sel = document.getElementById("hist-account-period");
  if (!sel) return;
  const prev = sel.value;
  const labels = enumerateIndiaFYLabels(12);
  sel.innerHTML = `<option value="">All account periods</option>${labels
    .map((l) => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`)
    .join("")}`;
  if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
}

function populateHistoryCustomerOptions(customers = [], rows = []) {
  const sel = document.getElementById("hist-customer");
  if (!sel) return;
  const names = new Set();
  customers.forEach((c) => {
    const n = String(c?.name || "").trim();
    if (n) names.add(n);
  });
  rows.forEach((r) => {
    const a = String(r.customerName || "").trim();
    const b = String(r.consigneeName || "").trim();
    if (a) names.add(a);
    if (b) names.add(b);
  });
  const sorted = Array.from(names).sort((a, b) => a.localeCompare(b, "en-IN"));
  const prev = sel.value;
  sel.innerHTML = `<option value="">All customers</option>${sorted
    .map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`)
    .join("")}`;
  if (prev && sorted.includes(prev)) sel.value = prev;
}

function scheduleHistoryFilterApply() {
  if (!historyCache) return;
  clearTimeout(historyFilterDebounce);
  historyFilterDebounce = setTimeout(() => {
    historyFilterDebounce = null;
    applyHistoryFilters();
  }, 280);
}

function applyHistoryFiltersNow() {
  if (!historyCache) return;
  clearTimeout(historyFilterDebounce);
  historyFilterDebounce = null;
  applyHistoryFilters();
}

function wireHistoryFilters() {
  if (historyFiltersWired) return;
  historyFiltersWired = true;
  const form = document.getElementById("form-history-filters");
  const btnClear = document.getElementById("btn-history-clear");

  form?.addEventListener("change", (e) => {
    const t = e.target;
    if (t?.id === "hist-date-preset") toggleHistoryCustomDateVisibility();
    if (t?.id === "hist-filter-mode") toggleHistoryAdvancedVisibility();
    applyHistoryFiltersNow();
  });

  form?.addEventListener("input", (e) => {
    const t = e.target;
    if (!t || !form.contains(t)) return;
    if (t.id === "hist-date-preset" || t.id === "hist-filter-mode") return;
    scheduleHistoryFilterApply();
  });

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    applyHistoryFiltersNow();
  });
  btnClear?.addEventListener("click", () => {
    clearHistoryFiltersForm();
    applyHistoryFiltersNow();
  });
  toggleHistoryAdvancedVisibility();
  toggleHistoryCustomDateVisibility();
}

/** True when invoice is fully settled: status paid and/or amounts match allocation logic (warn before edit). */
function isInvoiceStatusPaid(inv) {
  const st = String(inv?.paymentStatus || "").trim().toLowerCase();
  if (st === "paid") return true;
  return isInvoiceFullyPaidByAmounts(inv);
}

const PAID_INVOICE_EDIT_WARNING =
  "This invoice is marked as paid. Please do not change line items, amounts, or payment details on a paid invoice — doing so can create conflicts with recorded payments and customer balances.\n\nClick OK to open the editor anyway, or Cancel to return to the invoice view.";

function historyPaymentStatusBadge(status, row) {
  if (row?.isDeleted) {
    return { label: "Deleted", mod: "history-inv-status--deleted" };
  }
  const s = String(status || "").trim().toLowerCase();
  if (s === "paid") {
    return { label: "Paid", mod: "history-inv-status--paid" };
  }
  if (s === "partial") {
    return { label: "Partial", mod: "history-inv-status--partial" };
  }
  if (s === "unpaid") {
    return { label: "Unpaid", mod: "history-inv-status--unpaid" };
  }
  if (s === "opening") {
    return { label: "Opening", mod: "history-inv-status--opening" };
  }
  return { label: "Unknown", mod: "history-inv-status--unknown" };
}

function historyRowDateMillis(row) {
  const d = rowInvoiceDate(row);
  return d && !Number.isNaN(d.getTime()) ? d.getTime() : 0;
}

/** Lower value sorts before higher in ascending status order. */
function historyStatusSortKey(row) {
  if (row?.isDeleted) return 0;
  const s = String(row?.paymentStatus || "").trim().toLowerCase();
  if (s === "unpaid") return 1;
  if (s === "partial") return 2;
  if (s === "paid") return 3;
  if (s === "opening") return 4;
  return 5;
}

function compareHistoryRows(a, b) {
  const mul = historySortDir === "asc" ? 1 : -1;
  let cmp = 0;
  switch (historySortBy) {
    case "amount":
      cmp = round2(Number(a.total) || 0) - round2(Number(b.total) || 0);
      break;
    case "number": {
      const na = String(a.invoiceNumber || "").trim();
      const nb = String(b.invoiceNumber || "").trim();
      cmp = na.localeCompare(nb, undefined, { numeric: true, sensitivity: "base" });
      break;
    }
    case "customer":
      cmp = normLower(a.customerName).localeCompare(normLower(b.customerName), undefined, { sensitivity: "base" });
      break;
    case "status": {
      cmp = historyStatusSortKey(a) - historyStatusSortKey(b);
      if (cmp === 0) {
        cmp = normLower(a.paymentStatus).localeCompare(normLower(b.paymentStatus), undefined, { sensitivity: "base" });
      }
      break;
    }
    case "date":
    default:
      cmp = historyRowDateMillis(a) - historyRowDateMillis(b);
      break;
  }
  if (cmp !== 0) return mul * cmp;
  return historyRowDateMillis(b) - historyRowDateMillis(a);
}

function sortHistoryFilteredRows(rows) {
  const out = [...rows];
  out.sort(compareHistoryRows);
  return out;
}

function historySortDirLabel() {
  const asc = historySortDir === "asc";
  switch (historySortBy) {
    case "date":
      return asc ? "Oldest first" : "Newest first";
    case "amount":
      return asc ? "Amount low → high" : "Amount high → low";
    case "number":
      return asc ? "Invoice no. A → Z" : "Invoice no. Z → A";
    case "customer":
      return asc ? "Customer A → Z" : "Customer Z → A";
    case "status":
      return asc ? "Unpaid → paid" : "Paid → unpaid";
    default:
      return asc ? "Ascending" : "Descending";
  }
}

function syncHistorySortUi() {
  const sel = document.getElementById("hist-sort-by");
  const label = document.getElementById("hist-sort-dir-label");
  if (sel) sel.value = historySortBy;
  if (label) label.textContent = historySortDirLabel();
}

function wireHistorySortControls() {
  if (historySortWired) return;
  historySortWired = true;
  const sel = document.getElementById("hist-sort-by");
  const btn = document.getElementById("hist-sort-dir");
  sel?.addEventListener("change", () => {
    historySortBy = sel.value || "date";
    historyPageIndex = 0;
    syncHistorySortUi();
    renderHistoryPage();
  });
  btn?.addEventListener("click", () => {
    historySortDir = historySortDir === "asc" ? "desc" : "asc";
    historyPageIndex = 0;
    syncHistorySortUi();
    renderHistoryPage();
  });
  syncHistorySortUi();
}

function compareCustomerRows(a, b) {
  const mul = customersSortDir === "asc" ? 1 : -1;
  if (customersSortBy === "outstanding") {
    const da = round2(Number(a.outstandingBalance) || 0);
    const db = round2(Number(b.outstandingBalance) || 0);
    if (da !== db) return mul * (da - db);
  }
  const na = normLower(a.name);
  const nb = normLower(b.name);
  return mul * na.localeCompare(nb, undefined, { sensitivity: "base" });
}

function sortCustomerRows(rows) {
  const out = [...rows];
  out.sort(compareCustomerRows);
  return out;
}

function customersSortDirLabel() {
  if (customersSortBy === "outstanding") {
    return customersSortDir === "asc" ? "Outstanding low → high" : "Outstanding high → low";
  }
  return customersSortDir === "asc" ? "Name A → Z" : "Name Z → A";
}

function syncCustomersSortUi() {
  const sel = document.getElementById("customers-sort-by");
  const label = document.getElementById("customers-sort-dir-label");
  if (sel) sel.value = customersSortBy;
  if (label) label.textContent = customersSortDirLabel();
}

function wireCustomersSortControls() {
  if (customersSortWired) return;
  customersSortWired = true;
  const sel = document.getElementById("customers-sort-by");
  const btn = document.getElementById("customers-sort-dir");
  sel?.addEventListener("change", () => {
    customersSortBy = sel.value === "outstanding" ? "outstanding" : "name";
    customersSortDir = customersSortBy === "outstanding" ? "desc" : "asc";
    customersListPageIndex = 0;
    syncCustomersSortUi();
    renderCustomersListFromCache();
  });
  btn?.addEventListener("click", () => {
    customersSortDir = customersSortDir === "asc" ? "desc" : "asc";
    customersListPageIndex = 0;
    syncCustomersSortUi();
    renderCustomersListFromCache();
  });
  syncCustomersSortUi();
}

function getHistoryViewMode() {
  try {
    const saved = localStorage.getItem("eb_history_view_mode");
    if (saved === "cards" || saved === "table") return saved;
  } catch (_) {}
  return window.innerWidth >= 960 ? "table" : "cards";
}

function setHistoryViewMode(mode) {
  const safe = mode === "cards" ? "cards" : "table";
  try {
    localStorage.setItem("eb_history_view_mode", safe);
  } catch (_) {}
  const wrap = document.getElementById("history-view-toggle");
  wrap?.querySelectorAll("[data-hist-view]").forEach((btn) => {
    const active = btn.getAttribute("data-hist-view") === safe;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function renderHistoryPage() {
  const listEl = document.getElementById("history-list");
  const tableWrap = document.getElementById("history-table-wrap");
  const tableBody = document.getElementById("history-table-tbody");
  const emptyEl = document.getElementById("history-empty");
  const countEl = document.getElementById("history-count");
  const pagEl = document.getElementById("history-pagination");
  if (!listEl || !emptyEl) return;
  listEl.innerHTML = "";
  if (tableBody) tableBody.innerHTML = "";
  const viewMode = getHistoryViewMode();
  setHistoryViewMode(viewMode);
  const cacheTotal = historyCache?.length ?? 0;
  if (!historyCache) return;
  const criteria = readHistoryCriteria();
  renderHistoryActiveChips(criteria);
  const filtered = filterHistoryRows(historyCache, criteria);
  const sorted = sortHistoryFilteredRows(filtered);
  const pag = paginateSlice(sorted, historyPageIndex, HISTORY_PAGE_SIZE);
  historyPageIndex = pag.pageIndex;

  if (!sorted.length) {
    emptyEl.hidden = false;
    tableWrap?.classList.add("hidden");
    listEl.classList.remove("hidden");
    emptyEl.innerHTML = cacheTotal
      ? 'No invoices match your filters. Use <strong>Clear all</strong> above or adjust search and filters.'
      : 'No invoices yet. <a href="#/create" class="text-link">Create your first invoice</a>.';
    if (countEl) {
      countEl.hidden = true;
      countEl.textContent = "";
    }
    if (pagEl) {
      pagEl.innerHTML = "";
      pagEl.hidden = true;
    }
    return;
  }
  emptyEl.hidden = true;
  if (countEl) {
    countEl.hidden = false;
    if (sorted.length === cacheTotal) {
      countEl.textContent = `${cacheTotal} invoice${cacheTotal === 1 ? "" : "s"}`;
    } else {
      countEl.textContent = `${sorted.length} of ${cacheTotal} invoice${cacheTotal === 1 ? "" : "s"} match filters`;
    }
  }

  if (viewMode === "table" && tableWrap && tableBody) {
    listEl.classList.add("hidden");
    tableWrap.classList.remove("hidden");
    for (const row of pag.slice) {
      const tr = document.createElement("tr");
      if (row.isDeleted) tr.classList.add("is-deleted-row");
      const dateStr = formatInvoiceDate(row.date);
      const badge = historyPaymentStatusBadge(row.paymentStatus, row);
      const tot = round2(Number(row.total) || 0);
      const paid = round2(Number(row.amountPaidOnInvoice) || 0);
      const due = row.isDeleted || String(row.paymentStatus || "").toLowerCase() === "paid" ? 0 : Math.max(0, round2(tot - paid));
      const gst = (row.buyerGstin || "").trim();
      const methodRaw = String(row.paymentMethod || "").replace(/_/g, " ");
      const methodLabel = methodRaw ? methodRaw.replace(/\b\w/g, (ch) => ch.toUpperCase()) : "—";
      const href = row.isDeleted ? `#/invoice-deleted/${encodeURIComponent(row.id)}` : `#/invoice/${encodeURIComponent(row.id)}`;
      tr.innerHTML = `
        <td><a href="${href}" class="hist-table-inv-link tabular-nums"><strong>${escapeHtml(row.invoiceNumber || "—")}</strong></a></td>
        <td class="tabular-nums hist-nowrap">${escapeHtml(dateStr)}</td>
        <td>
          <div class="hist-table-cust-cell">
            <strong>${escapeHtml(row.customerName || "—")}</strong>
            ${
              row.consigneeName && String(row.consigneeName).trim() && row.consigneeName !== row.customerName
                ? `<span class="muted small">Ship: ${escapeHtml(row.consigneeName)}</span>`
                : ""
            }
          </div>
        </td>
        <td>${gst ? `<span class="cust-gstin-pill">${escapeHtml(gst)}</span>` : '<span class="muted small">—</span>'}</td>
        <td class="hist-nowrap">${escapeHtml(methodLabel)}</td>
        <td><span class="history-inv-status ${badge.mod}">${escapeHtml(badge.label)}</span></td>
        <td class="num tabular-nums"><strong>₹ ${tot.toFixed(2)}</strong></td>
        <td class="num tabular-nums ${due > 0 ? "is-due" : ""}">${row.isDeleted ? "—" : due > 0 ? `₹ ${due.toFixed(2)}` : "₹ 0.00"}</td>
        <td class="hist-td-actions">
          <a href="${href}" class="btn btn-secondary btn-small">Open ↗</a>
        </td>`;
      tableBody.appendChild(tr);
    }
  } else {
    tableWrap?.classList.add("hidden");
    listEl.classList.remove("hidden");
    for (const row of pag.slice) {
      const li = document.createElement("li");
      if (row.isDeleted) {
        const a = document.createElement("a");
        a.href = `#/invoice-deleted/${encodeURIComponent(row.id)}`;
        a.className = "history-inv-card history-inv-card--deleted";
        const dateStr = formatInvoiceDate(row.date);
        const delStr = row.deletedAt ? formatInvoiceDateTime(row.deletedAt) : "—";
        const badge = historyPaymentStatusBadge(row.paymentStatus, row);
        const tot = Number(row.total);
        const totStr = Number.isFinite(tot) ? tot.toFixed(2) : "0.00";
        const gstin = (row.buyerGstin || "").trim();
        const sumLine = (row.itemsSummary || "").trim();
        const extra = [gstin ? `GSTIN ${gstin}` : "", sumLine ? sumLine : ""].filter(Boolean).join(" · ");
        a.innerHTML = `<span class="history-inv-status ${badge.mod}" aria-label="Status: ${escapeHtml(badge.label)}">${escapeHtml(
          badge.label
        )}</span><span class="history-inv-main"><strong>${escapeHtml(row.invoiceNumber)}</strong> — ${escapeHtml(
          row.customerName
        )}${
          row.consigneeName && String(row.consigneeName).trim() && row.consigneeName !== row.customerName
            ? ` <span class="muted">(${escapeHtml(row.consigneeName)})</span>`
            : ""
        }</span><div class="meta"><span>Invoice date ${escapeHtml(dateStr)}</span><span>₹ ${totStr}</span></div><div class="history-inv-deleted-meta muted small">Deleted ${escapeHtml(
          delStr
        )}${extra ? ` · ${escapeHtml(extra)}` : ""}</div>`;
        li.appendChild(a);
      } else {
        const a = document.createElement("a");
        a.href = `#/invoice/${row.id}`;
        a.classList.add("history-inv-card");
        const dateStr = formatInvoiceDate(row.date);
        const badge = historyPaymentStatusBadge(row.paymentStatus, row);
        const tot = Number(row.total);
        const totStr = Number.isFinite(tot) ? tot.toFixed(2) : "0.00";
        a.innerHTML = `<span class="history-inv-status ${badge.mod}" aria-label="Payment status: ${escapeHtml(badge.label)}">${escapeHtml(badge.label)}</span><span class="history-inv-main"><strong>${escapeHtml(row.invoiceNumber)}</strong> — ${escapeHtml(row.customerName)}</span><div class="meta"><span>${escapeHtml(dateStr)}</span><span>₹ ${totStr}</span></div>`;
        li.appendChild(a);
      }
      listEl.appendChild(li);
    }
  }

  mountPaginationBar(pagEl, {
    pageIndex: pag.pageIndex,
    pageSize: HISTORY_PAGE_SIZE,
    total: sorted.length,
    onPageChange: (i) => {
      historyPageIndex = i;
      renderHistoryPage();
    },
  });
}

function applyHistoryFilters() {
  if (!historyCache) return;
  historyPageIndex = 0;
  renderHistoryPage();
}

let currentUser = null;
let authModeSignIn = true;
let invoiceFormApi = null;

/** Form payload waiting for user to confirm in preview modal */
let pendingInvoicePayload = null;

/** When set, create flow updates this invoice instead of saving a new one */
let editingInvoiceId = null;
/** Snapshot of the invoice being edited (for preview balance math) */
let editingInvoiceSnapshot = null;

/** Set when user already confirmed PAID_INVOICE_EDIT_WARNING on the invoice view Edit link (avoid duplicate prompt in route). */
let suppressPaidInvoiceEditWarning = false;

/** Customers page: Firestore id being edited in the modal */
let editingCustomerId = null;

/** Customers page: record-payment modal target id */
let paymentCustomerId = null;

/** Full customer list for the Customers tab (client-side search). */
let customersPageCache = null;
let customersSearchWired = false;
let customersSearchDebounce = null;

/** Filled when the Customers page loads; used by the “Show invoices” modal. */
let customerInvoicesByCustomerIdCache = new Map();

/** Invoice number (or fallback) for breadcrumb on invoice view. */
let invoiceBreadcrumbLabel = null;

/** Breadcrumb state on invoice route: loading → ready | error. */
let invoiceBreadcrumbState = null;

function hideAllViews() {
  Object.values(views).forEach((el) => {
    if (el) el.hidden = true;
  });
}

function showView(name) {
  hideAllViews();
  const v = views[name];
  if (v) {
    v.hidden = false;
  } else {
    console.warn("[showView] Missing view container:", name);
    if (views.dashboard) views.dashboard.hidden = false;
  }
  document.body.classList.toggle("login-screen-active", name === "login");
}

function parseHash() {
  const raw = (window.location.hash || "#/").replace(/^#\/?/, "");
  const [pathPart, queryPart] = raw.split("?");
  const parts = pathPart.split("/").filter(Boolean);
  const route = (parts[0] || "dashboard").toLowerCase();
  const id = parts[1] || null;
  const params = new URLSearchParams(queryPart || "");
  const customerId = params.get("customer") || null;
  const editId = (params.get("edit") || "").trim() || null;
  const quickOrderId = (params.get("quickOrder") || "").trim() || null;
  return { route, id, customerId, editId, quickOrderId };
}

function setCreatePageEditMode(isEdit, invoiceNumberHint) {
  const h1Text = document.getElementById("create-page-title-text");
  const h1 = document.getElementById("create-page-title");
  const title = isEdit ? "Edit GST invoice" : "New GST invoice";
  if (h1Text) h1Text.textContent = title;
  else if (h1) h1.textContent = title;
  const hint = document.getElementById("create-page-hint");
  if (hint) {
    hint.hidden = !isEdit;
    hint.textContent = isEdit
      ? `Editing ${invoiceNumberHint || "invoice"}. Invoice number and date are unchanged.`
      : "";
  }
  const btn = document.getElementById("btn-save-invoice");
  if (btn) btn.textContent = isEdit ? "Preview changes" : "Preview invoice";
  const ph = document.getElementById("invoice-preview-hint");
  if (ph) {
    ph.textContent = isEdit
      ? "Check changes. Saving updates the invoice and adjusts customer outstanding balance."
      : "Check all details. Invoice number and official date are assigned when you generate the invoice.";
  }
  const btnGen = document.getElementById("btn-invoice-generate");
  if (btnGen) btnGen.textContent = isEdit ? "Save changes" : "Generate invoice";
}

async function route() {
  const { route: r, id, customerId, editId, quickOrderId } = parseHash();
  if (r !== "invoice" && r !== "invoice-deleted") {
    invoiceBreadcrumbLabel = null;
    invoiceBreadcrumbState = null;
  }

  try {
    closeDashboardQuickOrderModal();
    if (r !== "reports" && reportsModule) {
      try {
        reportsModule.teardownReports();
      } catch (_) {
        /* ignore teardown if DOM/charts already gone */
      }
    }
    if (r !== "dashboard") {
      closeDashboardDetail();
    }

    if (r !== "create") {
      closeInvoicePreviewModal();
      pendingInvoicePayload = null;
      editingInvoiceId = null;
      editingInvoiceSnapshot = null;
    }

    if (r !== "customers") {
      closeCustomerEditModal();
      closeCustomerPaymentModal();
      closeCustomerInvoicesModal();
    }

    if (shouldForceLoginView(currentUser)) {
      navMain?.classList.add("hidden");
      setGlobalSearchVisible(false);
      closeAppSidebar();
      showView("login");
      return;
    }

    navMain?.classList.remove("hidden");
    setGlobalSearchVisible(true);
    closeAppSidebar();

    if (r === "login") {
      window.location.hash = "#/dashboard";
      return;
    }

    if (r === "settings") {
      showView("settings");
      await runRouteStep("settings", () => withLoading(() => fillSettingsForm(), "Loading settings…"));
      return;
    }

    if (r === "about") {
      showView("about");
      mountAboutPage();
      setBrandBusinessName(currentBusinessBrandName, { persist: false });
      return;
    }

    if (r === "help") {
      showView("help");
      mountHelpPage(id);
      return;
    }

    if (r === "customers") {
      showView("customers");
      await runRouteStep("customers", () => withLoading(() => renderCustomersPage(), "Loading customers…"));
      return;
    }

    if (r === "quick-orders") {
      showView("quickOrders");
      await runRouteStep("quick-orders", () => withLoading(() => renderQuickOrdersPage(), "Loading…"));
      return;
    }

    if (r === "create") {
      showView("create");
      if (invoiceFormApi && currentUser) {
        await runRouteStep("create", () =>
          withLoading(async () => {
            hideCreateQuickOrderBanner();
            const s = await loadUserSettings(currentUser.uid);
            invoiceFormApi.setTaxRates(s.cgstPercent, s.sgstPercent);
            const list = await listCustomers(db, currentUser.uid);
            invoiceFormApi.setCustomerOptions(list);

            if (editId) {
              const inv = await getInvoiceById(db, editId);
              if (!inv || inv.userId !== currentUser.uid) {
                showToast("Invoice not found.", { type: "error" });
                editingInvoiceId = null;
                editingInvoiceSnapshot = null;
                window.location.hash = "#/history";
                return;
              }
              if (isInvoiceStatusPaid(inv)) {
                if (suppressPaidInvoiceEditWarning) {
                  suppressPaidInvoiceEditWarning = false;
                } else if (
                  !(await confirmAction(PAID_INVOICE_EDIT_WARNING, {
                    title: "Edit paid invoice?",
                    confirmLabel: "Edit anyway",
                    cancelLabel: "Cancel",
                    danger: true,
                  }))
                ) {
                  window.location.hash = `#/invoice/${encodeURIComponent(editId)}`;
                  return;
                }
              }
              editingInvoiceId = editId;
              editingInvoiceSnapshot = inv;
              const oldNet = round2(Number(inv.total) || 0) - round2(Number(inv.amountPaidOnInvoice) || 0);
              let openingBefore = null;
              if (inv.customerId) {
                try {
                  const c = await getCustomerById(db, inv.customerId);
                  const b = round2(Number(c?.outstandingBalance) || 0);
                  openingBefore = round2(b - oldNet);
                } catch (_) {
                  /* ignore customer read for opening balance */
                }
              }
              invoiceFormApi.populateFromInvoice(inv, { openingBeforeInvoice: openingBefore });
              setCreatePageEditMode(true, inv.invoiceNumber);
              hideCreateQuickOrderBanner();
            } else {
              editingInvoiceId = null;
              editingInvoiceSnapshot = null;
              setCreatePageEditMode(false);
              let loadedFromQuickOrder = false;
              let quickOrderDoc = null;
              if (quickOrderId) {
                try {
                  const qo = await getQuickOrderById(db, quickOrderId);
                  if (
                    qo &&
                    qo.userId === currentUser.uid &&
                    (qo.status || "open") === "open" &&
                    typeof invoiceFormApi.applyQuickOrderDraft === "function"
                  ) {
                    invoiceFormApi.applyQuickOrderDraft(qo);
                    loadedFromQuickOrder = true;
                    quickOrderDoc = qo;
                    const matched = findCustomerMatchingQuickOrder(list, qo);
                    if (matched?.id) {
                      try {
                        await invoiceFormApi.selectCustomerById(matched.id);
                      } catch (_) {
                        /* keep draft buyer fields */
                      }
                      showToast(
                        `Linked to saved customer "${matched.name || "customer"}". Review lines and rates, then preview.`
                      );
                    } else {
                      showToast(
                        "New customer — add address in the popup and save to register them; then preview the invoice."
                      );
                      requestAnimationFrame(() => openCustomerAddModalFromQuickOrder(qo));
                    }
                  }
                } catch (_) {
                  /* fall through to blank form */
                }
                if (quickOrderId && !loadedFromQuickOrder) {
                  showToast("Quick order not found or already completed.", { type: "error" });
                }
              }
              if (!loadedFromQuickOrder) {
                invoiceFormApi.resetForm();
                try {
                  if (customerId && list.some((c) => c.id === customerId)) {
                    await invoiceFormApi.selectCustomerById(customerId);
                  }
                } catch (_) {
                  /* ignore customer load failure */
                }
                invoiceFormApi.ensureOneRow();
                invoiceFormApi.recalcTotals();
              }
              if (loadedFromQuickOrder && quickOrderDoc) {
                showCreateQuickOrderBanner(quickOrderDoc);
              }
            }
          }, "Loading…")
        );
      }
      return;
    }

    if (r === "history") {
      showView("history");
      await runRouteStep("history", () => withLoading(() => renderHistory(), "Loading invoices…"));
      return;
    }

    if (r === "reports") {
      showView("reports");
      if (currentUser) {
        await runRouteStep("reports", () =>
          withLoading(async () => {
            const rm = await loadReportsModule();
            await rm.mountReports(db, currentUser.uid);
          }, "Loading reports…")
        );
      }
      return;
    }

    if (r === "invoice" && id) {
      invoiceBreadcrumbState = "loading";
      invoiceBreadcrumbLabel = null;
      showView("invoice");
      syncAppChrome();
      await runRouteStep("invoice", () => withLoading(() => renderInvoicePage(id), "Loading invoice…"));
      return;
    }

    if (r === "invoice-deleted" && id) {
      invoiceBreadcrumbState = "loading";
      invoiceBreadcrumbLabel = null;
      showView("invoice");
      syncAppChrome();
      await runRouteStep("invoice-deleted", () =>
        withLoading(() => renderDeletedInvoicePage(id), "Loading archived invoice…")
      );
      return;
    }

    showView("dashboard");
    if (currentUser) {
      await runRouteStep("dashboard", () => withLoading(() => mountDashboard(db, currentUser.uid), "Loading dashboard…"));
    }
  } catch (ex) {
    showToast(formatAppError(ex, "Navigation failed."), { type: "error" });
    console.error("[route]", ex);
  } finally {
    const { route: rDone, id: idDone } = parseHash();
    if (
      (rDone === "invoice" || rDone === "invoice-deleted") &&
      idDone &&
      invoiceBreadcrumbState === "loading"
    ) {
      invoiceBreadcrumbState = "error";
    }
    syncAppChrome();
    requestAnimationFrame(() => focusVisiblePageHeading());
  }
}

function isConfigPlaceholder() {
  return (
    !firebaseConfig.apiKey ||
    firebaseConfig.apiKey === "YOUR_API_KEY" ||
    firebaseConfig.projectId === "YOUR_PROJECT_ID"
  );
}

const AUTH_REMEMBER_EMAIL_KEY = "easybilling_remember_email";

function setupLoginHeroCarousel() {
  const section = document.getElementById("view-login");
  const slides = section?.querySelectorAll(".login-hero-slide");
  const dots = section?.querySelectorAll(".login-hero-dot");
  const subEl = document.getElementById("login-hero-sub");
  if (!section || !slides?.length || !dots?.length) return;

  const n = slides.length;
  let i = 0;

  const go = (index) => {
    i = ((index % n) + n) % n;
    slides.forEach((el, j) => el.classList.toggle("is-active", j === i));
    dots.forEach((el, j) => {
      const on = j === i;
      el.classList.toggle("is-active", on);
      el.setAttribute("aria-selected", on ? "true" : "false");
      el.tabIndex = on ? 0 : -1;
    });
    const line = slides[i]?.dataset?.heroLine;
    if (subEl && line) subEl.textContent = line;
  };

  dots.forEach((dot, j) => {
    dot.addEventListener("click", () => go(j));
  });

  const reduceMotion =
    typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduceMotion) {
    setInterval(() => {
      if (section.hidden) return;
      go(i + 1);
    }, 4500);
  }

  go(0);
}

function setupAuthForm() {
  const form = document.getElementById("form-auth");
  const err = document.getElementById("auth-error");
  const btnToggle = document.getElementById("btn-auth-toggle");
  const btnSubmit = document.getElementById("btn-auth-submit");
  const passwordInput = document.getElementById("auth-password");
  const btnPasswordToggle = document.getElementById("btn-auth-password-toggle");
  const authModeLead = document.getElementById("auth-mode-lead");
  const loginTitleText = document.getElementById("login-page-title-text");
  const emailInput = document.getElementById("auth-email");
  const rememberCb = document.getElementById("auth-remember");
  const forgotBtn = document.getElementById("auth-forgot-password");
  const signupNameWrap = document.getElementById("auth-signup-name-wrap");
  const signupTailWrap = document.getElementById("auth-signup-tail-wrap");
  const signupFullname = document.getElementById("auth-signup-fullname");
  const passwordConfirmInput = document.getElementById("auth-password-confirm");
  const btnPasswordConfirmToggle = document.getElementById("btn-auth-password-confirm-toggle");
  const forgotWrap = document.querySelector("#form-auth .login-forgot-wrap");
  const loginAuxMuted = document.getElementById("login-aux-muted");
  if (!form || !btnToggle || !btnSubmit) return;

  function clearSignupFields() {
    if (signupFullname) signupFullname.value = "";
    if (passwordConfirmInput) passwordConfirmInput.value = "";
  }

  function syncAuthModeUi() {
    const signup = !authModeSignIn;
    btnSubmit.textContent = authModeSignIn ? "Sign in" : "Create account";
    if (authModeLead) {
      authModeLead.textContent = authModeSignIn
        ? "Don't have an account?"
        : "Already have an account?";
    }
    btnToggle.textContent = authModeSignIn ? "Create an account" : "Sign in";
    if (loginTitleText) loginTitleText.textContent = authModeSignIn ? "Sign in" : "Create account";
    signupNameWrap?.classList.toggle("hidden", authModeSignIn);
    signupNameWrap?.setAttribute("aria-hidden", authModeSignIn ? "true" : "false");
    signupTailWrap?.classList.toggle("hidden", authModeSignIn);
    signupTailWrap?.setAttribute("aria-hidden", authModeSignIn ? "true" : "false");
    signupFullname?.toggleAttribute("required", signup);
    passwordConfirmInput?.toggleAttribute("required", signup);
    if (passwordInput) {
      passwordInput.autocomplete = signup ? "new-password" : "current-password";
    }
    forgotWrap?.classList.toggle("hidden", signup);
    if (loginAuxMuted) {
      loginAuxMuted.textContent = signup
        ? "Then add your business profile in Settings."
        : "It takes less than a minute.";
    }
    updateDocumentTitle();
  }

  syncAuthModeUi();

  try {
    const saved = localStorage.getItem(AUTH_REMEMBER_EMAIL_KEY);
    if (saved && emailInput) {
      emailInput.value = saved;
      if (rememberCb) rememberCb.checked = true;
    }
  } catch (_) {
    /* ignore */
  }

  if (passwordInput && btnPasswordToggle) {
    const eye = btnPasswordToggle.querySelector(".icon-password-eye");
    const eyeOff = btnPasswordToggle.querySelector(".icon-password-eye-off");
    const syncPasswordToggleUi = () => {
      const visible = passwordInput.type === "text";
      btnPasswordToggle.setAttribute("aria-pressed", visible ? "true" : "false");
      btnPasswordToggle.setAttribute("aria-label", visible ? "Hide password" : "Show password");
      if (eye && eyeOff) {
        eye.classList.toggle("hidden", visible);
        eyeOff.classList.toggle("hidden", !visible);
      }
    };
    btnPasswordToggle.addEventListener("click", () => {
      passwordInput.type = passwordInput.type === "password" ? "text" : "password";
      syncPasswordToggleUi();
    });
    syncPasswordToggleUi();
  }

  if (passwordConfirmInput && btnPasswordConfirmToggle) {
    const eyeC = btnPasswordConfirmToggle.querySelector(".icon-password-eye-confirm");
    const eyeOffC = btnPasswordConfirmToggle.querySelector(".icon-password-eye-off-confirm");
    const syncConfirmToggleUi = () => {
      const visible = passwordConfirmInput.type === "text";
      btnPasswordConfirmToggle.setAttribute("aria-pressed", visible ? "true" : "false");
      btnPasswordConfirmToggle.setAttribute("aria-label", visible ? "Hide confirm password" : "Show confirm password");
      if (eyeC && eyeOffC) {
        eyeC.classList.toggle("hidden", visible);
        eyeOffC.classList.toggle("hidden", !visible);
      }
    };
    btnPasswordConfirmToggle.addEventListener("click", () => {
      passwordConfirmInput.type = passwordConfirmInput.type === "password" ? "text" : "password";
      syncConfirmToggleUi();
    });
    syncConfirmToggleUi();
  }

  function closeSignupDisabledModal() {
    const modal = document.getElementById("signup-disabled-modal");
    if (!modal) return;
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
    btnToggle?.focus();
  }

  function openSignupDisabledModal() {
    const modal = document.getElementById("signup-disabled-modal");
    if (!modal) return;
    authModeSignIn = true;
    clearSignupFields();
    err.textContent = "";
    syncAuthModeUi();
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    document.getElementById("btn-signup-disabled-close")?.focus();
  }

  btnToggle.addEventListener("click", () => {
    openSignupDisabledModal();
  });

  document.getElementById("signup-disabled-modal-backdrop")?.addEventListener("click", () => {
    closeSignupDisabledModal();
  });
  document.getElementById("btn-signup-disabled-close")?.addEventListener("click", () => {
    closeSignupDisabledModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const modal = document.getElementById("signup-disabled-modal");
    if (modal && !modal.classList.contains("hidden")) {
      e.preventDefault();
      closeSignupDisabledModal();
    }
  });

  forgotBtn?.addEventListener("click", async () => {
    const email = emailInput?.value.trim() ?? "";
    err.textContent = "";
    if (!email) {
      showValidationToast("Enter your email address first.", { errEl: err });
      return;
    }
    if (isConfigPlaceholder()) {
      showValidationToast("Configure firebase-config.js with your Firebase keys first.", { errEl: err });
      return;
    }
    try {
      await sendPasswordResetToEmail(email);
      showToast("Check your inbox for a password reset link.");
    } catch (ex) {
      showValidationToast(mapAuthError(ex), { errEl: err });
    }
  });

  const googleBtn = document.getElementById("btn-auth-google");
  googleBtn?.addEventListener("click", async () => {
    err.textContent = "";
    if (isConfigPlaceholder()) {
      showValidationToast("Configure firebase-config.js with your Firebase keys first.", { errEl: err });
      return;
    }
    googleBtn.disabled = true;
    try {
      const user = await signInWithGoogle({ remember: Boolean(rememberCb?.checked) });
      if (user) {
        showToast("Signed in with Google.");
        window.location.hash = "#/dashboard";
      }
    } catch (ex) {
      showValidationToast(mapAuthError(ex), { errEl: err });
    } finally {
      googleBtn.disabled = false;
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    if (isConfigPlaceholder()) {
      showValidationToast("Configure firebase-config.js with your Firebase keys first.", { errEl: err });
      return;
    }
    const email = document.getElementById("auth-email").value.trim();
    const password = document.getElementById("auth-password").value;

    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

    if (!authModeSignIn) {
      openSignupDisabledModal();
      return;
    }

    if (authModeSignIn) {
      if (!email) {
        showValidationToast("Enter your email address.", { errEl: err });
        return;
      }
      if (!emailOk) {
        showValidationToast("Enter a valid email address.", { errEl: err });
        return;
      }
      if (!password) {
        showValidationToast("Enter your password.", { errEl: err });
        return;
      }
    } else {
      const fullName = signupFullname?.value.trim() ?? "";
      if (!fullName) {
        showValidationToast("Enter your full name.", { errEl: err });
        return;
      }
      if (!email) {
        showValidationToast("Enter your email address.", { errEl: err });
        return;
      }
      if (!emailOk) {
        showValidationToast("Enter a valid email address.", { errEl: err });
        return;
      }
      if (!password) {
        showValidationToast("Enter a password.", { errEl: err });
        return;
      }
      if (password.length < 6) {
        showValidationToast("Password must be at least 6 characters.", { errEl: err });
        return;
      }
      const confirm = passwordConfirmInput?.value ?? "";
      if (!confirm) {
        showValidationToast("Re-enter your password to confirm.", { errEl: err });
        return;
      }
      if (confirm.length < 6) {
        showValidationToast("Confirm password must be at least 6 characters.", { errEl: err });
        return;
      }
      if (password !== confirm) {
        showValidationToast("Password and confirm password must match.", { errEl: err });
        return;
      }
    }

    try {
      if (authModeSignIn) {
        await signInUser(email, password, { remember: Boolean(rememberCb?.checked) });
        showToast("Signed in successfully.");
      } else {
        await signUpUser(email, password, {
          fullName: signupFullname?.value.trim() ?? "",
          sellerEmail: email,
        });
        showToast("Account created successfully.");
      }
      try {
        if (rememberCb?.checked) {
          localStorage.setItem(AUTH_REMEMBER_EMAIL_KEY, email);
        } else {
          localStorage.removeItem(AUTH_REMEMBER_EMAIL_KEY);
        }
      } catch (_) {
        /* ignore */
      }
      window.location.hash = "#/dashboard";
    } catch (ex) {
      showValidationToast(mapAuthError(ex), { errEl: err });
    }
  });
}

let settingsSnapshot = null;
let settingsEditMode = false;
let pendingLogoDataUrl = null;
let pendingStampDataUrl = null;

function syncBrandingPreview(imgId, clearBtnId, dataUrl) {
  const img = document.getElementById(imgId);
  const clr = document.getElementById(clearBtnId);
  const has = Boolean(dataUrl && String(dataUrl).trim());
  if (img) {
    if (has) img.src = dataUrl;
    else img.removeAttribute("src");
    img.classList.toggle("hidden", !has);
  }
  clr?.classList.toggle("hidden", !has);
}

function populateGstStatesDatalist() {
  const dl = document.getElementById("gst-states-datalist");
  if (!dl) return;
  dl.innerHTML = GST_STATES.map((s) => `<option value="${escapeHtml(s.name)}">Code ${s.code}</option>`).join("");
}

function updateInvoicePrefixPreview() {
  const el = document.getElementById("set-invoice-prefix-preview");
  const inp = document.getElementById("set-invoice-prefix");
  if (!el) return;
  const sample = formatRule46InvoiceNumber({
    prefix: inp?.value || "",
    seq: 1,
    periodLabel: "2026-2027",
  });
  el.textContent = `Preview: ${sample} (${sample.length}/16 chars — GST Rule 46(b))`;
}

const SETTINGS_FIELDS = [
  "set-name",
  "set-address",
  "set-phone",
  "set-gstin",
  "set-email",
  "set-state-name",
  "set-state-code",
  "set-pan",
  "set-udyam",
  "set-contact-extra",
  "set-cgst-pct",
  "set-sgst-pct",
  "set-acc-holder",
  "set-bank-name",
  "set-bank-branch",
  "set-bank-account",
  "set-bank-ifsc",
  "set-upi-id",
  "set-invoice-prefix",
  "set-jurisdiction",
  "set-terms",
];

function readSettingsFormValues() {
  const vals = {};
  for (const id of SETTINGS_FIELDS) {
    const el = document.getElementById(id);
    vals[id] = el ? String(el.value ?? "").trim() : "";
  }
  return vals;
}

function applySettingsFormValues(vals) {
  if (!vals) return;
  for (const id of SETTINGS_FIELDS) {
    const el = document.getElementById(id);
    if (el) el.value = vals[id] ?? "";
  }
}

function isSettingsFormDirty() {
  if (!settingsSnapshot) return false;
  return JSON.stringify(readSettingsFormValues()) !== settingsSnapshot;
}

function setSettingsEditMode(editing) {
  settingsEditMode = Boolean(editing);
  const fieldset = document.getElementById("settings-fieldset");
  const modeBar = document.getElementById("settings-mode-bar");
  const badge = document.getElementById("settings-mode-badge");
  const badgeText = document.getElementById("settings-mode-badge-text");
  const hint = document.getElementById("settings-mode-hint");
  const btnEdit = document.getElementById("btn-settings-edit");
  const btnCancelTop = document.getElementById("btn-settings-cancel-top");
  const actions = document.getElementById("settings-form-actions");

  if (fieldset) fieldset.disabled = !settingsEditMode;
  modeBar?.classList.toggle("is-editing", settingsEditMode);
  if (badge) {
    badge.classList.toggle("is-readonly", !settingsEditMode);
    badge.classList.toggle("is-editing", settingsEditMode);
  }
  if (badgeText) badgeText.textContent = settingsEditMode ? "Editing" : "Read-only";
  if (hint) {
    hint.innerHTML = settingsEditMode
      ? "Review changes carefully before clicking <strong>Save settings</strong>."
      : "Click <strong>Edit settings</strong> to update your business or GST details.";
  }
  btnEdit?.classList.toggle("hidden", settingsEditMode);
  btnCancelTop?.classList.toggle("hidden", !settingsEditMode);
  actions?.classList.toggle("hidden", !settingsEditMode);
}

async function cancelSettingsEdit() {
  if (!settingsEditMode) return;
  if (isSettingsFormDirty()) {
    const ok = await confirmAction("Discard your unsaved changes to Business & GST settings?", {
      title: "Discard changes?",
      confirmLabel: "Discard changes",
      cancelLabel: "Keep editing",
    });
    if (!ok) return;
  }
  if (settingsSnapshot) {
    applySettingsFormValues(JSON.parse(settingsSnapshot));
  }
  const errEl = document.getElementById("settings-error");
  const okEl = document.getElementById("settings-success");
  if (errEl) errEl.textContent = "";
  if (okEl) okEl.textContent = "";
  setSettingsEditMode(false);
}

async function fillSettingsForm() {
  if (!currentUser) return;
  setSettingsEditMode(false);
  let s;
  try {
    s = await loadUserSettings(currentUser.uid);
  } catch (ex) {
    const errEl = document.getElementById("settings-error");
    const msg = formatAppError(ex, "Could not load settings.");
    showValidationToast(msg, { errEl });
    return;
  }
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v ?? "";
  };
  setVal("set-name", s.sellerName);
  setVal("set-address", s.sellerAddress);
  setVal("set-phone", s.sellerPhone);
  setVal("set-gstin", s.sellerGstin);
  setVal("set-email", s.sellerEmail);
  setVal("set-state-name", s.sellerStateName);
  setVal("set-state-code", s.sellerStateCode);
  setVal("set-pan", s.sellerPan);
  setVal("set-udyam", s.sellerUdyam);
  setVal("set-contact-extra", s.sellerContactExtra);
  setVal("set-cgst-pct", String(s.cgstPercent ?? 2.5));
  setVal("set-sgst-pct", String(s.sgstPercent ?? 2.5));
  document.getElementById("set-cgst-pct")?.dispatchEvent(new Event("input"));
  setVal("set-acc-holder", s.accountHolderName);
  setVal("set-bank-name", s.bankName);
  setVal("set-bank-branch", s.bankBranch);
  setVal("set-bank-account", s.bankAccount);
  setVal("set-bank-ifsc", s.bankIfsc);
  setVal("set-upi-id", s.sellerUpiId);
  setVal("set-invoice-prefix", s.invoicePrefix || "");
  updateInvoicePrefixPreview();
  pendingLogoDataUrl = s.sellerLogoDataUrl || "";
  pendingStampDataUrl = s.sellerStampDataUrl || "";
  syncBrandingPreview("set-logo-preview", "btn-set-logo-clear", pendingLogoDataUrl);
  syncBrandingPreview("set-stamp-preview", "btn-set-stamp-clear", pendingStampDataUrl);
  setVal("set-jurisdiction", s.jurisdictionFooter);
  setVal("set-terms", s.invoiceTerms);
  setBrandBusinessName(s.sellerName, { uid: currentUser.uid });
  settingsSnapshot = JSON.stringify(readSettingsFormValues());
  setSettingsEditMode(false);
  const errOk = document.getElementById("settings-error");
  const okOk = document.getElementById("settings-success");
  if (errOk) errOk.textContent = "";
  if (okOk) okOk.textContent = "";
}

/**
 * Full reload with cache bypass: clears Cache Storage + unregisters service workers, then navigates
 * with a one-time query param so the HTML document is re-fetched (works on mobile and desktop).
 */
async function hardRefreshApp() {
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch (_) {
    /* ignore */
  }
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch (_) {
    /* ignore */
  }
  const next = new URL(window.location.href);
  next.searchParams.set("_hr", String(Date.now()));
  window.location.replace(next.toString());
}

function setupSettingsHardRefresh() {
  const verEl = document.getElementById("settings-app-version-value");
  if (verEl) verEl.textContent = APP_VERSION;
  document.getElementById("btn-settings-hard-refresh")?.addEventListener("click", async () => {
    const ok = await confirmAction(
      "Reload the app and clear cached files? Unsaved form data on this page may be lost.",
      {
        title: "Hard refresh app?",
        confirmLabel: "Refresh now",
        cancelLabel: "Cancel",
      }
    );
    if (!ok) return;
    showToast("Refreshing app…", { type: "info" });
    void hardRefreshApp();
  });
}

function setupSettingsForm() {
  const form = document.getElementById("form-settings");
  if (!form) return;
  document.getElementById("btn-settings-edit")?.addEventListener("click", () => {
    const errEl = document.getElementById("settings-error");
    const okEl = document.getElementById("settings-success");
    if (errEl) errEl.textContent = "";
    if (okEl) okEl.textContent = "";
    setSettingsEditMode(true);
    document.getElementById("set-name")?.focus();
  });
  document.getElementById("btn-settings-cancel")?.addEventListener("click", () => {
    void cancelSettingsEdit();
  });
  document.getElementById("btn-settings-cancel-top")?.addEventListener("click", () => {
    void cancelSettingsEdit();
  });
  const prefixInp = document.getElementById("set-invoice-prefix");
  prefixInp?.addEventListener("input", updateInvoicePrefixPreview);

  const gstinInput = document.getElementById("set-gstin");
  gstinInput?.addEventListener("blur", () => {
    const st = stateFromGstin(gstinInput.value);
    if (!st) return;
    const sn = document.getElementById("set-state-name");
    const sc = document.getElementById("set-state-code");
    if (sn && !sn.value.trim()) sn.value = st.name;
    if (sc && !sc.value.trim()) sc.value = st.code;
  });

  const stateNameInput = document.getElementById("set-state-name");
  stateNameInput?.addEventListener("change", () => {
    const match = GST_STATES.find(
      (s) => s.name.toLowerCase() === stateNameInput.value.trim().toLowerCase()
    );
    const sc = document.getElementById("set-state-code");
    if (match && sc) sc.value = match.code;
  });

  document.getElementById("set-logo-file")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, { maxWidth: 320, maxHeight: 140 });
      pendingLogoDataUrl = dataUrl;
      syncBrandingPreview("set-logo-preview", "btn-set-logo-clear", dataUrl);
      showToast("Logo ready — click Save settings to apply.");
    } catch (ex) {
      e.target.value = "";
      showToast(ex?.message || "Could not process logo.", { type: "error" });
    }
  });
  document.getElementById("btn-set-logo-clear")?.addEventListener("click", () => {
    pendingLogoDataUrl = "";
    const f = document.getElementById("set-logo-file");
    if (f) f.value = "";
    syncBrandingPreview("set-logo-preview", "btn-set-logo-clear", "");
  });

  document.getElementById("set-stamp-file")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, { maxWidth: 280, maxHeight: 220 });
      pendingStampDataUrl = dataUrl;
      syncBrandingPreview("set-stamp-preview", "btn-set-stamp-clear", dataUrl);
      showToast("Stamp/signature ready — click Save settings to apply.");
    } catch (ex) {
      e.target.value = "";
      showToast(ex?.message || "Could not process stamp.", { type: "error" });
    }
  });
  document.getElementById("btn-set-stamp-clear")?.addEventListener("click", () => {
    pendingStampDataUrl = "";
    const f = document.getElementById("set-stamp-file");
    if (f) f.value = "";
    syncBrandingPreview("set-stamp-preview", "btn-set-stamp-clear", "");
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!settingsEditMode) return;
    const errEl = document.getElementById("settings-error");
    const okEl = document.getElementById("settings-success");
    if (errEl) errEl.textContent = "";
    if (okEl) okEl.textContent = "";
    if (!currentUser) return;

    const sellerName = document.getElementById("set-name").value.trim();
    const sellerAddress = document.getElementById("set-address").value.trim();
    const sellerPhone = document.getElementById("set-phone").value.trim();
    const sellerGstin = document.getElementById("set-gstin").value.trim().toUpperCase();
    const sellerPan = document.getElementById("set-pan").value.trim().toUpperCase();
    const cgst = parseFloat(document.getElementById("set-cgst-pct").value);
    const sgst = parseFloat(document.getElementById("set-sgst-pct").value);

    if (!sellerName || !sellerAddress || !sellerPhone) {
      showValidationToast("Fill business name, address, and phone.", { errEl });
      return;
    }
    if (!isValidGstinOptional(sellerGstin)) {
      showValidationToast("Enter a valid 15-character GSTIN (or leave blank).", { errEl });
      return;
    }
    if (!isValidPanOptional(sellerPan)) {
      showValidationToast("Enter a valid 10-character PAN (or leave blank).", { errEl });
      return;
    }
    const sellerUpiId = String(document.getElementById("set-upi-id")?.value || "").trim();
    if (sellerUpiId && !isValidUpiId(sellerUpiId)) {
      showValidationToast("Enter a valid UPI ID (e.g. business@okaxis) or leave blank.", { errEl });
      return;
    }
    if (Number.isNaN(cgst) || cgst < 0 || cgst > 100 || Number.isNaN(sgst) || sgst < 0 || sgst > 100) {
      showValidationToast("CGST and SGST must be between 0 and 100.", { errEl });
      return;
    }
    if (!isSettingsFormDirty() && pendingLogoDataUrl === null && pendingStampDataUrl === null) {
      showToast("No changes to save.", { type: "info" });
      setSettingsEditMode(false);
      return;
    }

    const okSave = await confirmAction(
      "Are you sure you want to save these changes to your Business & GST settings? They will apply to all future GST invoices.",
      {
        title: "Confirm save",
        confirmLabel: "Yes, save settings",
        cancelLabel: "Cancel",
      }
    );
    if (!okSave) return;

    try {
      await withLoading(
        () =>
          saveUserSettings(currentUser.uid, {
        sellerName,
        sellerAddress,
        sellerPhone,
        sellerGstin,
        sellerEmail: document.getElementById("set-email").value.trim(),
        sellerStateName: document.getElementById("set-state-name").value.trim(),
        sellerStateCode: document.getElementById("set-state-code").value.trim(),
        sellerPan,
        sellerUdyam: document.getElementById("set-udyam").value.trim(),
        sellerContactExtra: document.getElementById("set-contact-extra").value.trim(),
        cgstPercent: cgst,
        sgstPercent: sgst,
        accountHolderName: document.getElementById("set-acc-holder").value.trim(),
        bankName: document.getElementById("set-bank-name").value.trim(),
        bankBranch: document.getElementById("set-bank-branch").value.trim(),
        bankAccount: document.getElementById("set-bank-account").value.trim(),
        bankIfsc: document.getElementById("set-bank-ifsc").value.trim(),
        sellerUpiId,
        invoicePrefix: String(document.getElementById("set-invoice-prefix")?.value || "")
          .toUpperCase()
          .replace(/[^A-Z0-9-]/g, "")
          .slice(0, 6),
        sellerLogoDataUrl: typeof pendingLogoDataUrl === "string" ? pendingLogoDataUrl : undefined,
        sellerStampDataUrl: typeof pendingStampDataUrl === "string" ? pendingStampDataUrl : undefined,
        invoiceTerms: document.getElementById("set-terms").value.trim(),
        jurisdictionFooter: document.getElementById("set-jurisdiction").value.trim(),
          }),
        "Saving…"
      );
      settingsSnapshot = JSON.stringify(readSettingsFormValues());
      setBrandBusinessName(sellerName, { uid: currentUser.uid });
      setSettingsEditMode(false);
      okEl.textContent = "";
      showToast("Settings saved successfully.");
    } catch (ex) {
      showValidationToast(firestorePermissionHint(ex) || ex.message || "Could not save.", { errEl });
    }
  });
}

function firestorePermissionHint(ex) {
  const code = ex && ex.code;
  const msg = (ex && ex.message) || "";
  if (code === "permission-denied" || msg.includes("insufficient permissions")) {
    const pid = firebaseConfig.projectId || "your-project";
    const rulesUrl = `https://console.firebase.google.com/project/${pid}/firestore/rules`;
    return `Permission denied — Firestore rules are missing or not published for project “${pid}”. Open Rules, paste all of firestore.rules, click Publish: ${rulesUrl}`;
  }
  return "";
}

/** User-facing message for any thrown error (routing, Firestore, PDF, etc.). */
function formatAppError(ex, fallback) {
  return firestorePermissionHint(ex) || (ex && ex.message) || fallback || "Something went wrong.";
}

/**
 * Wraps route handlers so one failure does not leave an unhandled rejection.
 * @param {string} context
 * @param {() => Promise<void>} fn
 */
async function runRouteStep(context, fn) {
  try {
    await fn();
  } catch (ex) {
    const msg = formatAppError(ex, "Could not load this page.");
    showToast(msg, { type: "error" });
    console.error(`[${context}]`, ex);
  }
}

/** Local calendar date from yyyy-mm-dd (preview “Dated” matches invoice date field). */
function previewInvoiceDateFromPayload(p) {
  const iso = p && p.invoiceDateIso;
  const m = typeof iso === "string" && iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return new Date();
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(y, mo, day);
  if (d.getFullYear() === y && d.getMonth() === mo && d.getDate() === day) return d;
  return new Date();
}

function mergeSellerIntoInvoicePayload(payload, seller) {
  return {
    ...payload,
    sellerName: seller.sellerName,
    sellerSubtitle: "",
    sellerAddress: seller.sellerAddress,
    sellerPhone: seller.sellerPhone,
    sellerGstin: seller.sellerGstin || "",
    sellerEmail: seller.sellerEmail || "",
    sellerStateName: seller.sellerStateName || "",
    sellerStateCode: seller.sellerStateCode || "",
    sellerPan: seller.sellerPan || "",
    sellerUdyam: seller.sellerUdyam || "",
    sellerContactExtra: seller.sellerContactExtra || "",
    bankName: seller.bankName || "",
    bankBranch: seller.bankBranch || "",
    accountHolderName: seller.accountHolderName || "",
    bankAccount: seller.bankAccount || "",
    bankIfsc: seller.bankIfsc || "",
    sellerUpiId: seller.sellerUpiId || "",
    invoicePrefix: seller.invoicePrefix || "",
    sellerLogoDataUrl: seller.sellerLogoDataUrl || "",
    sellerStampDataUrl: seller.sellerStampDataUrl || "",
    invoiceTerms: seller.invoiceTerms || "",
    jurisdictionFooter: seller.jurisdictionFooter || "",
  };
}

function customerPayloadFromInvoice(p) {
  return {
    name: p.customerName,
    address: p.buyerAddress,
    phone: p.buyerPhone,
    gstin: p.buyerGstin,
    stateName: p.buyerStateName,
    stateCode: p.buyerStateCode,
    buyerPan: p.buyerPan || "",
    placeOfSupply: p.placeOfSupply || "",
    buyerContact: p.buyerContact || "",
    buyerEmail: p.buyerEmail || "",
    consigneeAddress: p.consigneeSameAsBuyer ? "" : p.consigneeAddress,
    consigneeName: p.consigneeSameAsBuyer ? "" : p.consigneeName || "",
    consigneeGstin: p.consigneeSameAsBuyer ? "" : p.consigneeGstin || "",
    consigneeStateName: p.consigneeSameAsBuyer ? "" : p.consigneeStateName || "",
    consigneeStateCode: p.consigneeSameAsBuyer ? "" : p.consigneeStateCode || "",
    consigneePhone: p.consigneeSameAsBuyer ? "" : p.consigneePhone || "",
    consigneeEmail: p.consigneeSameAsBuyer ? "" : p.consigneeEmail || "",
    consigneeSameAsBuyer: p.consigneeSameAsBuyer,
  };
}

function closeInvoicePreviewModal() {
  const modal = document.getElementById("invoice-preview-modal");
  const scroll = document.getElementById("invoice-preview-scroll");
  const previewErr = document.getElementById("invoice-preview-error");
  if (previewErr) previewErr.textContent = "";
  if (modal) {
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
  }
  if (scroll) scroll.innerHTML = "";
}

function setupInvoicePreviewModal() {
  const modal = document.getElementById("invoice-preview-modal");
  const backdrop = document.getElementById("invoice-preview-backdrop");
  const btnBack = document.getElementById("btn-invoice-preview-back");
  const btnGen = document.getElementById("btn-invoice-generate");
  if (!modal || !btnBack || !btnGen) return;

  btnBack.addEventListener("click", () => {
    closeInvoicePreviewModal();
    pendingInvoicePayload = null;
  });
  if (backdrop) {
    backdrop.addEventListener("click", () => {
      closeInvoicePreviewModal();
      pendingInvoicePayload = null;
    });
  }

  btnGen.addEventListener("click", async () => {
    const previewErr = document.getElementById("invoice-preview-error");
    const errEl = document.getElementById("invoice-form-error");
    if (previewErr) previewErr.textContent = "";
    if (errEl) errEl.textContent = "";

    if (!pendingInvoicePayload || !currentUser) {
      showToast("Preview expired. Close and use Preview invoice again.", { type: "error" });
      return;
    }
    const isEdit = Boolean(editingInvoiceId);
    const ok = await confirmAction(
      isEdit
        ? "Save these changes to the invoice? Customer outstanding will be updated if totals changed."
        : "Generate this GST invoice? Invoice number and date will be assigned and it will be saved.",
      {
        title: isEdit ? "Save invoice changes?" : "Generate invoice?",
        confirmLabel: isEdit ? "Save changes" : "Generate invoice",
        cancelLabel: "Cancel",
      }
    );
    if (!ok) return;

    const payload = pendingInvoicePayload;

    btnGen.disabled = true;
    try {
      await withLoading(async () => {
        const seller = await loadUserSettings(currentUser.uid);
        if (!seller.sellerName || !seller.sellerAddress || !seller.sellerPhone) {
          throw new Error("SELLER_INCOMPLETE");
        }

        let customerId = (payload.selectedCustomerId || "").trim();
        if (!customerId) {
          customerId = await addCustomer(db, currentUser.uid, customerPayloadFromInvoice(payload));
        } else {
          await updateCustomer(db, customerId, customerPayloadFromInvoice(payload));
        }

        const full = mergeSellerIntoInvoicePayload(payload, seller);
        full.customerId = customerId;
        delete full.selectedCustomerId;

        const isEdit = Boolean(editingInvoiceId);
        if (isEdit) {
          const savedId = editingInvoiceId;
          const { invoiceNumber } = await updateInvoice(db, currentUser.uid, savedId, full);
          pendingInvoicePayload = null;
          closeInvoicePreviewModal();
          editingInvoiceId = null;
          editingInvoiceSnapshot = null;
          invoiceFormApi.resetForm();
          setCreatePageEditMode(false);
          if (currentUser) {
            try {
              const list = await listCustomers(db, currentUser.uid);
              invoiceFormApi.setCustomerOptions(list);
            } catch (_) {}
            const s = await loadUserSettings(currentUser.uid);
            invoiceFormApi.setTaxRates(s.cgstPercent, s.sgstPercent);
          }
          showToast(`Invoice ${invoiceNumber} updated.`);
          bumpGlobalSearchIndex();
          window.location.hash = `#/invoice/${savedId}`;
        } else {
          const { id, invoiceNumber } = await saveInvoice(db, currentUser.uid, full);
          pendingInvoicePayload = null;
          closeInvoicePreviewModal();

          invoiceFormApi.resetForm();
          if (currentUser) {
            try {
              const list = await listCustomers(db, currentUser.uid);
              invoiceFormApi.setCustomerOptions(list);
            } catch (_) {}
            const s = await loadUserSettings(currentUser.uid);
            invoiceFormApi.setTaxRates(s.cgstPercent, s.sgstPercent);
          }
          showToast(`Invoice ${invoiceNumber} saved successfully.`);
          bumpGlobalSearchIndex();
          window.location.hash = `#/invoice/${id}`;
        }
      }, editingInvoiceId ? "Saving changes…" : "Saving invoice…");
    } catch (ex) {
      const msg =
        ex.message === "SELLER_INCOMPLETE"
          ? "Complete Business settings before creating an invoice."
          : firestorePermissionHint(ex) || ex.message || "Could not save invoice.";
      const detail =
        ex.code === "failed-precondition"
          ? `${msg} If this mentions an index, open the link in the browser console to create it.`
          : msg;
      if (ex.message === "SELLER_INCOMPLETE") {
        window.location.hash = "#/settings";
      }
      showValidationToast(detail, { errEl: previewErr, errEl2: errEl });
    } finally {
      btnGen.disabled = false;
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || modal.classList.contains("hidden")) return;
    closeInvoicePreviewModal();
    pendingInvoicePayload = null;
  });
}

function setupInvoiceForm() {
  document.getElementById("btn-create-qo-hide-banner")?.addEventListener("click", hideCreateQuickOrderBanner);

  invoiceFormApi = initInvoiceForm({
    isEditingInvoice: () => Boolean(editingInvoiceId),
    loadCustomer: (id) => getCustomerById(db, id),
    onPreview: async (payload) => {
      const errEl = document.getElementById("invoice-form-error");
      if (errEl) errEl.textContent = "";
      pendingInvoicePayload = null;
      if (!currentUser) return;

      try {
        const seller = await withLoading(
          () => loadUserSettings(currentUser.uid),
          "Loading…"
        );
        if (!seller.sellerName || !seller.sellerAddress || !seller.sellerPhone) {
          showValidationToast("Complete Business settings before creating a GST invoice.", { errEl });
          window.location.hash = "#/settings";
          return;
        }

        const merged = mergeSellerIntoInvoicePayload(payload, seller);

        let prevSnap = 0;
        if (editingInvoiceId && editingInvoiceSnapshot) {
          const oldInv = editingInvoiceSnapshot;
          const oldCustId = (oldInv.customerId || "").trim();
          const newCustId = (payload.selectedCustomerId || "").trim();
          const oldTotal = round2(Number(oldInv.total) || 0);
          const oldPaid = round2(Number(oldInv.amountPaidOnInvoice) || 0);
          const oldNet = round2(oldTotal - oldPaid);
          if (newCustId) {
            const c = await getCustomerById(db, newCustId);
            const b = round2(Number(c?.outstandingBalance) || 0);
            if (oldCustId === newCustId) {
              prevSnap = round2(b - oldNet);
            } else {
              prevSnap = b;
            }
          }
        } else if (payload.selectedCustomerId) {
          const c = await getCustomerById(db, payload.selectedCustomerId);
          prevSnap = round2(Number(c?.outstandingBalance) || 0);
        }

        const { amountPaidOnInvoice, normalizedStatus } = computeInvoicePaymentAmounts(
          payload.total,
          payload.paymentStatus,
          payload.amountPaidOnInvoice,
          prevSnap
        );
        const currSnap = round2(prevSnap + Number(payload.total) - amountPaidOnInvoice);

        const inv = {
          ...merged,
          date: editingInvoiceSnapshot ? editingInvoiceSnapshot.date : previewInvoiceDateFromPayload(merged),
          invoiceNumber: editingInvoiceSnapshot ? editingInvoiceSnapshot.invoiceNumber || "" : "",
          paymentStatus: normalizedStatus,
          paymentMethod: payload.paymentMethod || "credit_sale",
          amountPaidOnInvoice,
          previousBalanceSnapshot: prevSnap,
          currentBalanceSnapshot: currSnap,
          previousBalance: prevSnap,
          currentBalance: currSnap,
        };
        delete inv.selectedCustomerId;

        const scroll = document.getElementById("invoice-preview-scroll");
        const previewErr = document.getElementById("invoice-preview-error");
        if (previewErr) previewErr.textContent = "";
        if (!scroll) return;
        scroll.innerHTML = "";
        const wrap = document.createElement("div");
        wrap.className = "invoice-print-outer";
        wrap.appendChild(renderInvoiceDocument(inv));
        scroll.appendChild(wrap);

        const modal = document.getElementById("invoice-preview-modal");
        if (!modal) return;
        modal.classList.remove("hidden");
        modal.setAttribute("aria-hidden", "false");
        pendingInvoicePayload = payload;
      } catch (ex) {
        pendingInvoicePayload = null;
        const msg = firestorePermissionHint(ex) || ex.message || "Could not build preview.";
        showValidationToast(msg, { errEl });
      }
    },
  });
  invoiceFormApi.ensureOneRow();
}

function toggleEditConsigneeFields() {
  const same = document.getElementById("edit-cust-consignee-same")?.checked;
  const extra = document.getElementById("edit-cust-consignee-extra");
  if (!extra) return;
  const fields = extra.querySelectorAll("input, textarea");
  if (same) {
    extra.classList.add("hidden");
    fields.forEach((el) => {
      el.disabled = true;
    });
  } else {
    extra.classList.remove("hidden");
    fields.forEach((el) => {
      el.disabled = false;
    });
  }
}

let editingCustomerSnapshot = null;

function closeCustomerEditModal() {
  const modal = document.getElementById("customer-edit-modal");
  if (modal) {
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
  }
  editingCustomerId = null;
  editingCustomerSnapshot = null;
  const form = document.getElementById("form-edit-customer");
  if (form) form.reset();
  const errEl = document.getElementById("edit-customer-error");
  if (errEl) errEl.textContent = "";
  const titleText = document.getElementById("customer-edit-title-text");
  if (titleText) titleText.textContent = "Edit customer";
  const saveBtn = document.getElementById("btn-edit-customer-save");
  if (saveBtn) saveBtn.textContent = "Save changes";
  document.getElementById("edit-cust-opening-wrap")?.classList.add("hidden");
  const op = document.getElementById("edit-cust-opening");
  if (op) op.value = "";
  toggleEditConsigneeFields();
}

function normCustomerNameKey(s) {
  return String(s || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function normPhoneDigits(s) {
  return String(s || "").replace(/\D/g, "");
}

/**
 * Match quick order to an existing saved customer (name first, then phone).
 * @param {Array<{ id: string, name?: string, phone?: string }>} list
 * @param {{ customerName?: string, customerPhone?: string }} qo
 */
function findCustomerMatchingQuickOrder(list, qo) {
  if (!list?.length || !qo) return null;
  const qName = normCustomerNameKey(qo.customerName);
  const qPhone = normPhoneDigits(qo.customerPhone);
  if (!qName && qPhone.length < 8) return null;
  if (qName) {
    for (const c of list) {
      if (normCustomerNameKey(c.name) === qName) return c;
    }
  }
  if (qPhone.length >= 8) {
    for (const c of list) {
      if (normPhoneDigits(c.phone) === qPhone) return c;
    }
  }
  return null;
}

/**
 * Open Add customer with fields prefilled from a quick order (new / unknown buyer).
 * @param {{ customerName?: string, customerPhone?: string, memo?: string }} qo
 */
function openCustomerAddModalFromQuickOrder(qo) {
  if (!currentUser || !qo) return;
  openCustomerAddModal();
  const name = (qo.customerName || "").trim();
  const phone = (qo.customerPhone || "").trim();
  const memo = (qo.memo || "").trim();
  if (name) document.getElementById("edit-cust-name").value = name;
  if (phone) document.getElementById("edit-cust-phone").value = phone;
  if (memo) {
    const contact = document.getElementById("edit-cust-contact");
    if (contact && !contact.value.trim()) contact.value = memo.slice(0, 200);
  }
}

function openCustomerAddModal() {
  if (!currentUser) return;
  const errEl = document.getElementById("edit-customer-error");
  if (errEl) errEl.textContent = "";
  editingCustomerId = null;
  const form = document.getElementById("form-edit-customer");
  if (form) form.reset();
  document.getElementById("edit-cust-consignee-same").checked = true;
  toggleEditConsigneeFields();
  const op = document.getElementById("edit-cust-opening");
  if (op) op.value = "";
  document.getElementById("edit-cust-opening-wrap")?.classList.remove("hidden");
  const titleText = document.getElementById("customer-edit-title-text");
  if (titleText) titleText.textContent = "Add customer";
  const saveBtn = document.getElementById("btn-edit-customer-save");
  if (saveBtn) saveBtn.textContent = "Add customer";
  const modal = document.getElementById("customer-edit-modal");
  if (!modal) return;
  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden", "false");
  document.getElementById("edit-cust-name")?.focus();
}

async function openCustomerEditModal(customerId) {
  if (!currentUser || !customerId) return;
  const errEl = document.getElementById("edit-customer-error");
  if (errEl) errEl.textContent = "";

  let c;
  try {
    c = await withLoading(() => getCustomerById(db, customerId), "Loading…");
  } catch (ex) {
    showToast(formatAppError(ex, "Could not load customer."), { type: "error" });
    return;
  }
  if (!c) {
    showToast("Customer not found.", { type: "error" });
    return;
  }
  if (c.userId && c.userId !== currentUser.uid) {
    showToast("You cannot edit this customer.", { type: "error" });
    return;
  }

  editingCustomerId = customerId;
  document.getElementById("edit-cust-name").value = c.name || "";
  document.getElementById("edit-cust-address").value = c.address || "";
  document.getElementById("edit-cust-phone").value = c.phone || "";
  document.getElementById("edit-cust-gstin").value = c.gstin || "";
  document.getElementById("edit-cust-state").value = c.stateName || "";
  document.getElementById("edit-cust-state-code").value = c.stateCode || "";
  document.getElementById("edit-cust-pan").value = c.buyerPan || "";
  document.getElementById("edit-cust-place").value = c.placeOfSupply || "";
  document.getElementById("edit-cust-contact").value = c.buyerContact || "";
  document.getElementById("edit-cust-email").value = c.buyerEmail || "";

  const same = c.consigneeSameAsBuyer !== false;
  document.getElementById("edit-cust-consignee-same").checked = same;
  toggleEditConsigneeFields();
  if (!same) {
    document.getElementById("edit-cust-consignee-name").value = c.consigneeName || "";
    document.getElementById("edit-cust-consignee-address").value = c.consigneeAddress || "";
    document.getElementById("edit-cust-consignee-state").value = c.consigneeStateName || "";
    document.getElementById("edit-cust-consignee-state-code").value = c.consigneeStateCode || "";
    document.getElementById("edit-cust-consignee-gstin").value = c.consigneeGstin || "";
    document.getElementById("edit-cust-consignee-phone").value = c.consigneePhone || "";
    document.getElementById("edit-cust-consignee-email").value = c.consigneeEmail || "";
  }

  editingCustomerSnapshot = JSON.stringify({
    name: (c.name || "").trim(),
    address: (c.address || "").trim(),
    phone: (c.phone || "").trim(),
    gstin: (c.gstin || "").trim().toUpperCase(),
    stateName: (c.stateName || "").trim(),
    stateCode: (c.stateCode || "").trim(),
    buyerPan: (c.buyerPan || "").trim().toUpperCase(),
    placeOfSupply: (c.placeOfSupply || "").trim(),
    buyerContact: (c.buyerContact || "").trim(),
    buyerEmail: (c.buyerEmail || "").trim(),
    consigneeSameAsBuyer: same,
    consigneeName: same ? "" : (c.consigneeName || "").trim(),
    consigneeAddress: same ? "" : (c.consigneeAddress || "").trim(),
    consigneeGstin: same ? "" : (c.consigneeGstin || "").trim().toUpperCase(),
    consigneeStateName: same ? "" : (c.consigneeStateName || "").trim(),
    consigneeStateCode: same ? "" : (c.consigneeStateCode || "").trim(),
    consigneePhone: same ? "" : (c.consigneePhone || "").trim(),
    consigneeEmail: same ? "" : (c.consigneeEmail || "").trim(),
  });

  document.getElementById("edit-cust-opening-wrap")?.classList.add("hidden");
  const titleText = document.getElementById("customer-edit-title-text");
  if (titleText) titleText.textContent = "Edit customer";
  const saveBtn = document.getElementById("btn-edit-customer-save");
  if (saveBtn) saveBtn.textContent = "Save changes";

  const modal = document.getElementById("customer-edit-modal");
  if (!modal) return;
  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden", "false");
  document.getElementById("edit-cust-name")?.focus();
}

function closeCustomerPaymentModal() {
  paymentCustomerId = null;
  payTxModalList = [];
  payTxModalPageIndex = 0;
  const modal = document.getElementById("customer-payment-modal");
  if (modal) {
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
  }
  const form = document.getElementById("form-customer-payment");
  if (form) form.reset();
  const errEl = document.getElementById("customer-payment-error");
  if (errEl) errEl.textContent = "";
  const editHint = document.getElementById("customer-payment-edit-hint");
  if (editHint) {
    editHint.textContent = "";
    editHint.classList.add("hidden");
  }
  const saveBtn = document.getElementById("btn-customer-payment-save");
  if (saveBtn) saveBtn.textContent = "Save payment";
  const ul = document.getElementById("pay-tx-list");
  if (ul) ul.innerHTML = "";
  const payPag = document.getElementById("pay-tx-pagination");
  if (payPag) {
    payPag.innerHTML = "";
    payPag.hidden = true;
  }
}

/**
 * Renders tick boxes for open invoices (order = allocation priority for selected items).
 * @param {HTMLElement | null} container
 * @param {Array<{ id: string, label: string, owed?: number }>} invRows
 * @param {Set<string> | string[] | null} preselectedIds
 */
function renderPaymentInvoiceChecklist(container, invRows, preselectedIds) {
  if (!container) return;
  container.innerHTML = "";
  const selected =
    preselectedIds instanceof Set
      ? preselectedIds
      : new Set((preselectedIds || []).map((x) => String(x)));

  if (!invRows.length) {
    const p = document.createElement("p");
    p.className = "muted small pay-invoice-checklist-empty";
    p.textContent = "No unpaid or partial invoices for this customer.";
    container.appendChild(p);
    return;
  }

  for (const r of invRows) {
    const row = document.createElement("label");
    row.className =
      r.kind === "opening" ? "pay-inv-picker-row pay-inv-picker-row--opening" : "pay-inv-picker-row";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = r.id;
    cb.className = "pay-inv-picker-cb pay-invoice-cb";
    cb.dataset.owed = String(round2(Number(r.owed) || 0));
    cb.checked = selected.has(r.id);

    const owed = round2(Number(r.owed) || 0);
    const invNum =
      r.kind === "opening"
        ? "Opening / non-invoice outstanding"
        : String(r.invoiceNumber || "").trim() || String(r.id).slice(0, 10);
    const { label: stLabel, mod: stMod } = historyPaymentStatusBadge(r.paymentStatus);

    const numEl = document.createElement("span");
    numEl.className = "pay-inv-picker__num";
    numEl.textContent = invNum;
    numEl.title = invNum;

    const badge = document.createElement("span");
    badge.className = `history-inv-status pay-inv-picker-badge ${stMod}`;
    badge.textContent = stLabel;

    const amtEl = document.createElement("span");
    amtEl.className = "pay-inv-picker__amt";
    amtEl.textContent = `₹ ${owed.toFixed(2)}`;

    row.appendChild(cb);
    row.appendChild(numEl);
    row.appendChild(badge);
    row.appendChild(amtEl);
    container.appendChild(row);
  }
}

/** Checked invoice ids in DOM list order (matches oldest-first from server). */
function getPaymentSelectedInvoiceIds() {
  const container = document.getElementById("pay-invoice-checkboxes");
  if (!container) return [];
  const ids = [];
  container.querySelectorAll("input.pay-invoice-cb").forEach((cb) => {
    if (cb.checked) ids.push(cb.value);
  });
  return ids;
}

/** Sum of outstanding (owed) for currently checked invoices — used for validation. */
function getPaymentSelectedInvoicesOwedTotal() {
  const container = document.getElementById("pay-invoice-checkboxes");
  if (!container) return 0;
  let sum = 0;
  container.querySelectorAll("input.pay-invoice-cb:checked").forEach((cb) => {
    sum += round2(Number(cb.dataset.owed) || 0);
  });
  return round2(sum);
}

/** Opening portion of a standalone payment: stored field, or inferred from amount − sum(invoice applications). */
function standalonePaymentOpeningDisplay(tx) {
  const stored = round2(Number(tx.openingBalanceApplied) || 0);
  if (stored > 0.02) return { amount: stored, inferred: false };
  const amt = round2(Number(tx.amount) || 0);
  const invSum = Array.isArray(tx.allocatedInvoices)
    ? tx.allocatedInvoices.reduce(
        (s, a) => round2(s + round2(Number(a.amountApplied) || 0)),
        0
      )
    : 0;
  const inferred = round2(amt - invSum);
  if (inferred > 0.02) return { amount: inferred, inferred: true };
  return { amount: 0, inferred: false };
}

function renderPayTxModalPage() {
  const ul = document.getElementById("pay-tx-list");
  const pagEl = document.getElementById("pay-tx-pagination");
  if (!ul) return;
  ul.innerHTML = "";
  const txs = payTxModalList;
  const typeShort = (t) => {
    if (t === "INVOICE_TOTAL") return "Invoice total";
    if (t === "PAYMENT_ON_INVOICE") return "Payment (on invoice)";
    if (t === "PAYMENT_STANDALONE") return "Payment in";
    if (t === "INVOICE_ADJUSTMENT") return "Invoice adjustment";
    if (t === "INVOICE_DELETED") return "Invoice deleted";
    return t || "Entry";
  };
  const txAmount = (tx) => {
    if (
      (tx.type === "INVOICE_ADJUSTMENT" || tx.type === "INVOICE_DELETED") &&
      tx.receivableDelta != null
    ) {
      return round2(Number(tx.receivableDelta));
    }
    return round2(Number(tx.amount) || 0);
  };
  const txRowClass = (type) => {
    if (type === "INVOICE_TOTAL") return "pay-tx--invoice";
    if (type === "PAYMENT_ON_INVOICE" || type === "PAYMENT_STANDALONE") return "pay-tx--payment";
    if (type === "INVOICE_ADJUSTMENT") return "pay-tx--adjustment";
    if (type === "INVOICE_DELETED") return "pay-tx--invoice-deleted";
    return "pay-tx--other";
  };
  if (!txs.length) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = "No transactions yet.";
    ul.appendChild(li);
    if (pagEl) {
      pagEl.innerHTML = "";
      pagEl.hidden = true;
    }
    return;
  }
  const pag = paginateSlice(txs, payTxModalPageIndex, PAY_TX_PAGE_SIZE);
  payTxModalPageIndex = pag.pageIndex;
  const latestPay = findLatestActiveStandalonePayment(txs);

  for (const tx of pag.slice) {
    const li = document.createElement("li");
    li.className = txRowClass(tx.type);
    if (tx.type === "PAYMENT_STANDALONE" && tx.ledgerStatus === "revoked") {
      li.classList.add("pay-tx--revoked");
    }

    if (tx.type === "PAYMENT_STANDALONE") {
      li.classList.add("pay-tx--standalone");
      const amt = txAmount(tx);
      const receivedLabel = tx.amountReceivedDate ? formatInvoiceDate(tx.amountReceivedDate) : "—";
      const sys = tx.recordedAt || tx.createdAt;
      const sysStr = sys ? formatInvoiceDateTime(sys) : "—";
      const methodLabel = tx.paymentMethod ? paymentMethodLabel(tx.paymentMethod) : "—";
      const noteLabel = String(tx.note ?? "").trim();

      const card = document.createElement("div");
      card.className = "pay-tx-card";

      const titleRow = document.createElement("div");
      titleRow.className = "pay-tx-card__head";
      const title = document.createElement("span");
      title.className = "pay-tx-card__title";
      title.textContent = "Payment received";
      titleRow.appendChild(title);
      if (tx.ledgerStatus === "revoked") {
        const badge = document.createElement("span");
        badge.className = "pay-tx-badge pay-tx-badge--revoked";
        badge.textContent = "Revoked";
        titleRow.appendChild(badge);
      }
      const amtStrong = document.createElement("span");
      amtStrong.className = "pay-tx-card__amount";
      amtStrong.textContent = `₹ ${amt.toFixed(2)}`;
      titleRow.appendChild(amtStrong);
      card.appendChild(titleRow);

      const meta = document.createElement("dl");
      meta.className = "pay-tx-meta";
      const metaRows = [
        ["Received date", receivedLabel],
        ["Method", methodLabel],
        ["Recorded in app", sysStr],
        ["Note", noteLabel],
      ];
      for (const [dt, dd] of metaRows) {
        const dEl = document.createElement("dt");
        dEl.textContent = dt;
        const ddEl = document.createElement("dd");
        ddEl.textContent = dd;
        if (dt === "Note") ddEl.classList.add("pay-tx-meta__note");
        meta.appendChild(dEl);
        meta.appendChild(ddEl);
      }
      card.appendChild(meta);

      const { amount: openingAmt, inferred: openingInferred } = standalonePaymentOpeningDisplay(tx);
      const hasInvAlloc = Array.isArray(tx.allocatedInvoices) && tx.allocatedInvoices.length > 0;

      if (openingAmt > 0.02 || hasInvAlloc) {
        const allocTitle = document.createElement("div");
        allocTitle.className = "pay-tx-alloc-title";
        allocTitle.textContent = "Applied breakdown";
        card.appendChild(allocTitle);

        const table = document.createElement("table");
        table.className = "pay-tx-alloc-table pay-tx-alloc-table--breakdown";
        const thead = document.createElement("thead");
        thead.innerHTML =
          "<tr><th>Applied to</th><th class=\"num\">Amount</th><th>Status</th><th class=\"num\">Detail</th></tr>";
        table.appendChild(thead);
        const tbody = document.createElement("tbody");

        if (openingAmt > 0.02) {
          const trO = document.createElement("tr");
          trO.className = "pay-tx-alloc-row pay-tx-alloc-row--opening";
          const tdLabel = document.createElement("td");
          tdLabel.textContent = "Opening / non-invoice outstanding";
          const tdAp = document.createElement("td");
          tdAp.className = "num";
          tdAp.textContent = `₹${openingAmt.toFixed(2)}`;
          const tdSt = document.createElement("td");
          tdSt.className = "pay-tx-status-cell";
          tdSt.textContent = "—";
          const tdNote = document.createElement("td");
          tdNote.className = "pay-tx-alloc-opening-note";
          tdNote.textContent = openingInferred
            ? "Opening balance reduced (inferred from totals)"
            : "Opening balance reduced";
          trO.appendChild(tdLabel);
          trO.appendChild(tdAp);
          trO.appendChild(tdSt);
          trO.appendChild(tdNote);
          tbody.appendChild(trO);
        }

        if (hasInvAlloc) {
          for (const a of tx.allocatedInvoices) {
            const tr = document.createElement("tr");
            const num = a.invoiceNumber || a.invoiceId || "—";
            const ap = round2(Number(a.amountApplied) || 0);
            const sb = String(a.statusBefore ?? "—");
            const sa = String(a.statusAfter ?? "—");
            const pb = round2(Number(a.paidBefore) || 0);
            const pa = round2(Number(a.paidAfter) || 0);
            const tdInv = document.createElement("td");
            tdInv.textContent = num;
            const tdAp2 = document.createElement("td");
            tdAp2.className = "num";
            tdAp2.textContent = `₹${ap.toFixed(2)}`;
            const tdSt2 = document.createElement("td");
            tdSt2.className = "pay-tx-status-cell";
            tdSt2.textContent = `${sb} → ${sa}`;
            const tdPaid = document.createElement("td");
            tdPaid.className = "num pay-tx-paid-range";
            tdPaid.textContent = `₹${pb.toFixed(2)} → ₹${pa.toFixed(2)}`;
            tr.appendChild(tdInv);
            tr.appendChild(tdAp2);
            tr.appendChild(tdSt2);
            tr.appendChild(tdPaid);
            tbody.appendChild(tr);
          }
        }

        table.appendChild(tbody);
        card.appendChild(table);
      }

      const { amount: openingForRevoke } = standalonePaymentOpeningDisplay(tx);
      if (
        latestPay &&
        tx.id === latestPay.id &&
        tx.ledgerStatus !== "revoked" &&
        paymentCustomerId &&
        (hasInvAlloc || openingForRevoke > 0.02)
      ) {
        const actions = document.createElement("div");
        actions.className = "pay-tx-actions";
        const btnRev = document.createElement("button");
        btnRev.type = "button";
        btnRev.className = "btn btn-secondary btn-small";
        btnRev.textContent = "Revoke";
        btnRev.dataset.payRevoke = tx.id;
        actions.appendChild(btnRev);
        card.appendChild(actions);
      }

      li.appendChild(card);
    } else {
      const amt = txAmount(tx);
      const dt = tx.createdAt ? formatInvoiceDate(tx.createdAt) : "—";
      const invNo = tx.invoiceNumber ? tx.invoiceNumber : "";
      const modePart =
        (tx.type === "PAYMENT_ON_INVOICE" || tx.type === "PAYMENT_STANDALONE") && tx.paymentMethod
          ? paymentMethodLabel(tx.paymentMethod)
          : "";

      li.classList.add("pay-tx-line--compact");
      const row = document.createElement("div");
      row.className = "pay-tx-line";
      const dateEl = document.createElement("span");
      dateEl.className = "pay-tx-line__date";
      dateEl.textContent = dt;
      const typeEl = document.createElement("span");
      typeEl.className = "pay-tx-line__type";
      typeEl.textContent =
        tx.type === "INVOICE_DELETED"
          ? `Invoice deleted${invNo ? ` · ${invNo}` : ""}`
          : typeShort(tx.type);
      row.appendChild(dateEl);
      row.appendChild(typeEl);
      if (modePart) {
        const mEl = document.createElement("span");
        mEl.className = "pay-tx-line__method";
        mEl.textContent = modePart;
        row.appendChild(mEl);
      }
      if (invNo && tx.type !== "INVOICE_DELETED") {
        const refEl = document.createElement("span");
        refEl.className = "pay-tx-line__ref";
        refEl.textContent = invNo;
        row.appendChild(refEl);
      }
      const amtEl = document.createElement("span");
      amtEl.className = "pay-tx-line__amt";
      amtEl.textContent = `₹ ${amt.toFixed(2)}`;
      row.appendChild(amtEl);
      li.appendChild(row);
      if (tx.type === "INVOICE_DELETED") {
        const sub = document.createElement("div");
        sub.className = "pay-tx-line-sub pay-tx-line-sub--deleted muted small";
        const tot = tx.total != null ? round2(Number(tx.total)) : null;
        const net = tx.netReceivableRemoved != null ? round2(Number(tx.netReceivableRemoved)) : null;
        sub.textContent = [
          tot != null ? `Total was ₹${tot.toFixed(2)}` : "",
          net != null ? `Net on invoice ₹${net.toFixed(2)} (removed from balance)` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        li.appendChild(sub);
      }
    }

    ul.appendChild(li);
  }
  mountPaginationBar(pagEl, {
    pageIndex: pag.pageIndex,
    pageSize: PAY_TX_PAGE_SIZE,
    total: txs.length,
    onPageChange: (i) => {
      payTxModalPageIndex = i;
      renderPayTxModalPage();
    },
  });
}

async function openCustomerPaymentModal(customerId) {
  if (!currentUser || !customerId) return;
  const errEl = document.getElementById("customer-payment-error");
  if (errEl) errEl.textContent = "";

  let c;
  try {
    c = await withLoading(() => getCustomerById(db, customerId), "Loading…");
  } catch (ex) {
    showToast(formatAppError(ex, "Could not load customer."), { type: "error" });
    return;
  }
  if (!c) {
    showToast("Customer not found.", { type: "error" });
    return;
  }
  paymentCustomerId = customerId;

  const forEl = document.getElementById("customer-payment-for");
  if (forEl) forEl.textContent = c.name ? `Customer: ${c.name}` : "";
  const outEl = document.getElementById("customer-payment-outstanding");
  if (outEl) outEl.textContent = `₹ ${round2(Number(c.outstandingBalance) || 0).toFixed(2)}`;
  window.__ebPayModalOutstanding = round2(Number(c.outstandingBalance) || 0);
  if (typeof window.__ebSyncPayPreview === "function") window.__ebSyncPayPreview();

  const form = document.getElementById("form-customer-payment");
  if (form) form.reset();

  const editHint = document.getElementById("customer-payment-edit-hint");
  if (editHint) {
    editHint.textContent = "";
    editHint.classList.add("hidden");
  }
  const saveBtn = document.getElementById("btn-customer-payment-save");
  if (saveBtn) saveBtn.textContent = "Save payment";

  payTxModalPageIndex = 0;
  try {
    payTxModalList = await listMoneyTransactionsForCustomer(db, currentUser.uid, customerId, 100);
    renderPayTxModalPage();
  } catch (_) {
    payTxModalList = [];
    const ul = document.getElementById("pay-tx-list");
    if (ul) {
      ul.innerHTML = "";
      const li = document.createElement("li");
      li.className = "muted";
      li.textContent = "Could not load transactions.";
      ul.appendChild(li);
    }
    const payPag = document.getElementById("pay-tx-pagination");
    if (payPag) {
      payPag.innerHTML = "";
      payPag.hidden = true;
    }
  }

  const checklistEl = document.getElementById("pay-invoice-checkboxes");
  let invRows = [];
  try {
    invRows = await listOpenInvoicesForPaymentSelect(db, currentUser.uid, customerId);
  } catch (_) {
    invRows = [];
  }
  invRows = mergeOpeningRowIntoPaymentSelect(c, invRows);

  const dateInp = document.getElementById("pay-received-date");
  if (dateInp) {
    dateInp.value = todayIsoDate();
  }

  renderPaymentInvoiceChecklist(checklistEl, invRows, null);
  const payTxDetails = document.getElementById("pay-tx-details");
  if (payTxDetails && invRows.some((r) => r.kind === "opening")) {
    payTxDetails.open = true;
  }

  const modal = document.getElementById("customer-payment-modal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
  }
  document.getElementById("pay-amount")?.focus();
}

function setupCustomerPaymentModal() {
  const form = document.getElementById("form-customer-payment");
  const btnCancel = document.getElementById("btn-customer-payment-cancel");
  const backdrop = document.getElementById("customer-payment-backdrop");
  const txListEl = document.getElementById("pay-tx-list");
  if (!form || !btnCancel) return;

  btnCancel.addEventListener("click", () => closeCustomerPaymentModal());
  backdrop?.addEventListener("click", () => closeCustomerPaymentModal());

  txListEl?.addEventListener("click", async (e) => {
    const revokeBtn = e.target.closest("[data-pay-revoke]");
    if (!revokeBtn) return;
    if (!paymentCustomerId || !currentUser) return;
    const txId = revokeBtn.dataset?.payRevoke;
    if (!txId) return;

    if (
      !(await confirmAction("Revoke this payment? Invoice balances and outstanding will be restored.", {
        title: "Revoke payment?",
        confirmLabel: "Revoke payment",
        cancelLabel: "Cancel",
        danger: true,
      }))
    ) {
      return;
    }
    try {
      await withLoading(
        () =>
          revokeCustomerPayment(db, currentUser.uid, {
            customerId: paymentCustomerId,
            transactionId: txId,
          }),
        "Revoking…"
      );
      showToast("Payment revoked.");
      payTxModalList = await listMoneyTransactionsForCustomer(db, currentUser.uid, paymentCustomerId, 100);
      payTxModalPageIndex = 0;
      renderPayTxModalPage();
      const c = await getCustomerById(db, paymentCustomerId);
      const outEl = document.getElementById("customer-payment-outstanding");
      if (outEl && c) outEl.textContent = `₹ ${round2(Number(c.outstandingBalance) || 0).toFixed(2)}`;
      if (c) window.__ebPayModalOutstanding = round2(Number(c.outstandingBalance) || 0);
      if (typeof window.__ebSyncPayPreview === "function") window.__ebSyncPayPreview();
      await renderCustomersPage();
    } catch (ex) {
      showToast(firestorePermissionHint(ex) || ex.message || "Could not revoke.", { type: "error" });
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("customer-payment-error");
    if (errEl) errEl.textContent = "";
    if (!paymentCustomerId || !currentUser) return;

    const raw = parseFloat(document.getElementById("pay-amount")?.value);
    if (!Number.isFinite(raw) || raw <= 0) {
      showValidationToast("Enter a valid amount.", { errEl });
      return;
    }
    const amt = round2(raw);
    const method = document.getElementById("pay-method")?.value || "other";
    const note = document.getElementById("pay-note")?.value?.trim() || "";
    const amountReceivedDateIso = document.getElementById("pay-received-date")?.value?.trim() || todayIsoDate();
    const selectedInvoiceIds = getPaymentSelectedInvoiceIds();
    const uniqueSelected = [...new Set(selectedInvoiceIds.map((x) => String(x || "").trim()).filter(Boolean))];

    if (uniqueSelected.length > 1) {
      const sumOwedSelected = getPaymentSelectedInvoicesOwedTotal();
      if (amt < sumOwedSelected - 1e-6) {
        showValidationToast(
          "The amount received is less than the total outstanding on the rows you ticked (including opening balance if selected). Untick one or more items, or enter a higher amount.",
          { errEl }
        );
        return;
      }
    }

    const okPay = await confirmAction(
      `Record receipt of ₹ ${amt.toFixed(2)} received from this customer? Outstanding balances will be updated.`,
      {
        title: "Record receipt?",
        confirmLabel: "Save receipt",
        cancelLabel: "Cancel",
      }
    );
    if (!okPay) return;

    try {
      await withLoading(
        () =>
          recordCustomerPayment(db, currentUser.uid, {
            customerId: paymentCustomerId,
            amount: amt,
            paymentMethod: method,
            note,
            amountReceivedDateIso,
            selectedInvoiceIds,
          }),
        "Saving payment…"
      );
      showToast("Payment recorded.");
      bumpGlobalSearchIndex();
      closeCustomerPaymentModal();
      await renderCustomersPage();
    } catch (ex) {
      showValidationToast(firestorePermissionHint(ex) || ex.message || "Could not save payment.", { errEl });
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const modal = document.getElementById("customer-payment-modal");
    if (!modal || modal.classList.contains("hidden")) return;
    closeCustomerPaymentModal();
  });
}

function setupCustomerEditModal() {
  const form = document.getElementById("form-edit-customer");
  const btnCancel = document.getElementById("btn-edit-customer-cancel");
  const backdrop = document.getElementById("customer-edit-backdrop");
  const sameCb = document.getElementById("edit-cust-consignee-same");
  if (!form || !btnCancel) return;

  sameCb?.addEventListener("change", toggleEditConsigneeFields);

  btnCancel.addEventListener("click", () => {
    closeCustomerEditModal();
  });
  backdrop?.addEventListener("click", () => {
    closeCustomerEditModal();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("edit-customer-error");
    if (errEl) errEl.textContent = "";
    if (!currentUser) return;

    const name = document.getElementById("edit-cust-name").value.trim();
    const address = document.getElementById("edit-cust-address").value.trim();
    const phone = document.getElementById("edit-cust-phone").value.trim();
    const gstin = document.getElementById("edit-cust-gstin").value.trim().toUpperCase();
    const buyerPan = document.getElementById("edit-cust-pan").value.trim().toUpperCase();
    const consigneeGstin = document.getElementById("edit-cust-consignee-gstin").value.trim().toUpperCase();
    const consigneeSame = document.getElementById("edit-cust-consignee-same").checked;

    if (!name) {
      showValidationToast("Enter buyer name.", { errEl });
      return;
    }
    if (!address) {
      showValidationToast("Enter address.", { errEl });
      return;
    }
    if (!phone) {
      showValidationToast("Enter phone number.", { errEl });
      return;
    }
    if (!isValidGstinOptional(gstin)) {
      showValidationToast("Invalid GSTIN format (optional field).", { errEl });
      return;
    }
    if (!isValidPanOptional(buyerPan)) {
      showValidationToast("Invalid PAN format (optional field).", { errEl });
      return;
    }
    if (!consigneeSame) {
      if (!document.getElementById("edit-cust-consignee-name").value.trim()) {
        showValidationToast("Enter consignee name or mark same as buyer.", { errEl });
        return;
      }
      if (!document.getElementById("edit-cust-consignee-address").value.trim()) {
        showValidationToast("Enter consignee address.", { errEl });
        return;
      }
      if (!isValidGstinOptional(consigneeGstin)) {
        showValidationToast("Invalid consignee GSTIN format (optional field).", { errEl });
        return;
      }
    }

    const payload = {
      name,
      address,
      phone,
      gstin,
      stateName: document.getElementById("edit-cust-state").value.trim(),
      stateCode: document.getElementById("edit-cust-state-code").value.trim(),
      buyerPan,
      placeOfSupply: document.getElementById("edit-cust-place").value.trim(),
      buyerContact: document.getElementById("edit-cust-contact").value.trim(),
      buyerEmail: document.getElementById("edit-cust-email").value.trim(),
      consigneeSameAsBuyer: consigneeSame,
      consigneeName: consigneeSame ? "" : document.getElementById("edit-cust-consignee-name").value.trim(),
      consigneeAddress: consigneeSame ? "" : document.getElementById("edit-cust-consignee-address").value.trim(),
      consigneeGstin: consigneeSame ? "" : consigneeGstin,
      consigneeStateName: consigneeSame ? "" : document.getElementById("edit-cust-consignee-state").value.trim(),
      consigneeStateCode: consigneeSame ? "" : document.getElementById("edit-cust-consignee-state-code").value.trim(),
      consigneePhone: consigneeSame ? "" : document.getElementById("edit-cust-consignee-phone").value.trim(),
      consigneeEmail: consigneeSame ? "" : document.getElementById("edit-cust-consignee-email").value.trim(),
    };

    if (!editingCustomerId) {
      const rawOp = document.getElementById("edit-cust-opening")?.value?.trim() ?? "";
      let opening = 0;
      if (rawOp !== "") {
        const p = parseFloat(rawOp);
        if (!Number.isFinite(p) || p < 0) {
          showValidationToast("Opening outstanding must be zero or a positive amount.", { errEl });
          return;
        }
        opening = round2(p);
      }
      const okAdd = await confirmAction(
        `Add "${name}" to your customer directory?`,
        {
          title: "Add customer?",
          confirmLabel: "Yes, add customer",
          cancelLabel: "Cancel",
        }
      );
      if (!okAdd) return;
      try {
        const newId = await withLoading(
          () => addCustomer(db, currentUser.uid, { ...payload, outstandingBalance: opening }),
          "Saving…"
        );
        closeCustomerEditModal();
        const { route: routeName } = parseHash();
        if (routeName === "create" && invoiceFormApi && currentUser) {
          try {
            const list = await listCustomers(db, currentUser.uid);
            invoiceFormApi.setCustomerOptions(list);
            await invoiceFormApi.selectCustomerById(newId);
            showToast("Customer saved and linked to this invoice.");
          } catch (_) {
            showToast("Customer added.");
          }
          bumpGlobalSearchIndex();
        } else {
          showToast("Customer added.");
          bumpGlobalSearchIndex();
        }
        await renderCustomersPage();
      } catch (ex) {
        showValidationToast(firestorePermissionHint(ex) || ex.message || "Could not save customer.", { errEl });
      }
      return;
    }

    if (editingCustomerSnapshot && JSON.stringify(payload) === editingCustomerSnapshot) {
      showToast("No changes to save.", { type: "info" });
      closeCustomerEditModal();
      return;
    }

    const okSaveCustomer = await confirmAction(
      `Save these changes for "${name}"?`,
      {
        title: "Save customer changes?",
        confirmLabel: "Yes, save changes",
        cancelLabel: "Cancel",
      }
    );
    if (!okSaveCustomer) return;

    try {
      await withLoading(
        () => updateCustomer(db, editingCustomerId, payload),
        "Saving…"
      );
      showToast("Customer updated successfully.");
      bumpGlobalSearchIndex();
      closeCustomerEditModal();
      await renderCustomersPage();
    } catch (ex) {
      showValidationToast(firestorePermissionHint(ex) || ex.message || "Could not save customer.", { errEl });
    }
  });

  document.getElementById("btn-customers-add")?.addEventListener("click", () => openCustomerAddModal());

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const modal = document.getElementById("customer-edit-modal");
    if (!modal || modal.classList.contains("hidden")) return;
    closeCustomerEditModal();
  });
}

function invoiceRowMillis(inv) {
  const d = inv.date;
  if (d && typeof d.toMillis === "function") return d.toMillis();
  if (d instanceof Date) return d.getTime();
  return 0;
}

function sortInvoicesByDateDesc(rows) {
  return [...rows].sort((a, b) => invoiceRowMillis(b) - invoiceRowMillis(a));
}

/** Last time the invoice document was saved (edit updates `updatedAt`). Deleted rows show removal time. */
function formatInvoiceLastSavedForCustomerList(inv) {
  if (inv.isDeleted) {
    if (inv.deletedAt) return `${formatInvoiceDateTime(inv.deletedAt)} · removed`;
    return `${formatInvoiceDate(inv.date)} · removed`;
  }
  const ts = inv.updatedAt || inv.createdAt;
  if (ts) return formatInvoiceDateTime(ts);
  return `${formatInvoiceDate(inv.date)} (no save time)`;
}

function customerInvoiceDetailSummary(inv) {
  const parts = [];
  const sum = String(inv.itemsSummary || "").trim();
  if (sum) parts.push(sum);
  const ap = String(inv.accountPeriodLabel || "").trim();
  if (ap) parts.push(`Account period ${ap}`);
  const pos = String(inv.placeOfSupply || "").trim();
  if (pos) parts.push(`POS ${pos}`);
  return parts.length ? parts.join(" · ") : "—";
}

function mergeCustomerInvoiceMapsByCustomer(liveMap, deletedMap) {
  const out = new Map();
  const ids = new Set([...liveMap.keys(), ...deletedMap.keys()]);
  for (const cid of ids) {
    const live = liveMap.get(cid) || [];
    const del = deletedMap.get(cid) || [];
    const combined = [...live, ...del].sort((a, b) => invoiceRowMillis(b) - invoiceRowMillis(a));
    out.set(cid, combined);
  }
  return out;
}

function groupInvoicesByCustomerId(invoiceRows) {
  const map = new Map();
  for (const inv of invoiceRows) {
    const cid = String(inv.customerId || "").trim();
    if (!cid) continue;
    if (!map.has(cid)) map.set(cid, []);
    map.get(cid).push(inv);
  }
  return map;
}

function closeCustomerInvoicesModal() {
  const modal = document.getElementById("customer-invoices-modal");
  if (modal) {
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
  }
}

function renderCustomerInvoicesModalTable() {
  const tbody = document.getElementById("customer-invoices-modal-tbody");
  const pagEl = document.getElementById("customer-invoices-pagination");
  if (!tbody) return;
  tbody.innerHTML = "";
  const rows = custInvModalRows;
  if (!rows.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 8;
    td.className = "muted";
    td.textContent = "No invoices saved for this customer yet.";
    tr.appendChild(td);
    tbody.appendChild(tr);
    if (pagEl) {
      pagEl.innerHTML = "";
      pagEl.hidden = true;
    }
    return;
  }
  const pag = paginateSlice(rows, custInvModalPageIndex, CUST_INV_MODAL_PAGE_SIZE);
  custInvModalPageIndex = pag.pageIndex;
  for (const inv of pag.slice) {
    const tr = document.createElement("tr");
    if (inv.isDeleted) tr.classList.add("cust-inv-row--deleted");
    const tdNum = document.createElement("td");
    const a = document.createElement("a");
    a.href = inv.isDeleted ? `#/invoice-deleted/${encodeURIComponent(inv.id)}` : `#/invoice/${inv.id}`;
    a.textContent = inv.invoiceNumber || "—";
    a.className = "cust-inv-modal-link";
    tdNum.appendChild(a);
    if (inv.isDeleted) {
      const delSpan = document.createElement("span");
      delSpan.className = "cust-inv-deleted-tag muted small";
      delSpan.textContent = " Deleted";
      tdNum.appendChild(document.createTextNode(" "));
      tdNum.appendChild(delSpan);
    }
    const tdDoc = document.createElement("td");
    tdDoc.textContent = formatInvoiceDate(inv.date);
    const invoiceTotal = round2(Number(inv.total) || 0);
    const amountReceived = round2(Number(inv.amountPaidOnInvoice) || 0);
    const balanceAmount = round2(invoiceTotal - amountReceived);
    const tdInvAmt = document.createElement("td");
    tdInvAmt.className = "num";
    tdInvAmt.textContent = `₹ ${invoiceTotal.toFixed(2)}`;
    const tdReceived = document.createElement("td");
    tdReceived.className = "num";
    tdReceived.textContent = `₹ ${amountReceived.toFixed(2)}`;
    const tdBalance = document.createElement("td");
    tdBalance.className = "num";
    tdBalance.textContent = `₹ ${balanceAmount.toFixed(2)}`;
    const badge = historyPaymentStatusBadge(inv.paymentStatus, inv);
    const tdStatus = document.createElement("td");
    const st = document.createElement("span");
    st.className = `history-inv-status ${badge.mod}`;
    st.setAttribute("aria-label", `Payment status: ${badge.label}`);
    st.textContent = badge.label;
    tdStatus.appendChild(st);
    const tdDetail = document.createElement("td");
    tdDetail.className = "cust-inv-detail";
    tdDetail.textContent = customerInvoiceDetailSummary(inv);
    const tdWhen = document.createElement("td");
    tdWhen.className = "cust-inv-saved-at";
    tdWhen.textContent = formatInvoiceLastSavedForCustomerList(inv);
    const tdAct = document.createElement("td");
    tdAct.className = "drill-row-actions";
    if (!inv.isDeleted) {
      const waA = document.createElement("a");
      waA.className = "chip-action-btn";
      waA.target = "_blank";
      waA.rel = "noopener noreferrer";
      waA.href = buildWhatsAppInvoiceShareUrl({
        phone: inv.buyerPhone || "",
        customerName: inv.customerName || "",
        businessName: inv.sellerName || "",
        invoiceNumber: inv.invoiceNumber || inv.id,
        invoiceDate: formatInvoiceDate(inv.date),
        total: invoiceTotal,
        balanceDue: Math.max(0, balanceAmount),
        upiId: inv.sellerUpiId || "",
      });
      waA.textContent = "WhatsApp";
      tdAct.appendChild(waA);
    }
    const openA = document.createElement("a");
    openA.className = "chip-action-btn";
    openA.href = inv.isDeleted
      ? `#/invoice-deleted/${encodeURIComponent(inv.id)}`
      : `#/invoice/${encodeURIComponent(inv.id)}`;
    openA.textContent = "Open ↗";
    openA.addEventListener("click", () => closeCustomerInvoicesModal());
    tdAct.appendChild(openA);
    tr.appendChild(tdNum);
    tr.appendChild(tdDoc);
    tr.appendChild(tdInvAmt);
    tr.appendChild(tdReceived);
    tr.appendChild(tdBalance);
    tr.appendChild(tdStatus);
    tr.appendChild(tdDetail);
    tr.appendChild(tdWhen);
    tr.appendChild(tdAct);
    tbody.appendChild(tr);
  }
  mountPaginationBar(pagEl, {
    pageIndex: pag.pageIndex,
    pageSize: CUST_INV_MODAL_PAGE_SIZE,
    total: rows.length,
    onPageChange: (i) => {
      custInvModalPageIndex = i;
      renderCustomerInvoicesModalTable();
    },
  });
}

function openCustomerInvoicesModal(customerId, customerName) {
  const raw = customerInvoicesByCustomerIdCache.get(customerId) || [];
  custInvModalRows = sortInvoicesByDateDesc(raw);
  custInvModalPageIndex = 0;
  const sub = document.getElementById("customer-invoices-modal-sub");
  if (sub) sub.textContent = customerName ? `Customer: ${customerName}` : "";
  renderCustomerInvoicesModalTable();
  const modal = document.getElementById("customer-invoices-modal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
  }
}

function setupCustomerInvoicesModal() {
  document.getElementById("btn-customer-invoices-close")?.addEventListener("click", () => closeCustomerInvoicesModal());
  document.getElementById("customer-invoices-modal-backdrop")?.addEventListener("click", () => closeCustomerInvoicesModal());
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const modal = document.getElementById("customer-invoices-modal");
    if (!modal || modal.classList.contains("hidden")) return;
    closeCustomerInvoicesModal();
  });
}

function wireCustomersSearch() {
  if (customersSearchWired) return;
  customersSearchWired = true;
  const input = document.getElementById("customers-search");
  if (!input) return;
  input.addEventListener("input", () => {
    clearTimeout(customersSearchDebounce);
    customersSearchDebounce = setTimeout(() => {
      customersSearchDebounce = null;
      renderCustomersListFromCache();
    }, 220);
  });
}

function getCustomersViewMode() {
  try {
    return localStorage.getItem("eb_customers_view_mode") === "table" ? "table" : "cards";
  } catch (_) {
    return "cards";
  }
}

function setCustomersViewMode(mode) {
  const safe = mode === "table" ? "table" : "cards";
  try {
    localStorage.setItem("eb_customers_view_mode", safe);
  } catch (_) {}
  const wrap = document.getElementById("customers-view-toggle");
  wrap?.querySelectorAll("[data-cust-view]").forEach((btn) => {
    const active = btn.getAttribute("data-cust-view") === safe;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function bindCustomerActionButtons(scopeEl) {
  if (!scopeEl) return;
  scopeEl.querySelectorAll(".btn-show-customer-invoices").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cid = btn.getAttribute("data-id");
      const nm = btn.getAttribute("data-name") || "";
      if (!cid) return;
      openCustomerInvoicesModal(cid, nm);
    });
  });
  scopeEl.querySelectorAll(".btn-pay-customer").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const cid = btn.getAttribute("data-id");
      if (!cid) return;
      try {
        await openCustomerPaymentModal(cid);
      } catch (ex) {
        showToast(firestorePermissionHint(ex) || ex.message || "Could not open payment.", { type: "error" });
      }
    });
  });
  scopeEl.querySelectorAll(".btn-edit-customer").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const cid = btn.getAttribute("data-id");
      if (!cid) return;
      try {
        await openCustomerEditModal(cid);
      } catch (ex) {
        showToast(firestorePermissionHint(ex) || ex.message || "Could not load customer.", { type: "error" });
      }
    });
  });
  scopeEl.querySelectorAll(".btn-del-customer").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const cid = btn.getAttribute("data-id");
      if (!cid) return;
      const ok = await confirmAction("Delete this customer from the list? This cannot be undone.", {
        title: "Delete customer?",
        confirmLabel: "Delete",
        cancelLabel: "Cancel",
        danger: true,
      });
      if (!ok) return;
      try {
        await withLoading(async () => {
          await assertCustomerCanDelete(db, currentUser.uid, cid);
          await deleteCustomer(db, cid);
          await renderCustomersPage();
        }, "Deleting…");
        showToast("Customer deleted successfully.");
        bumpGlobalSearchIndex();
      } catch (ex) {
        showToast(firestorePermissionHint(ex) || ex.message || "Could not delete customer.", { type: "error" });
      }
    });
  });
}

function renderCustomersListFromCache() {
  const listEl = document.getElementById("customers-list");
  const tableWrap = document.getElementById("customers-table-wrap");
  const tableBody = document.getElementById("customers-table-tbody");
  const emptyEl = document.getElementById("customers-empty");
  const pagEl = document.getElementById("customers-pagination");
  if (!listEl || !emptyEl) return;
  listEl.innerHTML = "";
  if (tableBody) tableBody.innerHTML = "";
  const viewMode = getCustomersViewMode();
  setCustomersViewMode(viewMode);
  const all = customersPageCache;
  if (!all || !all.length) {
    emptyEl.hidden = false;
    tableWrap?.classList.add("hidden");
    listEl.classList.remove("hidden");
    emptyEl.innerHTML =
      'No customers yet. Use <strong>Add customer</strong> above or <a href="#/create" class="text-link">create an invoice</a> and save a new buyer.';
    if (pagEl) {
      pagEl.innerHTML = "";
      pagEl.hidden = true;
    }
    return;
  }
  const q = document.getElementById("customers-search")?.value ?? "";
  if (q !== customersListSearchKey) {
    customersListSearchKey = q;
    customersListPageIndex = 0;
  }
  const rows = sortCustomerRows(all.filter((row) => matchesSearchTokens(customerSearchBlob(row), q)));
  const summaryEl = document.getElementById("customers-summary-strip");
  if (summaryEl) {
    let dueCount = 0;
    let totalDue = 0;
    let totalAdv = 0;
    for (const r of all) {
      const ob = round2(Number(r.outstandingBalance) || 0);
      if (ob > 0) {
        dueCount += 1;
        totalDue = round2(totalDue + ob);
      } else if (ob < 0) {
        totalAdv = round2(totalAdv + Math.abs(ob));
      }
    }
    summaryEl.classList.remove("hidden");
    summaryEl.innerHTML = `
      <div class="cust-stat-card">
        <span class="cust-stat-label">Total customers</span>
        <strong class="cust-stat-value tabular-nums">${all.length}</strong>
      </div>
      <div class="cust-stat-card${dueCount > 0 ? " is-warn" : ""}">
        <span class="cust-stat-label">Pending parties</span>
        <strong class="cust-stat-value tabular-nums">${dueCount}</strong>
      </div>
      <div class="cust-stat-card${totalDue > 0 ? " is-due" : ""}">
        <span class="cust-stat-label">Total receivable</span>
        <strong class="cust-stat-value tabular-nums">₹ ${totalDue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
      </div>
      <div class="cust-stat-card${totalAdv > 0 ? " is-adv" : ""}">
        <span class="cust-stat-label">Advance credits</span>
        <strong class="cust-stat-value tabular-nums">₹ ${totalAdv.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
      </div>`;
  }
  if (!rows.length) {
    emptyEl.hidden = false;
    tableWrap?.classList.add("hidden");
    listEl.classList.remove("hidden");
    emptyEl.innerHTML =
      'No customers match your search. Clear the search box above to see all customers.';
    if (pagEl) {
      pagEl.innerHTML = "";
      pagEl.hidden = true;
    }
    return;
  }
  const pag = paginateSlice(rows, customersListPageIndex, CUSTOMERS_PAGE_SIZE);
  customersListPageIndex = pag.pageIndex;
  emptyEl.hidden = true;
  emptyEl.innerHTML =
    'No customers yet. Use <strong>Add customer</strong> above or <a href="#/create" class="text-link">create an invoice</a> and save a new buyer.';

  if (viewMode === "table" && tableWrap && tableBody) {
    listEl.classList.add("hidden");
    tableWrap.classList.remove("hidden");
    for (const row of pag.slice) {
      const tr = document.createElement("tr");
      const custName = row.name || "";
      const custInitials = escapeHtml(getInitials(custName, row.phone || ""));
      const custBg = pickAvatarColor(row.id || custName);
      const ob = round2(Number(row.outstandingBalance) || 0);
      const gst = row.gstin ? `<span class="cust-gstin-pill">${escapeHtml(row.gstin)}</span>` : '<span class="muted small">—</span>';
      const addr = String(row.address || "").trim();
      const addrShort = addr ? escapeHtml(addr.slice(0, 52)) + (addr.length > 52 ? "…" : "") : '<span class="muted small">—</span>';
      tr.innerHTML = `
        <td>
          <div class="cust-table-name-cell">
            <span class="eb-avatar eb-avatar--sm" style="background:${custBg}" aria-hidden="true">${custInitials}</span>
            <a href="#/create?customer=${encodeURIComponent(row.id)}" class="customer-name-link">${escapeHtml(custName)}</a>
          </div>
        </td>
        <td class="cust-table-addr">${addrShort}</td>
        <td class="tabular-nums hist-nowrap">${escapeHtml(row.phone || "—")}</td>
        <td>${gst}</td>
        <td class="num tabular-nums ${ob > 0 ? "is-due" : ob < 0 ? "is-adv" : ""}">₹ ${ob.toFixed(2)}</td>
        <td>
          <div class="cust-table-actions">
            <a class="btn btn-secondary btn-small" href="#/create?customer=${encodeURIComponent(row.id)}" title="Create new GST invoice for this customer">+ Invoice</a>
            <button type="button" class="btn btn-secondary btn-small btn-show-customer-invoices" data-id="${escapeHtml(row.id)}" data-name="${escapeHtml(custName)}">Invoices</button>
            <button type="button" class="btn btn-secondary btn-small btn-pay-customer" data-id="${escapeHtml(row.id)}" title="Record payment received from this customer">Log receipt</button>
            <button type="button" class="btn btn-secondary btn-small btn-edit-customer" data-id="${escapeHtml(row.id)}">Edit</button>
            <button type="button" class="btn btn-ghost btn-small btn-del-customer" data-id="${escapeHtml(row.id)}" aria-label="Delete customer">✕</button>
          </div>
        </td>`;
      tableBody.appendChild(tr);
    }
    bindCustomerActionButtons(tableBody);
  } else {
    tableWrap?.classList.add("hidden");
    listEl.classList.remove("hidden");
    for (const row of pag.slice) {
      const li = document.createElement("li");
      li.className = "cust-dir-item";
      const rawPhone = String(row.phone || "").trim();
      const rawAddr = String(row.address || "").trim();
      const ob = round2(Number(row.outstandingBalance) || 0);
      const custName = row.name || "";
      const custInitials = escapeHtml(getInitials(custName, rawPhone));
      const custBg = pickAvatarColor(row.id || custName);
      const gstBadge = row.gstin ? `<span class="cust-gstin-pill">${escapeHtml(row.gstin)}</span>` : "";
      const invCount = (customerInvoicesByCustomerIdCache.get(row.id) || []).length;
      const statusClass = ob > 0 ? "is-due" : ob < 0 ? "is-adv" : "is-settled";
      const statusText =
        ob > 0
          ? `₹ ${ob.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : ob < 0
            ? `−₹ ${Math.abs(ob).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : "Settled";
      const statusSub = ob > 0 ? "Receivable" : ob < 0 ? "Advance credit" : "No dues";
      li.innerHTML = `<article class="cust-dir-card">
        <div class="cust-dir-identity">
          <span class="eb-avatar eb-avatar--md cust-dir-avatar" style="background:${custBg}" aria-hidden="true">${custInitials}</span>
          <div class="cust-dir-info">
            <div class="cust-dir-name-row">
              <a href="#/create?customer=${encodeURIComponent(row.id)}" class="cust-dir-name">${escapeHtml(custName)}</a>
              ${gstBadge}
              <span class="cust-dir-inv-chip tabular-nums">${invCount} ${invCount === 1 ? "invoice" : "invoices"}</span>
            </div>
            <div class="cust-dir-meta">
              ${
                rawPhone
                  ? `<span class="cust-dir-meta-item"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>${escapeHtml(rawPhone)}</span>`
                  : ""
              }
              ${
                rawAddr
                  ? `<span class="cust-dir-meta-item cust-dir-meta-addr"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>${escapeHtml(rawAddr.length > 72 ? rawAddr.slice(0, 72) + "…" : rawAddr)}</span>`
                  : ""
              }
            </div>
          </div>
        </div>
        <div class="cust-dir-right">
          <div class="cust-dir-balance ${statusClass}">
            <span class="cust-dir-balance-label">${statusSub}</span>
            <strong class="cust-dir-balance-amt tabular-nums">${statusText}</strong>
          </div>
          <div class="cust-dir-actions">
            <a class="cust-dir-btn cust-dir-btn--primary" href="#/create?customer=${encodeURIComponent(row.id)}" title="Create GST invoice for ${escapeHtml(custName)}">+ Invoice</a>
            <button type="button" class="cust-dir-btn btn-show-customer-invoices" data-id="${escapeHtml(row.id)}" data-name="${escapeHtml(custName)}">Invoices</button>
            <button type="button" class="cust-dir-btn btn-pay-customer" data-id="${escapeHtml(row.id)}" title="Record payment received from this customer">Record receipt</button>
            <button type="button" class="cust-dir-icon-btn btn-edit-customer" data-id="${escapeHtml(row.id)}" aria-label="Edit ${escapeHtml(custName)}" title="Edit customer">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button type="button" class="cust-dir-icon-btn cust-dir-icon-btn--danger btn-del-customer" data-id="${escapeHtml(row.id)}" aria-label="Delete ${escapeHtml(custName)}" title="Delete customer">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
            </button>
          </div>
        </div>
      </article>`;
      listEl.appendChild(li);
    }
    bindCustomerActionButtons(listEl);
  }
  mountPaginationBar(pagEl, {
    pageIndex: pag.pageIndex,
    pageSize: CUSTOMERS_PAGE_SIZE,
    total: rows.length,
    onPageChange: (i) => {
      customersListPageIndex = i;
      renderCustomersListFromCache();
    },
  });
}

let quickOrdersPageWired = false;

function qoEscapeAttr(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

function qoAddLineRow(container, line = {}) {
  const wrap = document.createElement("div");
  wrap.className = "quick-order-line-row";
  const prod = qoEscapeAttr(line.productName || "");
  const qty = Number(line.quantity) > 0 ? line.quantity : 1;
  const unit = qoEscapeAttr(line.unit || "Pcs");
  wrap.innerHTML = `
    <div class="quick-order-line-grid">
      <label class="qo-line-label">Product <input type="text" class="qo-line-product" maxlength="200" value="${prod}" /></label>
      <label class="qo-line-label">Qty <input type="number" class="qo-line-qty" min="0.001" step="any" value="${qty}" /></label>
      <label class="qo-line-label">Unit <input type="text" class="qo-line-unit" maxlength="12" placeholder="Pcs" value="${unit}" /></label>
    </div>
    <button type="button" class="btn btn-ghost btn-small qo-line-remove">Remove</button>`;
  wrap.querySelector(".qo-line-remove")?.addEventListener("click", () => {
    const rows = container.querySelectorAll(".quick-order-line-row");
    if (rows.length <= 1) return;
    wrap.remove();
  });
  container.appendChild(wrap);
}

function qoReadLines(container) {
  const rows = container.querySelectorAll(".quick-order-line-row");
  const lines = [];
  rows.forEach((row) => {
    const productName = row.querySelector(".qo-line-product")?.value?.trim() || "";
    const qty = parseFloat(row.querySelector(".qo-line-qty")?.value);
    const unit = row.querySelector(".qo-line-unit")?.value?.trim() || "Pcs";
    lines.push({
      productName,
      quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
      unit: unit || "Pcs",
    });
  });
  return lines;
}

function qoResetForm() {
  const editId = document.getElementById("quick-order-edit-id");
  if (editId) editId.value = "";
  document.getElementById("qo-customer-name").value = "";
  document.getElementById("qo-customer-phone").value = "";
  document.getElementById("qo-send-date").value = "";
  document.getElementById("qo-memo").value = "";
  const wrap = document.getElementById("qo-lines-wrap");
  if (wrap) {
    wrap.innerHTML = "";
    qoAddLineRow(wrap, {});
    qoAddLineRow(wrap, {});
  }
  const err = document.getElementById("qo-form-error");
  if (err) err.textContent = "";
  const btnSave = document.getElementById("btn-qo-save");
  if (btnSave) btnSave.textContent = "Save quick order";
  document.getElementById("btn-qo-cancel-edit")?.classList.add("hidden");
}

function qoFillFormForEdit(row) {
  const editId = document.getElementById("quick-order-edit-id");
  if (editId) editId.value = row.id || "";
  document.getElementById("qo-customer-name").value = row.customerName || "";
  document.getElementById("qo-customer-phone").value = row.customerPhone || "";
  document.getElementById("qo-send-date").value = row.sendDate || "";
  document.getElementById("qo-memo").value = row.memo || "";
  const wrap = document.getElementById("qo-lines-wrap");
  if (wrap) {
    wrap.innerHTML = "";
    const lines = Array.isArray(row.lines) && row.lines.length ? row.lines : [{}];
    lines.forEach((ln) => qoAddLineRow(wrap, ln));
  }
  const btnSave = document.getElementById("btn-qo-save");
  if (btnSave) btnSave.textContent = "Update quick order";
  document.getElementById("btn-qo-cancel-edit")?.classList.remove("hidden");
  const err = document.getElementById("qo-form-error");
  if (err) err.textContent = "";
  document.getElementById("form-quick-order")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function setupQuickOrdersPage() {
  if (quickOrdersPageWired) return;
  quickOrdersPageWired = true;
  const form = document.getElementById("form-quick-order");
  const wrap = document.getElementById("qo-lines-wrap");
  if (wrap && !wrap.querySelector(".quick-order-line-row")) {
    qoAddLineRow(wrap, {});
    qoAddLineRow(wrap, {});
  }
  document.getElementById("btn-qo-add-line")?.addEventListener("click", () => {
    if (wrap) qoAddLineRow(wrap, {});
  });
  document.getElementById("btn-qo-cancel-edit")?.addEventListener("click", () => qoResetForm());
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("qo-form-error");
    if (errEl) errEl.textContent = "";
    if (!currentUser) return;
    const name = document.getElementById("qo-customer-name")?.value?.trim() || "";
    if (!name) {
      if (errEl) errEl.textContent = "Enter customer name.";
      return;
    }
    const lines = qoReadLines(wrap);
    const hasProduct = lines.some((l) => (l.productName || "").trim().length > 0);
    if (!hasProduct) {
      if (errEl) errEl.textContent = "Add at least one product line.";
      return;
    }
    const payload = {
      customerName: name,
      customerPhone: document.getElementById("qo-customer-phone")?.value?.trim() || "",
      sendDate: document.getElementById("qo-send-date")?.value?.trim() || "",
      memo: document.getElementById("qo-memo")?.value?.trim() || "",
      lines,
    };
    const editId = document.getElementById("quick-order-edit-id")?.value?.trim() || "";
    const okQo = await confirmAction(
      editId
        ? `Save these changes to the quick order for "${name}"?`
        : `Save this quick order for "${name}"?`,
      {
        title: editId ? "Update quick order?" : "Save quick order?",
        confirmLabel: editId ? "Yes, save changes" : "Yes, save order",
        cancelLabel: "Cancel",
      }
    );
    if (!okQo) return;
    try {
      if (editId) {
        await withLoading(
          () => updateQuickOrder(db, editId, currentUser.uid, payload),
          "Saving…"
        );
        showToast("Quick order updated.");
        bumpGlobalSearchIndex();
      } else {
        await withLoading(() => addQuickOrder(db, currentUser.uid, payload), "Saving…");
        showToast("Quick order saved — it will show on your dashboard until you invoice or mark done.");
        bumpGlobalSearchIndex();
      }
      qoResetForm();
      await renderQuickOrdersPage();
    } catch (ex) {
      if (errEl) errEl.textContent = firestorePermissionHint(ex) || ex.message || "Could not save.";
    }
  });
}

async function renderQuickOrdersPage() {
  const listEl = document.getElementById("qo-list");
  const emptyEl = document.getElementById("qo-empty");
  const pagEl = document.getElementById("qo-pagination");
  if (!listEl || !currentUser) return;

  try {
    quickOrdersOpenCache = await listOpenQuickOrders(db, currentUser.uid);
  } catch (ex) {
    quickOrdersOpenCache = [];
    listEl.innerHTML = `<li class="muted">Could not load quick orders.</li>`;
    if (emptyEl) emptyEl.hidden = true;
    if (pagEl) {
      pagEl.innerHTML = "";
      pagEl.hidden = true;
    }
    return;
  }

  qoListPageIndex = 0;
  renderQuickOrdersListFromCache();
}

function renderQuickOrdersListFromCache() {
  const listEl = document.getElementById("qo-list");
  const emptyEl = document.getElementById("qo-empty");
  const pagEl = document.getElementById("qo-pagination");
  if (!listEl) return;
  const rows = quickOrdersOpenCache;

  if (!rows.length) {
    listEl.innerHTML = "";
    if (emptyEl) emptyEl.hidden = false;
    if (pagEl) {
      pagEl.innerHTML = "";
      pagEl.hidden = true;
    }
    return;
  }
  if (emptyEl) emptyEl.hidden = true;
  const pag = paginateSlice(rows, qoListPageIndex, QO_PAGE_SIZE);
  qoListPageIndex = pag.pageIndex;
  listEl.innerHTML = "";
  for (const row of pag.slice) {
    const li = document.createElement("li");
    li.className = "quick-order-card card";
    const lines = Array.isArray(row.lines) ? row.lines : [];
    const lineSummary = lines
      .filter((l) => (l.productName || "").trim())
      .map((l) => `${escapeHtml((l.productName || "").trim())} × ${escapeHtml(String(l.quantity ?? ""))}`)
      .join(" · ");
    const send = (row.sendDate || "").trim();
    const sendLabel = send
      ? send.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1")
      : "—";
    li.innerHTML = `
      <div class="quick-order-card-head">
        <strong class="quick-order-customer">${escapeHtml(row.customerName || "Customer")}</strong>
        <span class="quick-order-date-badge" title="Send / deliver by">Due ${escapeHtml(sendLabel)}</span>
      </div>
      <p class="quick-order-lines muted small">${lineSummary || "—"}</p>
      ${row.memo ? `<p class="quick-order-memo small">${escapeHtml(row.memo)}</p>` : ""}
      <div class="btn-row wrap quick-order-card-actions">
        <a class="btn btn-primary btn-small" href="#/create?quickOrder=${encodeURIComponent(row.id)}">Create GST invoice</a>
        <button type="button" class="btn btn-secondary btn-small btn-qo-edit" data-id="${escapeHtml(row.id)}">Edit</button>
        <button type="button" class="btn btn-secondary btn-small btn-qo-done" data-id="${escapeHtml(row.id)}">Mark done</button>
        <button type="button" class="btn btn-ghost btn-small btn-qo-del" data-id="${escapeHtml(row.id)}">Delete</button>
      </div>`;
    listEl.appendChild(li);
  }

  mountPaginationBar(pagEl, {
    pageIndex: pag.pageIndex,
    pageSize: QO_PAGE_SIZE,
    total: rows.length,
    onPageChange: (i) => {
      qoListPageIndex = i;
      renderQuickOrdersListFromCache();
    },
  });

  listEl.querySelectorAll(".btn-qo-edit").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-id");
      if (!id) return;
      const row = quickOrdersOpenCache.find((r) => r.id === id);
      if (row) qoFillFormForEdit(row);
    });
  });
  listEl.querySelectorAll(".btn-qo-done").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      if (!id) return;
      const ok = await confirmAction("Mark this quick order as done? It will be removed from reminders.", {
        title: "Mark order done?",
        confirmLabel: "Mark done",
        cancelLabel: "Cancel",
      });
      if (!ok) return;
      try {
        await withLoading(() => markQuickOrderDone(db, id, currentUser.uid), "Updating…");
        showToast("Marked done — removed from reminders.");
        await renderQuickOrdersPage();
      } catch (ex) {
        showToast(firestorePermissionHint(ex) || ex.message || "Could not update.", { type: "error" });
      }
    });
  });
  listEl.querySelectorAll(".btn-qo-del").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      if (!id) return;
      const ok = await confirmAction("Delete this quick order? This cannot be undone.", {
        title: "Delete quick order?",
        confirmLabel: "Delete",
        cancelLabel: "Cancel",
        danger: true,
      });
      if (!ok) return;
      try {
        await withLoading(() => deleteQuickOrder(db, id, currentUser.uid), "Deleting…");
        showToast("Deleted.");
        await renderQuickOrdersPage();
      } catch (ex) {
        showToast(firestorePermissionHint(ex) || ex.message || "Could not delete.", { type: "error" });
      }
    });
  });
}

async function renderCustomersPage() {
  const listEl = document.getElementById("customers-list");
  const emptyEl = document.getElementById("customers-empty");
  if (listEl) listEl.innerHTML = "";
  if (!currentUser) return;
  customersListPageIndex = 0;
  customersListSearchKey = "";

  let rows;
  let invoiceRows = [];
  let deletedRows = [];
  try {
    [rows, invoiceRows, deletedRows] = await Promise.all([
      listCustomers(db, currentUser.uid),
      listInvoicesForUser(db, currentUser.uid).catch(() => []),
      listDeletedInvoicesForUser(db, currentUser.uid).catch(() => []),
    ]);
  } catch (ex) {
    customersPageCache = null;
    if (emptyEl) {
      emptyEl.hidden = false;
      emptyEl.textContent =
        ex.message ||
        "Could not load customers. Check Firestore rules for the customers collection.";
    }
    return;
  }
  const byCustomer = mergeCustomerInvoiceMapsByCustomer(
    groupInvoicesByCustomerId(invoiceRows),
    groupInvoicesByCustomerId(deletedRows)
  );
  customerInvoicesByCustomerIdCache = byCustomer;
  customersPageCache = rows;
  wireCustomersSearch();
  wireCustomersSortControls();
  renderCustomersListFromCache();
}

async function renderHistory() {
  const listEl = document.getElementById("history-list");
  const emptyEl = document.getElementById("history-empty");
  const countEl = document.getElementById("history-count");
  if (!listEl || !emptyEl) return;
  listEl.innerHTML = "";
  historyCache = null;
  if (countEl) {
    countEl.hidden = true;
    countEl.textContent = "";
  }
  if (!currentUser) return;

  let rows = [];
  let deletedArchived = [];
  let customers = [];
  try {
    [rows, deletedArchived, customers] = await Promise.all([
      listInvoicesForUser(db, currentUser.uid),
      listDeletedInvoicesForUser(db, currentUser.uid).catch((e) => {
        console.error("[history] Could not load deleted invoice archive:", e?.message || e);
        return [];
      }),
      listCustomers(db, currentUser.uid).catch(() => []),
    ]);
  } catch (ex) {
    emptyEl.hidden = false;
    emptyEl.textContent =
      ex.message ||
      "Could not load history. If the console mentions an index, open the link to create it in Firebase.";
    return;
  }
  const live = rows.map((r) => ({ ...r, isDeleted: false }));
  const merged = [...live, ...deletedArchived].sort((a, b) => {
    const ta = rowInvoiceDate(a)?.getTime() ?? 0;
    const tb = rowInvoiceDate(b)?.getTime() ?? 0;
    return tb - ta;
  });
  historyCache = merged;
  wireHistoryFilters();
  wireHistorySortControls();
  populateHistoryAccountPeriodSelect();
  populateHistoryCustomerOptions(customers, merged);
  emptyEl.innerHTML =
    'No invoices yet. <a href="#/create" class="text-link">Create your first invoice</a>.';
  applyHistoryFilters();
}

function bumpGlobalSearchIndex() {
  globalSearchApi?.invalidate?.();
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function hideCreateQuickOrderBanner() {
  document.getElementById("create-quick-order-banner")?.classList.add("hidden");
}

function showCreateQuickOrderBanner(qo) {
  const el = document.getElementById("create-quick-order-banner");
  const text = document.getElementById("create-quick-order-banner-text");
  if (!el || !text || !qo) return;
  const lines = Array.isArray(qo.lines) ? qo.lines : [];
  const lineSummary = lines
    .filter((l) => (l.productName || "").trim())
    .map((l) => `${String(l.productName || "").trim()} × ${l.quantity ?? ""}`)
    .slice(0, 8)
    .join("; ");
  const due = String(qo.sendDate || "").trim();
  const dueStr = due ? due.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1") : "—";
  const phone = String(qo.customerPhone || "").trim();
  const memo = String(qo.memo || "").trim();
  text.textContent = `Due ${dueStr}.${phone ? ` Phone: ${phone}.` : ""} ${lineSummary || "See line items below."}${
    memo ? ` Notes: ${memo.slice(0, 200)}${memo.length > 200 ? "…" : ""}` : ""
  }`;
  el.classList.remove("hidden");
}

function updateNavActive(routeName) {
  const nav = document.getElementById("nav-main");
  if (!nav) return;
  nav.querySelectorAll("[data-nav-route]").forEach((el) => el.classList.remove("nav-link--active"));
  nav.querySelectorAll(".nav-group").forEach((el) => el.classList.remove("nav-group--active"));
  if (!routeName) return;
  const key = routeName === "invoice" || routeName === "invoice-deleted" ? "history" : routeName;
  const link = nav.querySelector(`[data-nav-route="${key}"]`);
  if (link) {
    link.classList.add("nav-link--active");
    link.closest(".nav-group")?.classList.add("nav-group--active");
  }
}

const SIDEBAR_PINNED_KEY = "easybilling_sidebar_pinned";

function isDesktopNavLayout() {
  return window.matchMedia("(min-width: 901px)").matches;
}

function isSidebarPinned() {
  try {
    const saved = localStorage.getItem(SIDEBAR_PINNED_KEY);
    if (saved === null) return true;
    return saved !== "0";
  } catch {
    return true;
  }
}

function setSidebarPinned(pinned) {
  try {
    localStorage.setItem(SIDEBAR_PINNED_KEY, pinned ? "1" : "0");
  } catch {
    /* ignore */
  }
  syncSidebarPinUi(pinned);
  if (pinned) closeAppSidebar();
}

function syncSidebarPinUi(pinned = isSidebarPinned()) {
  document.body.classList.toggle("sidebar-unpinned", !pinned);
  const pinBtn = document.getElementById("btn-sidebar-pin");
  if (!pinBtn) return;
  pinBtn.setAttribute("aria-pressed", pinned ? "true" : "false");
  const label = pinned ? "Collapse sidebar (unpin)" : "Pin sidebar open";
  pinBtn.setAttribute("aria-label", label);
  pinBtn.title = label;
  const pinnedIcon = pinBtn.querySelector(".app-sidebar-pin-icon--pinned");
  const unpinnedIcon = pinBtn.querySelector(".app-sidebar-pin-icon--unpinned");
  pinnedIcon?.classList.toggle("hidden", !pinned);
  unpinnedIcon?.classList.toggle("hidden", pinned);
}

function isSidebarOverlayMode() {
  return !isDesktopNavLayout() || !isSidebarPinned();
}

function closeAppSidebar({ restoreFocus = true } = {}) {
  const wasOpen = document.body.classList.contains("sidebar-open");
  document.body.classList.remove("sidebar-open");
  const backdrop = document.getElementById("app-sidebar-backdrop");
  const openBtn = document.getElementById("btn-sidebar-open");
  if (backdrop) backdrop.hidden = true;
  if (openBtn) {
    openBtn.setAttribute("aria-expanded", "false");
    if (wasOpen && restoreFocus) requestAnimationFrame(() => openBtn.focus());
  }
  closeNavProfileDropdown();
}

function openAppSidebar() {
  document.body.classList.add("sidebar-open");
  const backdrop = document.getElementById("app-sidebar-backdrop");
  const openBtn = document.getElementById("btn-sidebar-open");
  const closeBtn = document.getElementById("btn-sidebar-close");
  if (backdrop) backdrop.hidden = false;
  if (openBtn) openBtn.setAttribute("aria-expanded", "true");
  if (closeBtn) requestAnimationFrame(() => closeBtn.focus());
}

function setupAppSidebar() {
  syncSidebarPinUi();
  document.getElementById("btn-sidebar-open")?.addEventListener("click", () => openAppSidebar());
  document.getElementById("btn-sidebar-close")?.addEventListener("click", () => closeAppSidebar());
  document.getElementById("btn-mobile-nav-more")?.addEventListener("click", () => openAppSidebar());
  document.getElementById("app-sidebar-backdrop")?.addEventListener("click", () => closeAppSidebar());
  document.getElementById("btn-sidebar-pin")?.addEventListener("click", () => {
    setSidebarPinned(!isSidebarPinned());
    setTimeout(() => window.dispatchEvent(new Event("resize")), 260);
  });
  document.getElementById("nav-main")?.addEventListener("click", (e) => {
    const link = e.target.closest?.("a.nav-link");
    if (link && isSidebarOverlayMode()) closeAppSidebar({ restoreFocus: false });
  });
  window.addEventListener("resize", () => {
    syncSidebarPinUi();
    if (isDesktopNavLayout() && isSidebarPinned()) closeAppSidebar({ restoreFocus: false });
  });
}

function setupThemeToggle() {
  const btn = document.getElementById("btn-theme-toggle");
  if (!btn) return;
  const syncLabel = () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    btn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
    btn.setAttribute("aria-pressed", isDark ? "true" : "false");
    btn.title = isDark ? "Switch to light mode" : "Switch to dark mode";
  };
  syncLabel();
  btn.addEventListener("click", () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const next = isDark ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("easybilling_theme", next);
    } catch (_) {
      /* ignore */
    }
    syncLabel();
    window.dispatchEvent(new CustomEvent("eb-theme-change", { detail: { theme: next } }));
  });
}

function setupKeyboardShortcuts() {
  document.addEventListener("keydown", (e) => {
    if (!currentUser) return;
    const tag = String(e.target?.tagName || "").toLowerCase();
    const isTyping = tag === "input" || tag === "textarea" || tag === "select" || e.target?.isContentEditable;
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "n" && !isTyping) {
      e.preventDefault();
      window.location.hash = "#/create";
    }
  });
}

function syncMobileBottomNav(user) {
  const bar = document.getElementById("mobile-bottom-nav");
  if (!bar) return;
  bar.classList.toggle("hidden", !user);
  if (!user) return;
  const { route: r } = parseHash();
  bar.querySelectorAll("[data-nav-route]").forEach((el) => {
    const active = el.getAttribute("data-nav-route") === r;
    el.classList.toggle("is-active", active);
    if (active) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  });
}

function updateDocumentTitle() {
  if (shouldForceLoginView(currentUser)) {
    document.title = authModeSignIn ? `Sign in · ${APP_NAME}` : `Create account · ${APP_NAME}`;
    return;
  }
  const { route: r, id, editId } = parseHash();
  const base = ` · ${APP_NAME}`;
  switch (r) {
    case "dashboard":
      document.title = `Billing dashboard${base}`;
      break;
    case "settings":
      document.title = `Business & GST settings${base}`;
      break;
    case "about":
      document.title = `About${base}`;
      break;
    case "help":
      document.title = `Help centre${base}`;
      break;
    case "customers":
      document.title = `Customer directory${base}`;
      break;
    case "history":
      document.title = `Invoice register${base}`;
      break;
    case "quick-orders":
      document.title = `Quick orders${base}`;
      break;
    case "reports":
      document.title = `Reports${base}`;
      break;
    case "create":
      document.title = (editId ? "Edit GST invoice" : "New GST invoice") + base;
      break;
    case "invoice":
      if (id) {
        if (invoiceBreadcrumbState === "loading") {
          document.title = `Loading invoice${base}`;
        } else if (invoiceBreadcrumbState === "error") {
          document.title = `Invoice${base}`;
        } else {
          const label = invoiceBreadcrumbLabel || id;
          document.title = `${label}${base}`;
        }
      } else {
        document.title = currentBusinessBrandName ? `${APP_NAME} — ${currentBusinessBrandName}` : `${APP_NAME} — GST invoices`;
      }
      break;
    case "invoice-deleted":
      if (id) {
        if (invoiceBreadcrumbState === "loading") {
          document.title = `Loading archived invoice${base}`;
        } else if (invoiceBreadcrumbState === "error") {
          document.title = `Deleted invoice${base}`;
        } else {
          const label = invoiceBreadcrumbLabel || id;
          document.title = `${label} (deleted)${base}`;
        }
      } else {
        document.title = currentBusinessBrandName ? `${APP_NAME} — ${currentBusinessBrandName}` : `${APP_NAME} — GST invoices`;
      }
      break;
    default:
      document.title = currentBusinessBrandName ? `${APP_NAME} — ${currentBusinessBrandName}` : `${APP_NAME} — GST invoices`;
  }
}

/**
 * Breadcrumbs, footer quick links, and main nav active state (call after route resolves).
 */
function syncAppChrome() {
  const bc = document.getElementById("app-breadcrumbs");
  const listEl = document.getElementById("breadcrumb-list");
  if (!bc || !listEl) return;

  const yearEl = document.getElementById("footer-copyright-year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
  const footVer = document.getElementById("footer-app-version");
  if (footVer) footVer.textContent = APP_VERSION;

  if (shouldForceLoginView(currentUser)) {
    bc.classList.add("hidden");
    bc.setAttribute("aria-hidden", "true");
    updateNavActive(null);
    updateDocumentTitle();
    return;
  }

  bc.classList.remove("hidden");
  bc.setAttribute("aria-hidden", "false");

  const { route: r, id, editId } = parseHash();
  const segments = [{ href: "#/dashboard", label: "Dashboard" }];
  switch (r) {
    case "dashboard":
      segments.push({ current: true, label: "Billing overview" });
      break;
    case "settings":
      segments.push({ current: true, label: "Business & GST settings" });
      break;
    case "about":
      segments.push({ current: true, label: "About" });
      break;
    case "help":
      segments.push({ current: true, label: "Help centre" });
      break;
    case "customers":
      segments.push({ current: true, label: "Customer directory" });
      break;
    case "history":
      segments.push({ current: true, label: "Invoice register" });
      break;
    case "quick-orders":
      segments.push({ current: true, label: "Quick orders" });
      break;
    case "reports":
      segments.push({ current: true, label: "Reports" });
      break;
    case "create":
      segments.push({ current: true, label: editId ? "Edit GST invoice" : "New GST invoice" });
      break;
    case "invoice":
      if (id) {
        segments.push({ href: "#/history", label: "Invoice register" });
        if (invoiceBreadcrumbState === "loading") {
          segments.push({ current: true, label: "Loading…", loading: true });
        } else if (invoiceBreadcrumbState === "error") {
          segments.push({ current: true, label: "Unable to load" });
        } else {
          segments.push({ current: true, label: invoiceBreadcrumbLabel || "Invoice" });
        }
      } else {
        segments.push({ current: true, label: "Dashboard" });
      }
      break;
    case "invoice-deleted":
      if (id) {
        segments.push({ href: "#/history", label: "Invoice register" });
        if (invoiceBreadcrumbState === "loading") {
          segments.push({ current: true, label: "Loading…", loading: true });
        } else if (invoiceBreadcrumbState === "error") {
          segments.push({ current: true, label: "Unable to load" });
        } else {
          segments.push({ current: true, label: invoiceBreadcrumbLabel || "Deleted invoice" });
        }
      } else {
        segments.push({ current: true, label: "Dashboard" });
      }
      break;
    default:
      segments.push({ current: true, label: "Dashboard" });
  }

  listEl.innerHTML = segments
    .map((seg) => {
      if (seg.current) {
        const busy = seg.loading ? ' aria-busy="true"' : "";
        const cls = seg.loading ? "breadcrumb-current breadcrumb-loading" : "breadcrumb-current";
        return `<li class="breadcrumb-item"><span class="${cls}" aria-current="page"${busy}>${escapeHtml(seg.label)}</span></li>`;
      }
      return `<li class="breadcrumb-item"><a href="${escapeHtml(seg.href)}">${escapeHtml(seg.label)}</a></li>`;
    })
    .join("");

  updateNavActive(r === "invoice" || r === "invoice-deleted" ? "invoice" : r);
  updateDocumentTitle();
}

/** Move focus to the visible view heading for screen readers (skip modals / form fields). */
function focusVisiblePageHeading() {
  if (shouldForceLoginView(currentUser)) return;
  const active = document.activeElement;
  if (
    active &&
    (active.tagName === "INPUT" ||
      active.tagName === "TEXTAREA" ||
      active.tagName === "SELECT" ||
      active.getAttribute("contenteditable") === "true")
  ) {
    return;
  }
  if (
    active &&
    active.closest?.(
      "[role='dialog'], .invoice-preview-modal, .customer-edit-modal, .customer-invoices-modal, .dashboard-detail-modal, .dashboard-qo-modal, .signup-disabled-modal"
    )
  ) {
    return;
  }

  const view = document.querySelector("#app-main .view:not([hidden])");
  const h1 = view?.querySelector("h1");
  if (!h1) return;
  if (!h1.hasAttribute("tabindex")) h1.setAttribute("tabindex", "-1");
  try {
    h1.focus({ preventScroll: true });
  } catch (_) {
    h1.focus();
  }
}

/** Max invoices per bulk ZIP (browser / time limits). */
const BULK_HISTORY_PDF_MAX = 100;

/** Host width for bulk ZIP PDFs — matches `.invoice-print-outer { max-width: 210mm }` (~794px @ 96dpi). */
const INVOICE_PDF_CAPTURE_WIDTH_PX = Math.round((210 * 96) / 25.4);

let historyBulkDownloadBusy = false;

function uniquePdfFilenameInZip(baseName, used) {
  const safe = String(baseName || "invoice").replace(/[^a-zA-Z0-9-_]/g, "_") || "invoice";
  let name = `${safe}.pdf`;
  let n = 2;
  while (used.has(name)) {
    name = `${safe}-${n}.pdf`;
    n += 1;
  }
  used.add(name);
  return name;
}

async function invoiceNodeToPdfBlob(node) {
  const h2p = window.html2pdf;
  if (!h2p) throw new Error("PDF library not loaded.");
  await prepareInvoiceStampImagesForPdf(node);
  await new Promise((r) => requestAnimationFrame(r));
  await new Promise((r) => requestAnimationFrame(r));
  try {
    await document.fonts?.ready?.catch?.(() => {});
  } catch (_) {
    /* ignore */
  }
  /**
   * html2canvas ignores @media print — PDF looked like screen, not like Print preview.
   * `html.invoice-pdf-emulate-print` mirrors print CSS (see app.css); toggle only during capture.
   */
  const rootEl = document.documentElement;
  rootEl.classList.add("invoice-pdf-emulate-print");
  await new Promise((r) => requestAnimationFrame(r));
  await new Promise((r) => requestAnimationFrame(r));
  try {
    /** Higher scale = sharper text and borders (html2canvas raster). Min 3 for readable PDF; cap 4 for memory. */
    const dpr = typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1;
    const pdfCanvasScale = Math.min(4, Math.max(3, Math.round(dpr * 2.25)));
    const opts = {
      /* [top, left, bottom, right] mm — match @page { margin: 0 } used in print */
      margin: [0, 0, 0, 0],
      filename: "x.pdf",
      image: { type: "png", quality: 1 },
      html2canvas: {
        scale: pdfCanvasScale,
        useCORS: true,
        allowTaint: false,
        logging: false,
        scrollY: 0,
        scrollX: 0,
        backgroundColor: "#ffffff",
        /* Crisper text on the canvas (helps vs default grayscale-ish raster) */
        letterRendering: true,
        onclone: (clonedDoc, clonedEl) => {
          const root =
            clonedEl ||
            clonedDoc?.querySelector?.(".gst-invoice.invoice-doc") ||
            clonedDoc?.body;
          applyCachedStampPngToStampImages(root);
        },
      },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      pagebreak: { mode: ["css"] },
    };
    const chain = h2p().set(opts).from(node);
    if (typeof chain.outputPdf === "function") {
      return await chain.outputPdf("blob");
    }
    if (typeof chain.output === "function") {
      return await chain.output("blob");
    }
    throw new Error("PDF export is not supported in this browser.");
  } finally {
    rootEl.classList.remove("invoice-pdf-emulate-print");
  }
}

async function downloadHistoryFilteredZip() {
  if (historyBulkDownloadBusy) {
    showToast("A bulk download is already in progress.", { type: "info" });
    return;
  }
  historyBulkDownloadBusy = true;
  try {
  if (!currentUser) {
    showToast("Sign in to download invoices.", { type: "error" });
    return;
  }
  if (!historyCache || !historyCache.length) {
    showToast("No invoices loaded. Refresh the page or open History again.", { type: "error" });
    return;
  }
  const filtered = filterHistoryRows(historyCache, readHistoryCriteria()).filter((r) => !r.isDeleted);
  const sorted = sortHistoryFilteredRows(filtered);
  if (!sorted.length) {
    showToast("No active invoices match the current filters.", { type: "error" });
    return;
  }
  const rows = sorted.slice(0, BULK_HISTORY_PDF_MAX);
  if (sorted.length > BULK_HISTORY_PDF_MAX) {
    showToast(
      `Downloading the first ${BULK_HISTORY_PDF_MAX} of ${sorted.length} matching invoices. Narrow filters to include the rest in another ZIP.`,
      { type: "info" }
    );
  }
  const okZip = await confirmAction(
    `Download ${rows.length} invoice PDF${rows.length === 1 ? "" : "s"} as one ZIP file? This may take a moment.`,
    {
      title: "Bulk download?",
      confirmLabel: "Download ZIP",
      cancelLabel: "Cancel",
    }
  );
  if (!okZip) return;
  if (!window.JSZip) {
    showToast("ZIP library not loaded. Refresh the page and try again.", { type: "error" });
    return;
  }
  if (!window.html2pdf) {
    showToast("PDF library not loaded. Refresh the page and try again.", { type: "error" });
    return;
  }

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = `position:fixed;left:-12000px;top:0;width:${INVOICE_PDF_CAPTURE_WIDTH_PX}px;max-width:100vw;pointer-events:none;z-index:-1;overflow:visible;`;
  document.body.appendChild(host);

  showLoading("Preparing ZIP…");
  const usedNames = new Set();
  const zip = new window.JSZip();
  let added = 0;

  try {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const prog = document.querySelector(".app-loading-text");
      if (prog) prog.textContent = `Generating PDF ${i + 1} / ${rows.length}…`;

      const inv = await getInvoiceById(db, row.id);
      if (!inv || !canAccessInvoice(currentUser, inv.userId)) continue;

      const node = renderInvoiceDocument(inv);
      host.innerHTML = "";
      const wrap = document.createElement("div");
      wrap.className = "invoice-print-outer";
      wrap.appendChild(node);
      host.appendChild(wrap);
      await new Promise((r) => requestAnimationFrame(r));

      const blob = await invoiceNodeToPdfBlob(wrap);
      const fname = uniquePdfFilenameInZip(inv.invoiceNumber || inv.id || row.id, usedNames);
      zip.file(fname, blob);
      added += 1;
    }

    if (added === 0) {
      showToast("No invoices could be exported.", { type: "error" });
      return;
    }

    const prog2 = document.querySelector(".app-loading-text");
    if (prog2) prog2.textContent = "Creating ZIP file…";
    const zipBlob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
    const stamp = formatLocalYmd();
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `invoices-${stamp}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Downloaded ${added} invoice PDF${added === 1 ? "" : "s"} in one ZIP.`);
  } catch (e) {
    showToast(e.message || "Could not create ZIP.", { type: "error" });
  } finally {
    host.remove();
    hideLoading();
  }
} finally {
  historyBulkDownloadBusy = false;
}
}

function setupHistoryBulkDownload() {
  document.getElementById("btn-history-bulk-pdf")?.addEventListener("click", () => downloadHistoryFilteredZip());
}

/** Deleted / read-only invoice view: no edit or delete (clears prior live-invoice handlers). */
function applyInvoiceViewActionsReadOnly() {
  const btnEdit = document.getElementById("btn-invoice-edit");
  const btnDel = document.getElementById("btn-invoice-delete");
  if (btnEdit) {
    btnEdit.hidden = true;
    btnEdit.setAttribute("aria-hidden", "true");
    btnEdit.setAttribute("aria-disabled", "true");
    btnEdit.removeAttribute("href");
    btnEdit.tabIndex = -1;
    btnEdit.onclick = (e) => {
      e.preventDefault();
    };
  }
  if (btnDel) {
    btnDel.hidden = true;
    btnDel.disabled = true;
    btnDel.onclick = null;
  }
}

/** Undo read-only state before loading a live invoice (e.g. after viewing a deleted copy). */
function resetInvoiceViewActionsForLiveInvoice() {
  const btnEdit = document.getElementById("btn-invoice-edit");
  const btnDel = document.getElementById("btn-invoice-delete");
  if (btnEdit) {
    btnEdit.removeAttribute("aria-hidden");
    btnEdit.removeAttribute("aria-disabled");
    btnEdit.removeAttribute("tabIndex");
  }
  if (btnDel) btnDel.disabled = false;
}

async function renderInvoicePage(id) {
  resetInvoiceViewActionsForLiveInvoice();
  const archBanner = document.getElementById("invoice-view-archived-banner");
  if (archBanner) {
    archBanner.classList.add("hidden");
    archBanner.textContent = "";
  }
  const root = document.getElementById("invoice-print-root");
  if (!root) {
    invoiceBreadcrumbState = "error";
    return;
  }
  root.replaceChildren();
  const sheetMount = document.createElement("div");
  sheetMount.className = "invoice-view-sheet-wrap";
  root.appendChild(sheetMount);
  const invViewTitle = document.getElementById("invoice-view-page-title-text");
  if (invViewTitle) invViewTitle.textContent = "GST invoice";
  if (!currentUser) {
    invoiceBreadcrumbState = "error";
    return;
  }

  const btnEdit = document.getElementById("btn-invoice-edit");
  const btnDel = document.getElementById("btn-invoice-delete");
  if (btnEdit) btnEdit.hidden = true;
  if (btnDel) btnDel.hidden = true;

  let inv;
  try {
    inv = await getInvoiceById(db, id);
  } catch (ex) {
    invoiceBreadcrumbState = "error";
    root.innerHTML = `<p class="muted">${escapeHtml(formatAppError(ex, "Could not load invoice."))}</p>`;
    showToast(formatAppError(ex, "Could not load invoice."), { type: "error" });
    return;
  }
  if (!inv || !canAccessInvoice(currentUser, inv.userId)) {
    invoiceBreadcrumbState = "error";
    root.innerHTML = `<p class="muted">Invoice not found.</p>`;
    if (btnEdit) btnEdit.hidden = true;
    if (btnDel) btnDel.hidden = true;
    return;
  }

  if (btnEdit) {
    btnEdit.href = `#/create?edit=${encodeURIComponent(id)}`;
    btnEdit.hidden = false;
    if (isInvoiceStatusPaid(inv)) {
      btnEdit.onclick = async (e) => {
        e.preventDefault();
        const ok = await confirmAction(PAID_INVOICE_EDIT_WARNING, {
          title: "Edit paid invoice?",
          confirmLabel: "Edit anyway",
          cancelLabel: "Cancel",
          danger: true,
        });
        if (ok) {
          suppressPaidInvoiceEditWarning = true;
          window.location.hash = `#/create?edit=${encodeURIComponent(id)}`;
        }
      };
    } else {
      btnEdit.onclick = null;
    }
  }
  if (btnDel) {
    btnDel.hidden = false;
    btnDel.onclick = async () => {
      const label = inv.invoiceNumber || id;
      const okDel = await confirmAction(
        `Delete invoice ${label}? This cannot be undone. The customer’s outstanding balance will be adjusted if this invoice was linked to a customer.`,
        {
          title: "Delete invoice?",
          confirmLabel: "Delete invoice",
          cancelLabel: "Cancel",
          danger: true,
        }
      );
      if (!okDel) return;
      try {
        await withLoading(() => deleteInvoice(db, currentUser.uid, id), "Deleting invoice…");
        showToast(`Invoice ${label} deleted.`);
        bumpGlobalSearchIndex();
        window.location.hash = "#/history";
      } catch (e) {
        const code = e && e.code;
        const msg = firestorePermissionHint(e) || e.message || "Could not delete invoice.";
        if (code === "permission-denied") {
          const ok = await confirmAction(
            "Full delete failed (Firestore blocked updating the customer or writing the ledger — often unpublished rules or a bad customer userId). Delete this invoice only? The customer balance in the app will not be adjusted; fix it in Firebase if needed.",
            {
              title: "Delete invoice only?",
              confirmLabel: "Delete invoice only",
              cancelLabel: "Cancel",
              danger: true,
            }
          );
          if (ok) {
            try {
              await withLoading(() => deleteInvoiceDocumentOnly(db, currentUser.uid, id), "Deleting invoice…");
              showToast("Invoice deleted (customer balance not adjusted automatically).");
              window.location.hash = "#/history";
            } catch (e2) {
              showToast(firestorePermissionHint(e2) || e2.message || "Could not delete invoice.", {
                type: "error",
              });
            }
            return;
          }
        }
        showToast(msg, { type: "error" });
      }
    };
  }

  const stampChk = document.getElementById("invoice-view-show-stamp");
  if (stampChk) stampChk.checked = false;
  const typeSel = document.getElementById("invoice-view-type-select");
  if (typeSel) typeSel.value = "";
  const docTitleSel = document.getElementById("invoice-view-doc-title");
  if (docTitleSel) docTitleSel.value = "TAX INVOICE";
  const tplSel = document.getElementById("invoice-view-template-select");
  if (tplSel) tplSel.value = "classic";

  function getInvoiceTypeLabel() {
    const sel = document.getElementById("invoice-view-type-select");
    if (!sel) return "";
    const v = sel.value;
    if (v === "original") return "Original for Recipient";
    if (v === "duplicate") return "Duplicate for Transporter";
    if (v === "triplicate") return "Triplicate for Supplier";
    return "";
  }

  let viewNode;
  function mountInvoiceView() {
    const includeStamp = stampChk ? stampChk.checked : false;
    const invoiceTypeLabel = getInvoiceTypeLabel();
    const documentTitle = docTitleSel?.value || "TAX INVOICE";
    const templateStyle = tplSel?.value || "classic";
    const newNode = renderInvoiceDocument(inv, {
      includeStamp,
      invoiceTypeLabel,
      documentTitle,
      templateStyle,
    });
    sheetMount.replaceChildren(newNode);
    viewNode = newNode;
  }

  try {
    mountInvoiceView();
  } catch (ex) {
    invoiceBreadcrumbState = "error";
    root.innerHTML = `<p class="muted">${escapeHtml(formatAppError(ex, "Could not render invoice."))}</p>`;
    showToast(formatAppError(ex, "Could not render invoice."), { type: "error" });
    return;
  }

  if (stampChk) {
    stampChk.onchange = () => mountInvoiceView();
  }
  if (typeSel) {
    typeSel.onchange = () => mountInvoiceView();
  }
  if (docTitleSel) {
    docTitleSel.onchange = () => mountInvoiceView();
  }
  if (tplSel) {
    tplSel.onchange = () => mountInvoiceView();
  }
  invoiceBreadcrumbLabel = inv.invoiceNumber || id;
  invoiceBreadcrumbState = "ready";
  const invTitleEl = document.getElementById("invoice-view-page-title-text");
  if (invTitleEl) {
    const num = inv.invoiceNumber || id;
    invTitleEl.textContent = num ? `GST invoice · ${num}` : "GST invoice";
  }

  const waBtn = document.getElementById("btn-invoice-whatsapp");
  const upiBtn = document.getElementById("btn-invoice-upi");
  const invTot = round2(Number(inv.total) || 0);
  const invPaid = round2(Number(inv.amountPaidOnInvoice) || 0);
  const invDue = round2(Math.max(0, invTot - invPaid));
  if (waBtn) {
    waBtn.href = buildWhatsAppInvoiceShareUrl({
      phone: inv.buyerPhone || "",
      customerName: inv.customerName || "",
      businessName: inv.sellerName || "",
      invoiceNumber: inv.invoiceNumber || id,
      invoiceDate: formatInvoiceDate(inv.date),
      total: invTot,
      balanceDue: invDue,
      upiId: inv.sellerUpiId || "",
    });
    waBtn.hidden = false;
  }
  if (upiBtn) {
    const uri =
      invDue > 0.005
        ? buildUpiUri({
            upiId: inv.sellerUpiId || "",
            payeeName: inv.sellerName || "",
            amount: invDue,
            note: `Invoice ${inv.invoiceNumber || id}`,
          })
        : "";
    if (uri) {
      upiBtn.href = uri;
      upiBtn.hidden = false;
    } else {
      upiBtn.hidden = true;
    }
  }

  const dl = document.getElementById("btn-download-pdf");
  const pr = document.getElementById("btn-print");
  if (!dl || !pr) return;

  dl.onclick = async () => {
    try {
      if (!window.html2pdf) {
        showToast("PDF library not loaded. Refresh the page and try again.", { type: "error" });
        return;
      }
      const safeName = String(inv.invoiceNumber || "invoice").replace(/[^a-zA-Z0-9-_]/g, "_");
      await withLoading(async () => {
        await new Promise((r) => requestAnimationFrame(r));
        const pdfCaptureEl = document.getElementById("invoice-print-root") || viewNode;
        const blob = await invoiceNodeToPdfBlob(pdfCaptureEl);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${safeName}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, "Generating PDF…");
      showToast("PDF generated successfully.");
    } catch (e) {
      showToast(e.message || "Could not generate PDF.", { type: "error" });
    }
  };

  pr.onclick = () => {
    printInvoice();
    showToast("Print dialog opened.");
  };
}

async function renderDeletedInvoicePage(archiveId) {
  applyInvoiceViewActionsReadOnly();
  const archBanner = document.getElementById("invoice-view-archived-banner");
  if (archBanner) {
    archBanner.classList.remove("hidden");
    archBanner.textContent =
      "This invoice was deleted. The layout below is a read-only snapshot from when it was removed.";
  }

  const root = document.getElementById("invoice-print-root");
  if (!root) {
    invoiceBreadcrumbState = "error";
    return;
  }
  root.replaceChildren();
  const sheetMount = document.createElement("div");
  sheetMount.className = "invoice-view-sheet-wrap";
  root.appendChild(sheetMount);

  if (!currentUser) {
    invoiceBreadcrumbState = "error";
    return;
  }

  let arch;
  try {
    arch = await getDeletedInvoiceArchiveById(db, currentUser.uid, archiveId);
  } catch (ex) {
    invoiceBreadcrumbState = "error";
    root.innerHTML = `<p class="muted">${escapeHtml(formatAppError(ex, "Could not load archived invoice."))}</p>`;
    showToast(formatAppError(ex, "Could not load archived invoice."), { type: "error" });
    return;
  }
  if (!arch) {
    invoiceBreadcrumbState = "error";
    root.innerHTML = `<p class="muted">Archived invoice not found.</p>`;
    showToast("Archived invoice not found.", { type: "error" });
    return;
  }

  const inv = invoiceViewModelFromDeletedArchive(arch);
  const items = Array.isArray(inv?.items) ? inv.items : [];

  const stampChk = document.getElementById("invoice-view-show-stamp");
  if (stampChk) stampChk.checked = false;
  const typeSel = document.getElementById("invoice-view-type-select");
  if (typeSel) typeSel.value = "";
  const docTitleSel = document.getElementById("invoice-view-doc-title");
  if (docTitleSel) docTitleSel.value = "TAX INVOICE";
  const tplSel = document.getElementById("invoice-view-template-select");
  if (tplSel) tplSel.value = "classic";

  function getInvoiceTypeLabel() {
    const sel = document.getElementById("invoice-view-type-select");
    if (!sel) return "";
    const v = sel.value;
    if (v === "original") return "Original for Recipient";
    if (v === "duplicate") return "Duplicate for Transporter";
    if (v === "triplicate") return "Triplicate for Supplier";
    return "";
  }

  let viewNode;
  function mountInvoiceView() {
    const includeStamp = stampChk ? stampChk.checked : false;
    const invoiceTypeLabel = getInvoiceTypeLabel();
    const documentTitle = docTitleSel?.value || "TAX INVOICE";
    const templateStyle = tplSel?.value || "classic";
    const newNode = renderInvoiceDocument(inv, {
      includeStamp,
      invoiceTypeLabel,
      documentTitle,
      templateStyle,
    });
    sheetMount.replaceChildren(newNode);
    viewNode = newNode;
  }

  if (items.length === 0) {
    sheetMount.innerHTML = `<p class="muted">Line items were not stored in this archive. Only register summary fields are available for older deletions.</p>`;
    invoiceBreadcrumbLabel = arch.invoiceNumber || archiveId;
    invoiceBreadcrumbState = "ready";
    const invTitleEl = document.getElementById("invoice-view-page-title-text");
    if (invTitleEl) {
      const num = arch.invoiceNumber || archiveId;
      invTitleEl.textContent = num ? `GST invoice · ${num} (deleted)` : "GST invoice (deleted)";
    }
    const dl = document.getElementById("btn-download-pdf");
    const pr = document.getElementById("btn-print");
    if (dl) {
      dl.onclick = () =>
        showToast("PDF is not available for this archive because line items were not saved.", { type: "error" });
    }
    if (pr) {
      pr.onclick = () =>
        showToast("Print is not available for this archive because line items were not saved.", { type: "error" });
    }
    if (stampChk) stampChk.onchange = null;
    if (typeSel) typeSel.onchange = null;
    if (docTitleSel) docTitleSel.onchange = null;
    if (tplSel) tplSel.onchange = null;
    return;
  }

  try {
    mountInvoiceView();
  } catch (ex) {
    invoiceBreadcrumbState = "error";
    root.innerHTML = `<p class="muted">${escapeHtml(formatAppError(ex, "Could not render invoice."))}</p>`;
    showToast(formatAppError(ex, "Could not render invoice."), { type: "error" });
    return;
  }

  if (stampChk) stampChk.onchange = () => mountInvoiceView();
  if (typeSel) typeSel.onchange = () => mountInvoiceView();
  if (docTitleSel) docTitleSel.onchange = () => mountInvoiceView();
  if (tplSel) tplSel.onchange = () => mountInvoiceView();

  invoiceBreadcrumbLabel = inv.invoiceNumber || archiveId;
  invoiceBreadcrumbState = "ready";
  const invTitleEl = document.getElementById("invoice-view-page-title-text");
  if (invTitleEl) {
    const num = inv.invoiceNumber || archiveId;
    invTitleEl.textContent = num ? `GST invoice · ${num} (deleted)` : "GST invoice (deleted)";
  }

  const dl = document.getElementById("btn-download-pdf");
  const pr = document.getElementById("btn-print");
  if (!dl || !pr) return;

  dl.onclick = async () => {
    try {
      if (!window.html2pdf) {
        showToast("PDF library not loaded. Refresh the page and try again.", { type: "error" });
        return;
      }
      const safeName = String(inv.invoiceNumber || "invoice").replace(/[^a-zA-Z0-9-_]/g, "_");
      await withLoading(async () => {
        await new Promise((r) => requestAnimationFrame(r));
        const pdfCaptureEl = document.getElementById("invoice-print-root") || viewNode;
        const blob = await invoiceNodeToPdfBlob(pdfCaptureEl);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${safeName}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, "Generating PDF…");
      showToast("PDF generated successfully.");
    } catch (e) {
      showToast(e.message || "Could not generate PDF.", { type: "error" });
    }
  };

  pr.onclick = () => {
    printInvoice();
    showToast("Print dialog opened.");
  };
}

function closeNavProfileDropdown() {
  const dd = document.getElementById("nav-profile-dropdown");
  const btn = document.getElementById("btn-nav-profile");
  if (dd) dd.classList.add("hidden");
  if (btn) btn.setAttribute("aria-expanded", "false");
  if (navProfileOutsideClose) {
    document.removeEventListener("click", navProfileOutsideClose, true);
    navProfileOutsideClose = null;
  }
}

function openNavProfileDropdown() {
  const dd = document.getElementById("nav-profile-dropdown");
  const btn = document.getElementById("btn-nav-profile");
  const wrap = document.getElementById("nav-profile-wrap");
  if (!dd || !btn || !wrap) return;
  closeNavProfileDropdown();
  dd.classList.remove("hidden");
  btn.setAttribute("aria-expanded", "true");
  navProfileOutsideClose = (ev) => {
    if (wrap.contains(ev.target)) return;
    closeNavProfileDropdown();
  };
  setTimeout(() => document.addEventListener("click", navProfileOutsideClose, true), 0);
}

function toggleNavProfileDropdown() {
  const dd = document.getElementById("nav-profile-dropdown");
  if (!dd) return;
  if (dd.classList.contains("hidden")) openNavProfileDropdown();
  else closeNavProfileDropdown();
}

function setProfileModalError(msg) {
  const el = document.getElementById("profile-modal-error");
  if (el) el.textContent = msg || "";
}

function profilePasswordChangeExpanded() {
  const section = document.getElementById("profile-password-change");
  return !!(section && !section.classList.contains("hidden"));
}

function setProfilePasswordChangeExpanded(expanded) {
  const section = document.getElementById("profile-password-change");
  const btn = document.getElementById("btn-profile-change-password");
  if (!section || !btn) return;
  if (expanded) {
    section.classList.remove("hidden");
    btn.textContent = "Cancel password change";
    btn.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => document.getElementById("profile-current-password")?.focus());
  } else {
    section.classList.add("hidden");
    btn.textContent = "Change password";
    btn.setAttribute("aria-expanded", "false");
    const cur = document.getElementById("profile-current-password");
    const neu = document.getElementById("profile-new-password");
    const conf = document.getElementById("profile-confirm-password");
    if (cur) cur.value = "";
    if (neu) neu.value = "";
    if (conf) conf.value = "";
  }
}

function collapseProfilePasswordChange() {
  if (!userSupportsPasswordChange()) return;
  setProfilePasswordChangeExpanded(false);
}

let profileNameSnapshot = "";

function setProfileNameEditMode(editing) {
  const isEditing = Boolean(editing);
  const nameEl = document.getElementById("profile-name");
  const btnEdit = document.getElementById("btn-profile-edit-name");
  const btnSave = document.getElementById("btn-profile-save-name");
  const btnCancel = document.getElementById("btn-profile-cancel-name");
  if (nameEl) nameEl.readOnly = !isEditing;
  btnEdit?.classList.toggle("hidden", isEditing);
  btnSave?.classList.toggle("hidden", !isEditing);
  btnCancel?.classList.toggle("hidden", !isEditing);
}

function closeProfileModal() {
  const modal = document.getElementById("profile-modal");
  if (!modal) return;
  modal.classList.add("hidden");
  modal.setAttribute("aria-hidden", "true");
  setProfileModalError("");
  setProfileNameEditMode(false);
  collapseProfilePasswordChange();
}

async function fillProfileModal() {
  if (!currentUser) return;
  const emailEl = document.getElementById("profile-email");
  const nameEl = document.getElementById("profile-name");
  const pwSection = document.getElementById("profile-password-change");
  const revealWrap = document.getElementById("profile-password-reveal-wrap");
  const oauthHint = document.getElementById("profile-password-hint-oauth");
  const changeBtn = document.getElementById("btn-profile-change-password");
  if (emailEl) emailEl.value = currentUser.email || "";
  let settings = {};
  try {
    settings = await loadUserSettings(currentUser.uid);
  } catch (_) {
    /* ignore */
  }
  const name =
    String(settings.fullName || "")
      .trim() ||
    String(currentUser.displayName || "").trim();
  profileNameSnapshot = name;
  if (nameEl) nameEl.value = name;
  setProfileNameEditMode(false);
  pwSection?.classList.add("hidden");
  if (changeBtn) {
    changeBtn.textContent = "Change password";
    changeBtn.setAttribute("aria-expanded", "false");
  }
  if (userSupportsPasswordChange()) {
    revealWrap?.classList.remove("hidden");
    oauthHint?.classList.add("hidden");
  } else {
    revealWrap?.classList.add("hidden");
    oauthHint?.classList.remove("hidden");
  }
  const cur = document.getElementById("profile-current-password");
  const neu = document.getElementById("profile-new-password");
  const conf = document.getElementById("profile-confirm-password");
  if (cur) cur.value = "";
  if (neu) neu.value = "";
  if (conf) conf.value = "";
}

async function openProfileModal() {
  closeNavProfileDropdown();
  const modal = document.getElementById("profile-modal");
  if (!modal || !currentUser) return;
  setProfileModalError("");
  await fillProfileModal();
  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => document.getElementById("btn-profile-edit-name")?.focus());
}

function setupAccountMenu() {
  document.getElementById("btn-nav-profile")?.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleNavProfileDropdown();
  });
  document.getElementById("nav-profile-open")?.addEventListener("click", () => {
    void openProfileModal();
  });
  document.getElementById("btn-nav-signout")?.addEventListener("click", async () => {
    closeNavProfileDropdown();
    const ok = await confirmAction("Sign out of Easy Billing on this device?", {
      title: "Sign out?",
      confirmLabel: "Sign out",
      cancelLabel: "Cancel",
    });
    if (!ok) return;
    try {
      await withLoading(() => signOutUser(), "Signing out…");
      showToast("Signed out successfully.");
      window.location.hash = "#/login";
    } catch (ex) {
      showToast(formatAppError(ex, "Could not sign out."), { type: "error" });
    }
  });
  document.getElementById("profile-modal-backdrop")?.addEventListener("click", () => closeProfileModal());
  document.getElementById("btn-profile-modal-close")?.addEventListener("click", () => closeProfileModal());
  document.getElementById("btn-profile-edit-name")?.addEventListener("click", () => {
    setProfileModalError("");
    setProfileNameEditMode(true);
    document.getElementById("profile-name")?.focus();
  });
  document.getElementById("btn-profile-cancel-name")?.addEventListener("click", () => {
    const nameEl = document.getElementById("profile-name");
    if (nameEl) nameEl.value = profileNameSnapshot;
    setProfileModalError("");
    setProfileNameEditMode(false);
  });
  document.getElementById("btn-profile-save-name")?.addEventListener("click", async () => {
    if (!currentUser) return;
    const nameEl = document.getElementById("profile-name");
    const name = (nameEl?.value || "").trim();
    if (!name) {
      setProfileModalError("Enter a name.");
      return;
    }
    if (name === profileNameSnapshot) {
      showToast("No changes to save.", { type: "info" });
      setProfileNameEditMode(false);
      return;
    }
    const ok = await confirmAction(`Save "${name}" as your profile name?`, {
      title: "Save name?",
      confirmLabel: "Yes, save name",
      cancelLabel: "Cancel",
    });
    if (!ok) return;
    setProfileModalError("");
    try {
      await withLoading(() => updateUserFullName(currentUser.uid, name), "Saving…");
      profileNameSnapshot = name;
      setProfileNameEditMode(false);
      showToast("Name saved.");
    } catch (ex) {
      setProfileModalError(formatAppError(ex, "Could not save name."));
    }
  });
  document.getElementById("btn-profile-change-password")?.addEventListener("click", () => {
    if (!userSupportsPasswordChange()) return;
    if (profilePasswordChangeExpanded()) {
      setProfilePasswordChangeExpanded(false);
    } else {
      setProfilePasswordChangeExpanded(true);
    }
  });
  document.getElementById("btn-profile-save-password")?.addEventListener("click", async () => {
    setProfileModalError("");
    const cur = document.getElementById("profile-current-password")?.value || "";
    const neu = document.getElementById("profile-new-password")?.value || "";
    const conf = document.getElementById("profile-confirm-password")?.value || "";
    if (!cur) {
      setProfileModalError("Enter your current password.");
      return;
    }
    if (neu.length < 6) {
      setProfileModalError("New password must be at least 6 characters.");
      return;
    }
    if (neu !== conf) {
      setProfileModalError("New password and confirmation do not match.");
      return;
    }
    const ok = await confirmAction("Update your account password now?", {
      title: "Change password?",
      confirmLabel: "Update password",
      cancelLabel: "Cancel",
    });
    if (!ok) return;
    try {
      await withLoading(() => changePasswordWithReauth(cur, neu), "Updating password…");
      showToast("Password updated.");
      closeProfileModal();
    } catch (ex) {
      setProfileModalError(formatAppError(ex, "Could not update password. Check your current password."));
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const modal = document.getElementById("profile-modal");
    if (modal && !modal.classList.contains("hidden")) {
      closeProfileModal();
      return;
    }
    closeNavProfileDropdown();
    if (document.body.classList.contains("sidebar-open")) {
      closeAppSidebar();
    }
  });
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const { protocol, hostname } = window.location;
  if (protocol !== "http:" && protocol !== "https:") return;
  if (hostname === "localhost" || protocol === "https:" || hostname === "127.0.0.1") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

window.addEventListener("hashchange", () => {
  syncMobileBottomNav(currentUser);
  route();
});

function clearAllUserCaches() {
  historyCache = null;
  customersPageCache = null;
  customerInvoicesByCustomerIdCache = new Map();
  quickOrdersOpenCache = [];
  custInvModalRows = [];
  custInvModalPageIndex = 0;
  payTxModalList = [];
  payTxModalPageIndex = 0;
  pendingInvoicePayload = null;
  editingInvoiceId = null;
  editingInvoiceSnapshot = null;
  settingsSnapshot = null;
  if (globalSearchApi) globalSearchApi.invalidate();
  clearDashboardCaches();
  clearItemCatalogCache();
  if (reportsModule && typeof reportsModule.clearReportsCaches === "function") {
    reportsModule.clearReportsCaches();
  }
}

let initialAuthResolved = false;

onUserChanged((user) => {
  initialAuthResolved = true;
  currentUser = user;
  if (bootEl) bootEl.classList.add("hidden");

  if (!user) {
    clearAllUserCaches();
    setBrandBusinessName("", { persist: true });
    syncAllUserAvatars({ photoUrl: "", name: "", email: "" });
    window.location.hash = "#/login";
  } else {
    syncAllUserAvatars({
      photoUrl: user.photoURL || "",
      name: user.displayName || "",
      email: user.email || "",
    });
    hydrateCachedBrandName(user.uid);
    loadUserSettings(user.uid)
      .then((s) => {
        if (currentUser?.uid === user.uid) {
          setBrandBusinessName(s?.sellerName || "", { uid: user.uid });
          syncAllUserAvatars({
            photoUrl: s?.photoDataUrl || user.photoURL || "",
            name: s?.fullName || user.displayName || "",
            email: user.email || "",
          });
        }
      })
      .catch(() => {
        /* ignore; settings page will surface any permission error */
      });
  }
  syncMobileBottomNav(user);
  route();
});

completeGoogleRedirectIfAny().catch((ex) => {
  const errEl = document.getElementById("auth-error");
  if (errEl) showValidationToast(mapAuthError(ex), { errEl });
});

function setupNetworkStatusBanner() {
  const banner = document.getElementById("network-status-banner");
  if (!banner) return;
  const sync = (showOnlineToast = false) => {
    const offline = navigator.onLine === false;
    banner.classList.toggle("hidden", !offline);
    if (!offline && showOnlineToast) {
      showToast("Back online — syncing changes.", { type: "success" });
    }
  };
  sync(false);
  window.addEventListener("offline", () => sync(false));
  window.addEventListener("online", () => sync(true));
}

function setupStickyTotalSync() {
  const src = document.getElementById("tot-total");
  const dst = document.getElementById("sticky-tot-total");
  if (!src || !dst) return;
  const sync = () => {
    dst.textContent = `₹${(src.textContent || "0.00").trim()}`;
  };
  sync();
  new MutationObserver(sync).observe(src, { childList: true, characterData: true, subtree: true });
}

function setupSettingsUnsavedGuard() {
  window.addEventListener("beforeunload", (e) => {
    if (settingsEditMode && isSettingsFormDirty()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

setupAuthForm();
setupThemeToggle();
setupNetworkStatusBanner();
setupVoiceDictation({ buttonId: "btn-qo-voice", targetId: "qo-memo", lang: "en-IN" });
setupKeyboardShortcuts();
setupStickyTotalSync();
setupSettingsUnsavedGuard();
setupAppSidebar();
setupLoginHeroCarousel();
setupSettingsForm();
const settingsTabsApi = setupSettingsTabs();
populateGstStatesDatalist();
setupSettingsHardRefresh();

document.getElementById("btn-header-profile")?.addEventListener("click", () => {
  document.getElementById("nav-profile-open")?.click();
});
document.getElementById("nav-profile-theme")?.addEventListener("click", () => {
  document.getElementById("btn-theme-toggle")?.click();
  closeNavProfileDropdown();
});
document.getElementById("nav-profile-item-catalog")?.addEventListener("click", () => {
  closeNavProfileDropdown();
  document.getElementById("btn-open-item-catalog")?.click();
});
document.getElementById("profile-photo-file")?.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file || !currentUser) return;
  try {
    const dataUrl = await compressImageFileToDataUrl(file, { maxWidth: 200, maxHeight: 200, maxBytes: 80000 });
    await updateUserPhoto(currentUser.uid, dataUrl);
    syncAllUserAvatars({ photoUrl: dataUrl, name: currentUser.displayName || "", email: currentUser.email || "" });
    showToast("Profile photo updated.");
  } catch (ex) {
    showToast(ex?.message || "Could not update photo.", { type: "error" });
  } finally {
    e.target.value = "";
  }
});
document.getElementById("btn-profile-photo-remove")?.addEventListener("click", async () => {
  if (!currentUser) return;
  try {
    await updateUserPhoto(currentUser.uid, "");
    syncAllUserAvatars({ photoUrl: currentUser.photoURL || "", name: currentUser.displayName || "", email: currentUser.email || "" });
    showToast("Custom profile photo removed.");
  } catch (ex) {
    showToast(ex?.message || "Could not remove photo.", { type: "error" });
  }
});
void settingsTabsApi;
setupInfoTips();
setupInvoiceForm();
setupItemCatalogUI({
  getDb: () => db,
  getUid: () => currentUser?.uid,
  escapeHtml,
});
setupInvoicePreviewModal();
setupCustomerEditModal();
setupCustomerPaymentModal();
setupCustomerInvoicesModal();
setupAccountMenu();
function setupHistoryStatusPills() {
  const wrap = document.getElementById("hist-status-pills");
  const sel = document.getElementById("hist-payment-status");
  if (!wrap || !sel) return;
  const syncActive = () => {
    const cur = sel.value || "";
    wrap.querySelectorAll("[data-hist-status-pill]").forEach((btn) => {
      const val = btn.getAttribute("data-hist-status-pill") || "";
      btn.classList.toggle("is-active", val === cur);
    });
  };
  wrap.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-hist-status-pill]");
    if (!btn) return;
    sel.value = btn.getAttribute("data-hist-status-pill") || "";
    syncActive();
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    document.getElementById("btn-history-apply")?.click();
  });
  sel.addEventListener("change", syncActive);
  const toggleBtn = document.getElementById("btn-history-toggle-filters");
  const advPanel = document.getElementById("history-advanced-collapse");
  toggleBtn?.addEventListener("click", () => {
    if (!advPanel) return;
    const isHidden = advPanel.classList.toggle("hidden");
    toggleBtn.setAttribute("aria-expanded", isHidden ? "false" : "true");
    toggleBtn.textContent = isHidden ? "Advanced filters ▾" : "Hide advanced filters ▴";
  });
  // Apply pending reroutes from Dashboard drill-downs
  window.addEventListener("hashchange", () => {
    if (!window.location.hash.startsWith("#/history")) return;
    try {
      const pendingStatus = sessionStorage.getItem("easybilling_pending_hist_status");
      if (pendingStatus !== null) {
        sessionStorage.removeItem("easybilling_pending_hist_status");
        sel.value = pendingStatus;
        syncActive();
        setTimeout(() => document.getElementById("btn-history-apply")?.click(), 180);
      }
    } catch (_) {}
  });
}

function renderHistoryActiveChips(criteria) {
  const wrap = document.getElementById("history-active-chips");
  if (!wrap) return;
  const chips = [];
  const push = (label, clearFn) => chips.push({ label, clearFn });
  const c = criteria || {};
  if (c.quickSearch) {
    push(`Search: ${c.quickSearch}`, ["hist-search"]);
  }
  if (c.paymentStatus) {
    const lbl = c.paymentStatus === "__deleted__" ? "Deleted" : c.paymentStatus.charAt(0).toUpperCase() + c.paymentStatus.slice(1);
    push(`Status: ${lbl}`, ["hist-payment-status"]);
  }
  if (c.datePreset && c.datePreset !== "all") {
    const map = { today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", month: "This month", custom: "Custom dates" };
    push(`Date: ${map[c.datePreset] || c.datePreset}`, ["hist-date-preset", "hist-date-from", "hist-date-to"]);
  }
  if (c.accountPeriod) push(`FY: ${c.accountPeriod}`, ["hist-account-period"]);
  if (c.customerId) {
    const sel = document.getElementById("hist-customer");
    const optText = sel?.selectedOptions?.[0]?.textContent?.trim() || "Selected";
    push(`Customer: ${optText}`, ["hist-customer"]);
  }
  if (c.paymentMethod) {
    const sel = document.getElementById("hist-payment-method");
    push(`Method: ${sel?.selectedOptions?.[0]?.textContent?.trim() || c.paymentMethod}`, ["hist-payment-method"]);
  }
  if (c.amountMin) push(`Min: ₹${c.amountMin}`, ["hist-amount-min"]);
  if (c.amountMax) push(`Max: ₹${c.amountMax}`, ["hist-amount-max"]);
  [
    ["invoiceNo", "Inv #", "hist-invoice-no"],
    ["buyerGstin", "Buyer GSTIN", "hist-buyer-gstin"],
    ["buyerPan", "Buyer PAN", "hist-buyer-pan"],
    ["sellerGstin", "Seller GSTIN", "hist-seller-gstin"],
    ["sellerPan", "Seller PAN", "hist-seller-pan"],
    ["place", "Place", "hist-place"],
    ["location", "Location", "hist-location"],
    ["transport", "Transport", "hist-transport"],
    ["reference", "Ref", "hist-reference"],
    ["hsn", "HSN/Item", "hist-hsn"],
    ["deliveryNote", "Delivery note", "hist-delivery-note"],
  ].forEach(([key, label, id]) => {
    if (c[key]) push(`${label}: ${c[key]}`, [id]);
  });

  if (!chips.length) {
    wrap.classList.add("hidden");
    wrap.innerHTML = "";
    return;
  }
  wrap.classList.remove("hidden");
  wrap.innerHTML =
    chips
      .map(
        (ch, idx) =>
          `<button type="button" class="history-filter-chip" data-chip-idx="${idx}" title="Remove filter">${escapeHtml(ch.label)} <span aria-hidden="true">×</span></button>`
      )
      .join("") +
    `<button type="button" class="history-filter-chip history-filter-chip--clear" data-chip-clear-all="1">Clear all</button>`;

  wrap.querySelectorAll("[data-chip-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ch = chips[Number(btn.getAttribute("data-chip-idx"))];
      if (!ch) return;
      ch.clearFn.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.value = id === "hist-date-preset" ? "all" : "";
        if (id === "hist-payment-status") el.dispatchEvent(new Event("change", { bubbles: true }));
      });
      toggleHistoryCustomDateVisibility();
      applyHistoryFiltersNow();
    });
  });
  wrap.querySelector("[data-chip-clear-all]")?.addEventListener("click", () => {
    clearHistoryFiltersForm();
    document.getElementById("hist-payment-status")?.dispatchEvent(new Event("change", { bubbles: true }));
    applyHistoryFiltersNow();
  });
}

function setupV23Enhancements() {
  // 1) Customers Cards <-> Table toggle
  const viewToggle = document.getElementById("customers-view-toggle");
  if (viewToggle && !viewToggle.dataset.bound) {
    viewToggle.dataset.bound = "1";
    setCustomersViewMode(getCustomersViewMode());
    viewToggle.addEventListener("click", (e) => {
      const btn = e.target.closest?.("[data-cust-view]");
      if (!btn) return;
      setCustomersViewMode(btn.getAttribute("data-cust-view"));
      renderCustomersListFromCache();
    });
  }

  // 1b) Invoice Register Cards <-> Table toggle
  const histViewToggle = document.getElementById("history-view-toggle");
  if (histViewToggle && !histViewToggle.dataset.bound) {
    histViewToggle.dataset.bound = "1";
    setHistoryViewMode(getHistoryViewMode());
    histViewToggle.addEventListener("click", (e) => {
      const btn = e.target.closest?.("[data-hist-view]");
      if (!btn) return;
      setHistoryViewMode(btn.getAttribute("data-hist-view"));
      if (historyCache) renderHistoryPage();
    });
  }

  // 2) Payment modal Fill full due quick-fill + live remaining preview
  const payFullBtn = document.getElementById("btn-pay-full-balance");
  const payAmtInp = document.getElementById("pay-amount");
  const payPrevEl = document.getElementById("pay-remaining-preview");
  const syncPayPreview = () => {
    if (!payPrevEl) return;
    const due = round2(Number(window.__ebPayModalOutstanding) || 0);
    const entered = round2(Number(payAmtInp?.value) || 0);
    if (due <= 0 && entered <= 0) {
      payPrevEl.textContent = "";
      return;
    }
    if (!entered) {
      payPrevEl.textContent = due > 0 ? `Tap "Fill full due" to auto-fill ₹ ${due.toFixed(2)}.` : "";
      payPrevEl.classList.remove("is-settled");
      return;
    }
    const rem = round2(due - entered);
    if (rem === 0) {
      payPrevEl.textContent = "Remaining after payment: ₹ 0.00 · Settled in full ✓";
      payPrevEl.classList.add("is-settled");
    } else if (rem > 0) {
      payPrevEl.textContent = `Remaining after payment: ₹ ${rem.toFixed(2)}`;
      payPrevEl.classList.remove("is-settled");
    } else {
      payPrevEl.textContent = `Advance credit after payment: ₹ ${Math.abs(rem).toFixed(2)}`;
      payPrevEl.classList.add("is-settled");
    }
  };
  window.__ebSyncPayPreview = syncPayPreview;
  if (payFullBtn && !payFullBtn.dataset.bound) {
    payFullBtn.dataset.bound = "1";
    payFullBtn.addEventListener("click", () => {
      const due = round2(Number(window.__ebPayModalOutstanding) || 0);
      if (due <= 0) {
        showToast("No pending balance to fill.", { type: "info" });
        return;
      }
      if (payAmtInp) {
        payAmtInp.value = due.toFixed(2);
        payAmtInp.dispatchEvent(new Event("input", { bubbles: true }));
        payAmtInp.focus();
      }
      syncPayPreview();
    });
    payAmtInp?.addEventListener("input", syncPayPreview);
  }

  // 3) Create Invoice REAL Original GST Invoice Live Split Preview (Desktop split + Tablet/Mobile overlay)
  const liveBtn = document.getElementById("btn-toggle-live-preview");
  const liveCloseBtn = document.getElementById("btn-inv-live-close");
  const workspace = document.getElementById("create-workspace");
  const pane = document.getElementById("inv-live-preview-pane");
  const stage = document.getElementById("inv-live-preview-body");
  const scaleWrap = document.getElementById("inv-live-scale-wrap");
  const sheetMount = document.getElementById("inv-live-sheet-mount");
  const zoomWrap = document.getElementById("inv-live-zoom");
  const dateLbl = document.getElementById("inv-live-date-label");

  let liveZoomMode = "fit";
  let liveSellerCache = { uid: null, data: null, loading: false };
  let liveRenderTimer = null;

  const isoToDdmmyyyy = (iso) => {
    const s = String(iso || "").trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
  };

  const applyLiveScale = () => {
    if (!pane || !stage || !scaleWrap || !sheetMount || pane.classList.contains("hidden")) return;
    const sheetWidth = 794; // ~210mm A4 @ 96dpi
    const availW = Math.max(240, stage.clientWidth - 16);
    const scale = liveZoomMode === "fit" ? Math.min(1, availW / sheetWidth) : Number(liveZoomMode) || 1;
    sheetMount.style.width = `${sheetWidth}px`;
    sheetMount.style.minWidth = `${sheetWidth}px`;
    sheetMount.style.transformOrigin = "top left";
    sheetMount.style.transform = `scale(${scale})`;
    const rawH = sheetMount.scrollHeight || 980;
    scaleWrap.style.width = `${Math.round(sheetWidth * scale)}px`;
    scaleWrap.style.height = `${Math.round(rawH * scale)}px`;
  };

  const ensureLiveSeller = async () => {
    if (!currentUser) return {};
    if (liveSellerCache.uid === currentUser.uid && liveSellerCache.data) return liveSellerCache.data;
    if (liveSellerCache.loading) return liveSellerCache.data || {};
    liveSellerCache.loading = true;
    try {
      const s = await loadUserSettings(currentUser.uid);
      liveSellerCache = { uid: currentUser.uid, data: s || {}, loading: false };
      return liveSellerCache.data;
    } catch (_) {
      liveSellerCache.loading = false;
      return {};
    }
  };

  const renderLivePreviewNow = async () => {
    if (!pane || !sheetMount || pane.classList.contains("hidden")) return;
    const val = (id) => (document.getElementById(id)?.value || "").trim();
    const isInter = Boolean(document.getElementById("inv-supply-inter")?.checked);
    const sameShip = Boolean(document.getElementById("inv-consignee-same")?.checked);
    const invDateIso = val("inv-invoice-date");
    if (dateLbl) dateLbl.textContent = invDateIso ? isoToDdmmyyyy(invDateIso) : "Draft";

    const items = [];
    document.querySelectorAll("#items-tbody tr").forEach((tr) => {
      const name = (tr.querySelector(".inv-item-name")?.value || "").trim();
      const hsn = (tr.querySelector(".inv-hsn")?.value || "").trim();
      const quantity = parseFloat(tr.querySelector(".inv-qty")?.value) || 0;
      const per = (tr.querySelector(".inv-per")?.value || "").trim() || "Kgs";
      const rate = parseFloat(tr.querySelector(".inv-rate")?.value) || 0;
      const amount = round2(quantity * rate);
      if (name || amount > 0) items.push({ name: name || "Item description", hsn, quantity, per, rate, amount });
    });

    const totals = (typeof invoiceFormApi?.recalcTotals === "function" ? invoiceFormApi.recalcTotals() : null) || {
      subtotal: 0,
      grossSubtotal: 0,
      discountPercent: 0,
      discountAmount: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      cgstPercent: 2.5,
      sgstPercent: 2.5,
      igstPercent: 5,
      roundOff: 0,
      total: 0,
    };

    const payStatus = val("inv-payment-status") || "unpaid";
    const payMethod = val("inv-payment-method") || "credit_sale";
    const partialPaid = parseFloat(val("inv-amount-paid-on-invoice")) || 0;
    const paidAmt = payStatus === "paid" ? Number(totals.total) || 0 : payStatus === "partial" ? partialPaid : 0;

    const seller = await ensureLiveSeller();
    const draftPayload = {
      invoiceDateIso: invDateIso,
      customerName: val("inv-buyer-name") || "Buyer Name (live preview)",
      buyerAddress: val("inv-buyer-address") || "Buyer address",
      buyerPhone: val("inv-buyer-phone") || "—",
      buyerGstin: val("inv-buyer-gstin"),
      buyerStateName: val("inv-buyer-state"),
      buyerStateCode: val("inv-buyer-state-code"),
      buyerPan: val("inv-buyer-pan"),
      placeOfSupply: val("inv-place-of-supply"),
      buyerContact: val("inv-buyer-contact"),
      buyerEmail: val("inv-buyer-email"),
      consigneeSameAsBuyer: sameShip,
      consigneeName: sameShip ? "" : val("inv-consignee-name"),
      consigneeAddress: sameShip ? "" : val("inv-consignee-address"),
      consigneeGstin: sameShip ? "" : val("inv-consignee-gstin"),
      consigneeStateName: sameShip ? "" : val("inv-consignee-state"),
      consigneeStateCode: sameShip ? "" : val("inv-consignee-state-code"),
      consigneePhone: sameShip ? "" : val("inv-consignee-phone"),
      consigneeEmail: sameShip ? "" : val("inv-consignee-email"),
      ewayBillNo: val("inv-eway"),
      deliveryNote: val("inv-delivery-note"),
      paymentTerms: val("inv-payment-terms"),
      referenceNo: val("inv-ref-no"),
      referenceDate: isoToDdmmyyyy(val("inv-ref-date")),
      otherReferences: val("inv-other-refs"),
      buyerOrderNo: val("inv-buyer-order-no"),
      buyerOrderDate: isoToDdmmyyyy(val("inv-buyer-order-date")),
      dispatchDocNo: val("inv-dispatch-doc"),
      deliveryNoteDate: isoToDdmmyyyy(val("inv-delivery-note-date")),
      dispatchedThrough: val("inv-dispatch-through"),
      destination: val("inv-destination"),
      billOfLadingNo: val("inv-bol"),
      billOfLadingDate: isoToDdmmyyyy(val("inv-bol-date")),
      motorVehicleNo: val("inv-vehicle-no"),
      termsOfDelivery: val("inv-terms-delivery"),
      supplyType: isInter ? "inter" : "intra",
      items: items.length ? items : [{ name: "Add items in Step 2…", hsn: "", quantity: 1, per: "Kgs", rate: 0, amount: 0 }],
      grossSubtotal: totals.grossSubtotal ?? totals.subtotal,
      discountPercent: totals.discountPercent ?? 0,
      discountAmount: totals.discountAmount ?? 0,
      subtotal: totals.subtotal ?? 0,
      cgstPercent: totals.cgstPercent ?? 0,
      sgstPercent: totals.sgstPercent ?? 0,
      igstPercent: totals.igstPercent ?? 0,
      cgst: totals.cgst ?? 0,
      sgst: totals.sgst ?? 0,
      igst: totals.igst ?? 0,
      roundOff: totals.roundOff ?? 0,
      total: totals.total ?? 0,
      paymentStatus: payStatus,
      paymentMethod: payMethod,
      amountPaidOnInvoice: paidAmt,
      previousBalanceSnapshot: 0,
      currentBalanceSnapshot: round2((Number(totals.total) || 0) - paidAmt),
      previousBalance: 0,
      currentBalance: round2((Number(totals.total) || 0) - paidAmt),
      invoiceNumber: editingInvoiceSnapshot?.invoiceNumber || "DRAFT / PREVIEW",
      date: previewInvoiceDateFromPayload({ invoiceDateIso: invDateIso }),
    };

    const fullInv = mergeSellerIntoInvoicePayload(draftPayload, seller);
    try {
      sheetMount.innerHTML = "";
      sheetMount.appendChild(renderInvoiceDocument(fullInv));
      requestAnimationFrame(applyLiveScale);
    } catch (ex) {
      console.error("[live invoice preview]", ex);
    }
  };

  const scheduleLivePreview = () => {
    if (!pane || pane.classList.contains("hidden")) return;
    clearTimeout(liveRenderTimer);
    liveRenderTimer = setTimeout(() => {
      renderLivePreviewNow();
    }, 80);
  };

  const setLivePreviewOpen = (open) => {
    if (!pane || !workspace || !liveBtn) return;
    pane.classList.toggle("hidden", !open);
    workspace.classList.toggle("is-live-preview", open);
    liveBtn.setAttribute("aria-pressed", open ? "true" : "false");
    liveBtn.classList.toggle("is-active", open);
    liveBtn.textContent = open ? "Hide preview" : "Live preview";
    if (open) {
      liveSellerCache = { uid: null, data: null, loading: false };
      renderLivePreviewNow();
    }
  };

  if (liveBtn && workspace && pane && !liveBtn.dataset.bound) {
    liveBtn.dataset.bound = "1";
    liveBtn.addEventListener("click", () => {
      setLivePreviewOpen(pane.classList.contains("hidden"));
    });
    liveCloseBtn?.addEventListener("click", () => setLivePreviewOpen(false));
    zoomWrap?.addEventListener("click", (e) => {
      const btn = e.target.closest?.("[data-live-zoom]");
      if (!btn) return;
      liveZoomMode = btn.getAttribute("data-live-zoom") || "fit";
      zoomWrap.querySelectorAll("[data-live-zoom]").forEach((b) => b.classList.toggle("is-active", b === btn));
      applyLiveScale();
    });
    if (typeof ResizeObserver !== "undefined" && stage) {
      new ResizeObserver(() => applyLiveScale()).observe(stage);
    }
    document.getElementById("form-invoice")?.addEventListener("input", scheduleLivePreview);
    document.getElementById("form-invoice")?.addEventListener("change", scheduleLivePreview);
    window.addEventListener("eb-invoice-form-updated", scheduleLivePreview);
    window.addEventListener("hashchange", () => {
      if (!window.location.hash.startsWith("#/create")) setLivePreviewOpen(false);
    });
  }
}

setupHistoryBulkDownload();
setupHistoryStatusPills();
setupV23Enhancements();
setupQuickOrdersPage();
globalSearchApi = setupGlobalSearch({
  getDb: () => db,
  getUid: () => currentUser?.uid,
  escapeHtml,
});
{
  const kbd = document.querySelector(".global-search-kbd");
  if (kbd && !/Mac|iPhone|iPad|iPod/i.test(navigator.platform || "")) {
    kbd.textContent = "Ctrl+K";
  }
}
registerServiceWorker();

if (isConfigPlaceholder() && bootEl) {
  bootEl.textContent = "Set your Firebase keys in firebase-config.js, then refresh.";
} else if (!initialAuthResolved) {
  /* wait for Firebase onUserChanged before routing to avoid duplicate startup renders */
}
