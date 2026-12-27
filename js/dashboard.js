/**
 * Business dashboard: KPIs + Chart.js visualizations. Cards open a detail modal on click.
 */
import {
  listInvoicesForUserSince,
  defaultDashboardInvoiceSinceDate,
  DASHBOARD_INVOICE_LOOKBACK_MONTHS,
  round2,
  accountPeriodLabelForInvoice,
  enumerateIndiaFYLabels,
  formatInvoiceDate,
} from "./invoices.js";
import { listCustomers } from "./customers.js";
import { listOpenQuickOrders, getQuickOrderById, markQuickOrderDone } from "./quick-orders.js";
import { showToast } from "./toast.js";
import { confirmAction } from "./confirm-dialog.js";
import { infoTipHtml } from "./info-tip.js";
import { computeAnalytics } from "./dashboard-analytics.js";
import { computeReceivablesAging } from "./aging-and-ledger.js";
import { buildWhatsAppInvoiceShareUrl } from "./gst-helpers.js";

const Chart = globalThis.Chart;

let chartInstances = [];
let modalChart = null;
let lastAnalytics = null;
let lastScopedInvoices = [];

/** Latest mount context for quick-order modal / dismiss actions */
let lastDashboardMount = { db: null, uid: null };

let dashboardInvoicesCache = null;
let dashboardCustomersCache = null;

/** Time window shift offsets (0 = current window; negative = past). */
let monthlyWindowOffset = 0; // in months (step 12)
let dailyWindowOffset = 0; // in days (step 30)

const DASH_LAYOUT_KEY = "easybilling_dashboard_layout_v1";
const DEFAULT_CHART_ORDER = [
  { id: "monthly", label: "Revenue vs Collections (monthly)", wide: true, visible: true },
  { id: "collection-rate", label: "Collection rate % (monthly)", wide: false, visible: true },
  { id: "aging", label: "Receivables aging", wide: false, visible: true },
  { id: "daily", label: "Daily revenue", wide: true, visible: true },
  { id: "fy-compare", label: "YoY comparison (current vs prev FY)", wide: true, visible: true },
  { id: "tax", label: "GST split (CGST/SGST/IGST)", wide: false, visible: true },
  { id: "customers", label: "Top customers", wide: false, visible: true },
  { id: "payment-count", label: "Payment status (count)", wide: false, visible: true },
  { id: "payment-amount", label: "Payment status (₹)", wide: false, visible: true },
  { id: "methods", label: "Payment methods", wide: true, visible: true },
];

function loadDashLayout() {
  try {
    const raw = localStorage.getItem(DASH_LAYOUT_KEY);
    if (!raw) return DEFAULT_CHART_ORDER.map((c) => ({ ...c }));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_CHART_ORDER.map((c) => ({ ...c }));
    const byId = new Map(DEFAULT_CHART_ORDER.map((c) => [c.id, c]));
    const seen = new Set();
    const out = [];
    for (const row of parsed) {
      if (!row || !byId.has(row.id) || seen.has(row.id)) continue;
      seen.add(row.id);
      out.push({ ...byId.get(row.id), visible: row.visible !== false });
    }
    for (const def of DEFAULT_CHART_ORDER) {
      if (!seen.has(def.id)) out.push({ ...def });
    }
    return out;
  } catch (_) {
    return DEFAULT_CHART_ORDER.map((c) => ({ ...c }));
  }
}

function saveDashLayout(layout) {
  try {
    localStorage.setItem(
      DASH_LAYOUT_KEY,
      JSON.stringify(layout.map((c) => ({ id: c.id, visible: c.visible !== false })))
    );
  } catch (_) {
    /* ignore */
  }
}

function invToDateObj(val) {
  if (!val) return null;
  if (typeof val.toDate === "function") {
    const d = val.toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
  if (typeof val === "string") {
    const m = val.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function localYmdDash(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function buildMonthlyWindow(invoices, offsetMonths = 0) {
  const now = new Date();
  const labels = [];
  const keys = [];
  const billed = [];
  const collected = [];
  const counts = [];
  const byKey = new Map();
  for (const inv of invoices || []) {
    const d = invToDateObj(inv.date);
    if (!d) continue;
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const cur = byKey.get(k) || { b: 0, c: 0, n: 0 };
    cur.b = round2(cur.b + (Number(inv.total) || 0));
    cur.c = round2(cur.c + (Number(inv.amountPaidOnInvoice) || 0));
    cur.n += 1;
    byKey.set(k, cur);
  }
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() + offsetMonths - i, 1);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const lbl = d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
    const stat = byKey.get(k) || { b: 0, c: 0, n: 0 };
    keys.push(k);
    labels.push(lbl);
    billed.push(stat.b);
    collected.push(stat.c);
    counts.push(stat.n);
  }
  const rangeLabel = labels.length ? `${labels[0]} – ${labels[labels.length - 1]}` : "";
  return { keys, labels, billed, collected, counts, rangeLabel };
}

function buildDailyWindow(invoices, offsetDays = 0) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const labels = [];
  const keys = [];
  const revenue = [];
  const counts = [];
  const byDay = new Map();
  for (const inv of invoices || []) {
    const d = invToDateObj(inv.date);
    if (!d) continue;
    const k = localYmdDash(d);
    const cur = byDay.get(k) || { r: 0, n: 0 };
    cur.r = round2(cur.r + (Number(inv.total) || 0));
    cur.n += 1;
    byDay.set(k, cur);
  }
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() + offsetDays - i);
    const k = localYmdDash(d);
    const lbl = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
    const stat = byDay.get(k) || { r: 0, n: 0 };
    keys.push(k);
    labels.push(lbl);
    revenue.push(stat.r);
    counts.push(stat.n);
  }
  const rangeLabel = labels.length ? `${labels[0]} – ${labels[labels.length - 1]}` : "";
  return { keys, labels, revenue, counts, rangeLabel };
}

function filterDashboardInvoicesByFY(invoices, fy) {
  if (!fy) return invoices;
  return invoices.filter((inv) => accountPeriodLabelForInvoice(inv) === fy);
}

function buildFyComparison(allInvoices) {
  const now = new Date();
  const curFyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const prevFyStartYear = curFyStartYear - 1;
  const curLabel = `${curFyStartYear}-${curFyStartYear + 1}`;
  const prevLabel = `${prevFyStartYear}-${prevFyStartYear + 1}`;
  const months = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
  const curVals = Array(12).fill(0);
  const prevVals = Array(12).fill(0);
  for (const inv of allInvoices || []) {
    const d = invToDateObj(inv.date);
    if (!d) continue;
    const m = d.getMonth();
    const fyIdx = m >= 3 ? m - 3 : m + 9;
    const fyStart = m >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    const tot = Number(inv.total) || 0;
    if (fyStart === curFyStartYear) curVals[fyIdx] = round2(curVals[fyIdx] + tot);
    else if (fyStart === prevFyStartYear) prevVals[fyIdx] = round2(prevVals[fyIdx] + tot);
  }
  const curSum = round2(curVals.reduce((s, x) => s + x, 0));
  const prevSum = round2(prevVals.reduce((s, x) => s + x, 0));
  return { months, curLabel, prevLabel, curVals, prevVals, curSum, prevSum };
}

/**
 * Recomputes KPIs and charts from cached invoice rows (optional India FY filter).
 * @param {HTMLElement} root
 */
function paintDashboardAnalytics(root) {
  const invoices = dashboardInvoicesCache;
  const customers = dashboardCustomersCache;
  if (!invoices || !customers) return;

  destroyCharts();

  const fy = (root.querySelector("#dashboard-account-period")?.value || "").trim();
  const scoped = filterDashboardInvoicesByFY(invoices, fy);
  lastScopedInvoices = scoped;
  let a;
  try {
    a = computeAnalytics(scoped, customers);
    a.monthlyWindow = buildMonthlyWindow(scoped, monthlyWindowOffset);
    a.dailyWindow = buildDailyWindow(scoped, dailyWindowOffset);
    a.aging = computeReceivablesAging(scoped);
    a.fyCompare = buildFyComparison(invoices);
    a.collectionRate = {
      labels: a.monthlyWindow.labels,
      rates: a.monthlyWindow.billed.map((b, i) =>
        b > 0 ? round2(Math.min(100, (a.monthlyWindow.collected[i] / b) * 100)) : 0
      ),
    };
  } catch (ex) {
    const slot = root.querySelector("#dashboard-charts-slot");
    if (slot) {
      slot.innerHTML = `<div class="card dashboard-error"><p class="muted">Could not compute analytics.</p></div>`;
      slot.classList.add("dashboard-charts--empty");
    }
    console.error("[computeAnalytics]", ex);
    return;
  }
  lastAnalytics = a;

  const k = a.kpis;
  const empty = a.rawInvoiceCount === 0;
  const winSub = fy
    ? `India FY ${fy} (Apr–Mar), within last ${DASHBOARD_INVOICE_LOOKBACK_MONTHS} months loaded`
    : `Invoices from the last ${DASHBOARD_INVOICE_LOOKBACK_MONTHS} months`;
  const igstSub = fy
    ? `Inter-state · India FY ${fy}, last ${DASHBOARD_INVOICE_LOOKBACK_MONTHS} months`
    : `Inter-state in last ${DASHBOARD_INVOICE_LOOKBACK_MONTHS} months`;

  const kpiStrip = root.querySelector(".dashboard-kpi-strip");
  if (kpiStrip) {
    kpiStrip.innerHTML = `
      ${buildKpiCard("Total billed", `₹ ${k.totalBilled.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, winSub, "")}
      ${buildKpiCard("Collected", `₹ ${k.totalCollected.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, "Recorded on invoices", "accent")}
      ${buildKpiCard("Outstanding", `₹ ${k.outstanding.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, "From customer balances", "warn")}
      ${buildKpiCard("Invoices", String(k.invoiceCount), `Avg ₹ ${k.avgInvoice.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, "")}
      ${buildKpiCard("CGST", `₹ ${k.totalCgst.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, winSub, "")}
      ${buildKpiCard("SGST", `₹ ${k.totalSgst.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, winSub, "")}
      ${buildKpiCard("IGST", `₹ ${(k.totalIgst ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, igstSub, "")}
    `;
  }

  const slot = root.querySelector("#dashboard-charts-slot");
  if (!slot) return;
  slot.classList.toggle("dashboard-charts--empty", empty);
  if (empty) {
    slot.innerHTML = fy
      ? `<div class="dashboard-empty card"><p><strong>No invoices</strong> for India FY <strong>${escapeHtml(fy)}</strong> in the last ${DASHBOARD_INVOICE_LOOKBACK_MONTHS} months. Choose <strong>All India FYs</strong> or pick another period.</p><a class="btn btn-primary" href="#/create">New GST invoice</a></div>`
      : `<div class="dashboard-empty card"><p><strong>No invoices yet.</strong> Create your first GST invoice to see revenue charts, payment mix, and trends.</p><a class="btn btn-primary" href="#/create">New GST invoice</a></div>`;
    return;
  }

  const layout = loadDashLayout();
  const cardHtml = (cfg) => {
    if (!cfg.visible) return "";
    const wideCls = cfg.wide ? " dashboard-chart-card--wide" : "";
    const canvasCls = cfg.wide ? "dashboard-chart-canvas dashboard-chart-canvas--wide" : "dashboard-chart-canvas";
    let headerControls = `<span class="dash-card-explore">Explore ↗</span>`;
    if (cfg.id === "monthly") {
      headerControls = `<div class="dash-win-nav">
        <button type="button" class="dash-win-btn" data-shift-monthly="-12" title="Previous 12 months" aria-label="Previous 12 months">‹</button>
        <span class="dash-win-label">${escapeHtml(a.monthlyWindow.rangeLabel)}</span>
        <button type="button" class="dash-win-btn" data-shift-monthly="12" title="Next 12 months" aria-label="Next 12 months"${monthlyWindowOffset >= 0 ? " disabled" : ""}>›</button>
      </div>`;
    } else if (cfg.id === "daily") {
      headerControls = `<div class="dash-win-nav">
        <button type="button" class="dash-win-btn" data-shift-daily="-30" title="Previous 30 days" aria-label="Previous 30 days">‹</button>
        <span class="dash-win-label">${escapeHtml(a.dailyWindow.rangeLabel)}</span>
        <button type="button" class="dash-win-btn" data-shift-daily="30" title="Next 30 days" aria-label="Next 30 days"${dailyWindowOffset >= 0 ? " disabled" : ""}>›</button>
      </div>`;
    }
    const h = cfg.id === "customers" ? 280 : cfg.id === "monthly" ? 250 : 220;
    return `<article class="dashboard-chart-card card${wideCls}" data-dashboard-detail="${escapeHtml(cfg.id)}" tabindex="0" role="button" title="Click to drill down">
      <div class="dash-card-head">
        <span class="dash-card-title">${escapeHtml(cfg.label)}</span>
        ${headerControls}
      </div>
      <div class="${canvasCls}"><canvas id="chart-${escapeHtml(cfg.id)}" height="${h}"></canvas></div>
    </article>`;
  };

  slot.innerHTML = `<div class="dashboard-grid">${layout.map(cardHtml).join("")}</div>`;

  try {
    renderChartsInRoot(root, a);
  } catch (ex) {
    slot.innerHTML = `<p class="muted">Charts could not be drawn. Try refreshing the page.</p>`;
    console.error("[dashboard charts]", ex);
  }
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Pie chart: omit zero CGST/SGST/IGST slices so a single tax type does not show two empty wedges. */
function filterGstPieSlices(tax, palette) {
  const labels = ["CGST", "SGST", "IGST"];
  const vals = [tax.cgst, tax.sgst, tax.igst ?? 0];
  const cols = [palette[0], palette[3], palette[2]];
  const l = [];
  const v = [];
  const c = [];
  for (let i = 0; i < vals.length; i++) {
    if (round2(Number(vals[i]) || 0) > 0) {
      l.push(labels[i]);
      v.push(vals[i]);
      c.push(cols[i]);
    }
  }
  if (v.length === 0) {
    const emptyCol = palette[6] || "#e5e7eb";
    return { labels: ["No GST in period"], data: [1], colors: [emptyCol] };
  }
  return { labels: l, data: v, colors: c };
}

function paymentMethodLabel(code) {
  const m = {
    credit_sale: "Credit sale",
    cash: "Cash",
    upi: "UPI",
    bank_transfer: "Bank transfer",
    cheque: "Cheque",
    card: "Card",
  };
  const k = String(code || "").trim();
  return m[k] || (k ? k.replace(/_/g, " ") : "—");
}

function destroyCharts() {
  chartInstances.forEach((c) => {
    try {
      c.destroy();
    } catch (_) {}
  });
  chartInstances = [];
}

function getChartTheme() {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  return {
    text: isDark ? "#e6efeb" : "#1c1f1e",
    tick: isDark ? "#a8b8b1" : "#5c6562",
    grid: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
  };
}

/** Shared Chart.js defaults (avoid rebuilding options per chart). */
const CHART_BASE = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: {
      labels: { color: "#1c1f1e", font: { family: "system-ui, sans-serif", size: 11 } },
    },
  },
};

function chartWithTitle(title) {
  const th = getChartTheme();
  return {
    ...CHART_BASE,
    plugins: {
      legend: { labels: { color: th.text, font: { family: "system-ui, sans-serif", size: 11 } } },
      title: { display: true, text: title, color: th.text, font: { size: 13 } },
    },
  };
}

function chartWithTitleScales(title, scales, extra = {}) {
  const th = getChartTheme();
  return {
    ...CHART_BASE,
    ...extra,
    scales,
    plugins: {
      legend: { labels: { color: th.text, font: { family: "system-ui, sans-serif", size: 11 } } },
      title: { display: true, text: title, color: th.text, font: { size: 13 } },
    },
  };
}

function buildKpiCard(label, value, sub, accent) {
  return `
    <div class="dashboard-kpi ${accent ? `dashboard-kpi--${accent}` : ""}">
      <span class="dashboard-kpi-label">${escapeHtml(label)}</span>
      <span class="dashboard-kpi-value">${escapeHtml(value)}</span>
      ${sub ? `<span class="dashboard-kpi-sub">${escapeHtml(sub)}</span>` : ""}
    </div>`;
}

function formatQuickOrderDate(iso) {
  const s = String(iso || "").trim();
  if (!s) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
}

function bindDrillBodyLinks(bodyEl) {
  bodyEl.querySelectorAll("[data-close-dash-modal]").forEach((el) => {
    el.addEventListener("click", () => closeDashboardDetail());
  });
  bodyEl.querySelectorAll("[data-drill-month]").forEach((row) => {
    row.addEventListener("click", () => {
      openDashboardDetail("monthly", {
        drillMonthKey: row.getAttribute("data-drill-month"),
        drillMonthLabel: row.getAttribute("data-drill-label"),
      });
    });
  });
  bodyEl.querySelectorAll("[data-drill-day]").forEach((row) => {
    row.addEventListener("click", () => {
      openDashboardDetail("daily", {
        drillDayKey: row.getAttribute("data-drill-day"),
        drillDayLabel: row.getAttribute("data-drill-label"),
      });
    });
  });
  bodyEl.querySelectorAll("[data-drill-bucket]").forEach((row) => {
    row.addEventListener("click", () => {
      openDashboardDetail("aging", {
        drillBucketKey: row.getAttribute("data-drill-bucket"),
        drillBucketLabel: row.getAttribute("data-drill-label"),
      });
    });
  });
  bodyEl.querySelectorAll("[data-reroute-status]").forEach((btn) => {
    btn.addEventListener("click", () => rerouteToHistoryWithStatus(btn.getAttribute("data-reroute-status")));
  });
  bodyEl.querySelectorAll("[data-reroute-query]").forEach((btn) => {
    btn.addEventListener("click", () => rerouteToHistoryWithQuery(btn.getAttribute("data-reroute-query")));
  });
}

function buildCustomizeDashboardHtml() {
  const layout = loadDashLayout();
  return `<div class="dash-customize-panel card hidden" id="dash-customize-panel">
    <div class="dash-customize-head">
      <strong>Customize dashboard graphs</strong>
      <div class="btn-row">
        <button type="button" class="btn btn-ghost btn-small" id="btn-dash-layout-reset">Reset default</button>
        <button type="button" class="btn btn-secondary btn-small" id="btn-dash-customize-close">Done</button>
      </div>
    </div>
    <div class="dash-customize-list">${layout
      .map(
        (c, idx) => `<div class="dash-customize-row" data-chart-id="${escapeHtml(c.id)}">
          <label class="dash-customize-toggle">
            <input type="checkbox" data-toggle-chart="${escapeHtml(c.id)}"${c.visible ? " checked" : ""} />
            <span>${escapeHtml(c.label)}</span>
          </label>
          <div class="dash-customize-order">
            <button type="button" class="chip-action-btn" data-move-chart="${escapeHtml(c.id)}" data-move-dir="-1"${idx === 0 ? " disabled" : ""} aria-label="Move up">↑</button>
            <button type="button" class="chip-action-btn" data-move-chart="${escapeHtml(c.id)}" data-move-dir="1"${idx === layout.length - 1 ? " disabled" : ""} aria-label="Move down">↓</button>
          </div>
        </div>`
      )
      .join("")}</div>
  </div>`;
}

function bindCustomizePanel(root) {
  const panel = root.querySelector("#dash-customize-panel");
  if (!panel) return;
  panel.querySelectorAll("[data-toggle-chart]").forEach((chk) => {
    chk.addEventListener("change", () => {
      const id = chk.getAttribute("data-toggle-chart");
      const layout = loadDashLayout();
      const row = layout.find((c) => c.id === id);
      if (row) row.visible = chk.checked;
      saveDashLayout(layout);
      paintDashboardAnalytics(root);
    });
  });
  panel.querySelectorAll("[data-move-chart]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-move-chart");
      const dir = Number(btn.getAttribute("data-move-dir")) || 0;
      const layout = loadDashLayout();
      const idx = layout.findIndex((c) => c.id === id);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= layout.length) return;
      [layout[idx], layout[nextIdx]] = [layout[nextIdx], layout[idx]];
      saveDashLayout(layout);
      const container = root.querySelector("#dash-customize-host");
      if (container) {
        container.innerHTML = buildCustomizeDashboardHtml();
        const fresh = root.querySelector("#dash-customize-panel");
        fresh?.classList.remove("hidden");
        bindCustomizePanel(root);
      }
      paintDashboardAnalytics(root);
    });
  });
  panel.querySelector("#btn-dash-layout-reset")?.addEventListener("click", () => {
    saveDashLayout(DEFAULT_CHART_ORDER);
    const container = root.querySelector("#dash-customize-host");
    if (container) {
      container.innerHTML = buildCustomizeDashboardHtml();
      root.querySelector("#dash-customize-panel")?.classList.remove("hidden");
      bindCustomizePanel(root);
    }
    paintDashboardAnalytics(root);
    showToast("Dashboard layout reset.");
  });
  panel.querySelector("#btn-dash-customize-close")?.addEventListener("click", () => {
    panel.classList.add("hidden");
  });
}

function closeDashboardQuickOrderModal() {
  const modal = document.getElementById("dashboard-qo-modal");
  if (modal) {
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
    modal.dataset.currentQoId = "";
  }
}

/**
 * @param {Record<string, unknown>} order
 */
function buildQuickOrderDetailHtml(order) {
  const lines = Array.isArray(order.lines) ? order.lines : [];
  const rows = lines
    .filter((l) => (l.productName || "").trim())
    .map(
      (l) =>
        `<tr><td>${escapeHtml((l.productName || "").trim())}</td><td class="num">${escapeHtml(String(l.quantity ?? ""))}</td><td>${escapeHtml((l.unit || "Pcs").trim())}</td></tr>`
    )
    .join("");
  const phone = (order.customerPhone || "").trim();
  const memo = (order.memo || "").trim();
  return `
    <dl class="dashboard-qo-dl">
      <div><dt>Send / deliver by</dt><dd>${escapeHtml(formatQuickOrderDate(order.sendDate))}</dd></div>
      <div><dt>Phone</dt><dd>${phone ? escapeHtml(phone) : "—"}</dd></div>
    </dl>
    <p class="small muted" style="margin:0 0 0.5rem">Products</p>
    <div class="table-wrap">
      <table class="dashboard-qo-table">
        <thead><tr><th>Product</th><th class="num">Qty</th><th>Unit</th></tr></thead>
        <tbody>${rows.length ? rows : `<tr><td colspan="3" class="muted">—</td></tr>`}</tbody>
      </table>
    </div>
    ${memo ? `<p class="dashboard-qo-memo"><strong>Notes</strong><br/>${escapeHtml(memo)}</p>` : ""}`;
}

/**
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} uid
 * @param {string} orderId
 */
async function openDashboardQuickOrderModal(db, uid, orderId) {
  let order;
  try {
    order = await getQuickOrderById(db, orderId);
  } catch (ex) {
    showToast(ex?.message || "Could not load quick order.", { type: "error" });
    return;
  }
  if (!order || order.userId !== uid || (order.status || "open") !== "open") {
    showToast("Quick order not found or already completed.", { type: "error" });
    return;
  }
  const modal = document.getElementById("dashboard-qo-modal");
  const body = document.getElementById("dashboard-qo-modal-body");
  const title = document.getElementById("dashboard-qo-modal-title");
  const createA = document.getElementById("dashboard-qo-modal-create");
  if (!modal || !body) return;
  if (title) title.textContent = order.customerName || "Quick order";
  body.innerHTML = buildQuickOrderDetailHtml(order);
  modal.dataset.currentQoId = orderId;
  if (createA) {
    createA.href = `#/create?quickOrder=${encodeURIComponent(orderId)}`;
  }
  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden", "false");
}

function ensureDashboardQuickOrderModalWired() {
  if (document.body.dataset.dashboardQoModalWired) return;
  document.body.dataset.dashboardQoModalWired = "1";
  document.getElementById("dashboard-qo-modal-close")?.addEventListener("click", closeDashboardQuickOrderModal);
  document.getElementById("dashboard-qo-modal-backdrop")?.addEventListener("click", closeDashboardQuickOrderModal);
  document.getElementById("dashboard-qo-modal-mark-done")?.addEventListener("click", async () => {
    const modal = document.getElementById("dashboard-qo-modal");
    const id = modal?.dataset?.currentQoId;
    const { db, uid } = lastDashboardMount;
    if (!id || !db || !uid) return;
    const ok = await confirmAction("Mark this quick order as done? It will be removed from reminders.", {
      title: "Mark order done?",
      confirmLabel: "Mark done",
      cancelLabel: "Cancel",
    });
    if (!ok) return;
    try {
      await markQuickOrderDone(db, id, uid);
      showToast("Marked as done.");
      closeDashboardQuickOrderModal();
      await mountDashboard(db, uid);
    } catch (ex) {
      showToast(ex?.message || "Could not update.", { type: "error" });
    }
  });
}

/**
 * @param {Array<{ id: string, customerName?: string, sendDate?: string, lines?: Array<{ productName?: string, quantity?: number }> }>} openOrders
 */
function buildQuickOrdersDashboardStrip(openOrders) {
  if (!openOrders.length) return "";
  const top = openOrders.slice(0, 6);
  const items = top
    .map((row) => {
      const lines = Array.isArray(row.lines) ? row.lines : [];
      const summary = lines
        .filter((l) => (l.productName || "").trim())
        .slice(0, 2)
        .map((l) => `${escapeHtml((l.productName || "").trim())} × ${escapeHtml(String(l.quantity ?? ""))}`)
        .join(" · ");
      const more = lines.filter((l) => (l.productName || "").trim()).length > 2 ? "…" : "";
      const cust = row.customerName || "Customer";
      return `<li class="dashboard-qo-item-card" data-qo-id="${escapeHtml(row.id)}" tabindex="0" role="button" aria-label="View quick order: ${escapeHtml(cust)}">
        <button type="button" class="dashboard-qo-dismiss" data-id="${escapeHtml(row.id)}" aria-label="Mark as done">✕</button>
        <div class="dashboard-qo-item-inner">
          <div class="dashboard-qo-item-main">
            <span class="dashboard-qo-name">${escapeHtml(cust)}</span>
            <span class="dashboard-qo-due">Due ${escapeHtml(formatQuickOrderDate(row.sendDate))}</span>
          </div>
          <p class="dashboard-qo-lines muted small">${summary || "—"}${more}</p>
        </div>
        <a class="btn btn-primary btn-small dashboard-qo-create-link" href="#/create?quickOrder=${encodeURIComponent(row.id)}">Create invoice</a>
      </li>`;
    })
    .join("");
  return `
    <section class="dashboard-quick-orders card" aria-labelledby="dash-qo-heading">
      <div class="dashboard-quick-orders-head">
        <h2 id="dash-qo-heading" class="dashboard-quick-orders-title">Quick orders — bill when ready</h2>
        <a href="#/quick-orders" class="btn btn-secondary btn-small">Manage all</a>
      </div>
      <ul class="dashboard-quick-orders-list">${items}</ul>
    </section>`;
}

function renderChartsInRoot(root, a) {
  if (!Chart) {
    root.querySelector("#dashboard-charts-slot").innerHTML =
      '<p class="muted">Chart library failed to load. Refresh the page.</p>';
    return;
  }

  const palette = ["#1a5f4a", "#2d8a6e", "#4a9d7e", "#0d6e4d", "#f59e0b", "#b42318", "#64748b"];
  const th = getChartTheme();
  const legendOpts = { position: "bottom", labels: { color: th.text } };

  const pc = a.paymentCount;
  const pcCanvas = document.getElementById("chart-payment-count");
  if (pcCanvas) {
    const doughnutCount = new Chart(pcCanvas, {
      type: "doughnut",
      data: {
        labels: ["Paid", "Unpaid", "Partial"],
        datasets: [{ data: [pc.paid, pc.unpaid, pc.partial], backgroundColor: [palette[0], palette[5], palette[4]], borderWidth: 0 }],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: legendOpts } },
    });
    chartInstances.push(doughnutCount);
  }

  const pa = a.paymentAmount;
  const paCanvas = document.getElementById("chart-payment-amount");
  if (paCanvas) {
    const doughnutAmt = new Chart(paCanvas, {
      type: "doughnut",
      data: {
        labels: ["Paid", "Unpaid", "Partial"],
        datasets: [{ data: [pa.paid, pa.unpaid, pa.partial], backgroundColor: [palette[0], palette[5], palette[4]], borderWidth: 0 }],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: legendOpts } },
    });
    chartInstances.push(doughnutAmt);
  }

  const monthlyCanvas = document.getElementById("chart-monthly");
  if (monthlyCanvas) {
    const mw = a.monthlyWindow;
    const barMonthly = new Chart(monthlyCanvas, {
      type: "bar",
      data: {
        labels: mw.labels,
        datasets: [
          {
            label: "Billed (₹)",
            data: mw.billed,
            backgroundColor: palette[0],
            borderRadius: 5,
          },
          {
            label: "Collected (₹)",
            data: mw.collected,
            backgroundColor: "#34d399",
            borderRadius: 5,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: legendOpts },
        scales: {
          x: { ticks: { color: th.tick, maxRotation: 45 }, grid: { display: false } },
          y: { ticks: { color: th.tick }, grid: { color: th.grid }, beginAtZero: true },
        },
        onClick: (_evt, els) => {
          if (els && els.length) {
            const idx = els[0].index;
            openDashboardDetail("monthly", { drillMonthKey: mw.keys[idx], drillMonthLabel: mw.labels[idx] });
          }
        },
      },
    });
    chartInstances.push(barMonthly);
  }

  const dailyCanvas = document.getElementById("chart-daily");
  if (dailyCanvas) {
    const dw = a.dailyWindow;
    const lineDaily = new Chart(dailyCanvas, {
      type: "line",
      data: {
        labels: dw.labels,
        datasets: [
          {
            label: "Daily revenue (₹)",
            data: dw.revenue,
            borderColor: palette[1],
            backgroundColor: "rgba(45, 138, 110, 0.14)",
            fill: true,
            tension: 0.3,
            pointRadius: 3,
            pointHoverRadius: 5,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: th.tick, maxRotation: 0, autoSkip: true, maxTicksLimit: 10 }, grid: { display: false } },
          y: { ticks: { color: th.tick }, grid: { color: th.grid }, beginAtZero: true },
        },
        onClick: (_evt, els) => {
          if (els && els.length) {
            const idx = els[0].index;
            openDashboardDetail("daily", { drillDayKey: dw.keys[idx], drillDayLabel: dw.labels[idx] });
          }
        },
      },
    });
    chartInstances.push(lineDaily);
  }

  const crCanvas = document.getElementById("chart-collection-rate");
  if (crCanvas && a.collectionRate) {
    const chCr = new Chart(crCanvas, {
      type: "bar",
      data: {
        labels: a.collectionRate.labels,
        datasets: [
          {
            label: "Collected %",
            data: a.collectionRate.rates,
            backgroundColor: a.collectionRate.rates.map((r) =>
              r >= 80 ? palette[0] : r >= 50 ? palette[4] : palette[5]
            ),
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: th.tick, maxRotation: 45 }, grid: { display: false } },
          y: { ticks: { color: th.tick, callback: (v) => `${v}%` }, grid: { color: th.grid }, beginAtZero: true, max: 100 },
        },
      },
    });
    chartInstances.push(chCr);
  }

  const fyCanvas = document.getElementById("chart-fy-compare");
  if (fyCanvas && a.fyCompare) {
    const fc = a.fyCompare;
    const chFy = new Chart(fyCanvas, {
      type: "line",
      data: {
        labels: fc.months,
        datasets: [
          {
            label: `FY ${fc.curLabel}`,
            data: fc.curVals,
            borderColor: palette[0],
            backgroundColor: "rgba(26, 95, 74, 0.14)",
            fill: true,
            tension: 0.3,
          },
          {
            label: `FY ${fc.prevLabel}`,
            data: fc.prevVals,
            borderColor: "#94a3b8",
            borderDash: [5, 4],
            fill: false,
            tension: 0.3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: legendOpts },
        scales: {
          x: { ticks: { color: th.tick }, grid: { display: false } },
          y: { ticks: { color: th.tick }, grid: { color: th.grid }, beginAtZero: true },
        },
      },
    });
    chartInstances.push(chFy);
  }

  const agingCanvas = document.getElementById("chart-aging");
  if (agingCanvas) {
    const buckets = a.aging?.buckets || [];
    const barAging = new Chart(agingCanvas, {
      type: "bar",
      data: {
        labels: buckets.map((b) => b.label),
        datasets: [
          {
            label: "Overdue (₹)",
            data: buckets.map((b) => b.amount),
            backgroundColor: [palette[2], palette[4], "#ea580c", palette[5]],
            borderRadius: 5,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: th.tick }, grid: { color: th.grid }, beginAtZero: true },
          y: { ticks: { color: th.tick }, grid: { display: false } },
        },
        onClick: (_evt, els) => {
          if (els && els.length) {
            const b = buckets[els[0].index];
            if (b) openDashboardDetail("aging", { drillBucketKey: b.key, drillBucketLabel: b.label });
          }
        },
      },
    });
    chartInstances.push(barAging);
  }

  const top = a.topCustomers.slice(0, 8);
  const custCanvas = document.getElementById("chart-customers");
  if (custCanvas) {
    const barTop = new Chart(custCanvas, {
      type: "bar",
      data: {
        labels: top.map((r) => (r.name.length > 22 ? `${r.name.slice(0, 20)}…` : r.name)),
        datasets: [{ label: "₹ billed", data: top.map((r) => r.total), backgroundColor: palette[2], borderRadius: 5 }],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { ticks: { color: th.tick }, grid: { color: th.grid }, beginAtZero: true }, y: { ticks: { color: th.tick, font: { size: 11 } }, grid: { display: false } } },
      },
    });
    chartInstances.push(barTop);
  }

  const tax = a.taxSplit;
  const pieParts = filterGstPieSlices(tax, palette);
  const taxCanvas = document.getElementById("chart-tax");
  if (taxCanvas) {
    const pieTax = new Chart(taxCanvas, {
      type: "doughnut",
      data: {
        labels: pieParts.labels,
        datasets: [{ data: pieParts.data, backgroundColor: pieParts.colors, borderWidth: 0 }],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: legendOpts } },
    });
    chartInstances.push(pieTax);
  }

  const pm = a.paymentMethods.length ? a.paymentMethods : [["credit_sale", 0]];
  const pmCanvas = document.getElementById("chart-methods");
  if (pmCanvas) {
    const barMethods = new Chart(pmCanvas, {
      type: "bar",
      data: {
        labels: pm.map(([k]) => paymentMethodLabel(k)),
        datasets: [{ label: "Invoices", data: pm.map(([, v]) => v), backgroundColor: palette[1], borderRadius: 5 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { ticks: { color: th.tick, maxRotation: 30 }, grid: { display: false } }, y: { ticks: { color: th.tick, stepSize: 1 }, grid: { color: th.grid }, beginAtZero: true } },
      },
    });
    chartInstances.push(barMethods);
  }
}

function fmtInrDash(n) {
  return `₹ ${round2(Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
}

function buildDrillKpiStrip(items) {
  return `<div class="drill-kpi-strip">${items
    .map(
      (it) => `<div class="drill-kpi-card${it.tone ? ` is-${it.tone}` : ""}">
        <span class="drill-kpi-label">${escapeHtml(it.label)}</span>
        <strong class="drill-kpi-value">${escapeHtml(it.value)}</strong>
      </div>`
    )
    .join("")}</div>`;
}

function buildInvoiceDrillRows(invs) {
  if (!invs.length) return `<p class="muted small">No invoices found for this selection.</p>`;
  const sorted = [...invs].sort((a, b) => {
    const da = invToDateObj(a.date)?.getTime() || 0;
    const db = invToDateObj(b.date)?.getTime() || 0;
    return db - da;
  });
  return `<div class="dashboard-detail-scroll"><table class="dashboard-detail-table">
    <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th class="num">Total</th><th class="num">Due</th><th>Status</th><th></th></tr></thead>
    <tbody>${sorted
      .map((inv) => {
        const tot = round2(Number(inv.total) || 0);
        const paid = round2(Number(inv.amountPaidOnInvoice) || 0);
        const due = round2(Math.max(0, tot - paid));
        const st = String(inv.paymentStatus || "unpaid").toLowerCase();
        const waUrl = buildWhatsAppInvoiceShareUrl({
          phone: inv.buyerPhone || "",
          customerName: inv.customerName || "",
          businessName: inv.sellerName || "",
          invoiceNumber: inv.invoiceNumber || inv.id,
          invoiceDate: formatInvoiceDate(inv.date),
          total: tot,
          balanceDue: due,
          upiId: inv.sellerUpiId || "",
        });
        return `<tr class="drill-row">
          <td><a class="text-link" data-close-dash-modal href="#/invoice/${encodeURIComponent(inv.id)}"><strong>${escapeHtml(inv.invoiceNumber || inv.id)}</strong></a></td>
          <td>${escapeHtml(formatInvoiceDate(inv.date))}</td>
          <td>${escapeHtml(inv.customerName || "—")}</td>
          <td class="num">${fmtInrDash(tot)}</td>
          <td class="num">${fmtInrDash(due)}</td>
          <td><span class="history-inv-status history-inv-status--${st === "paid" ? "paid" : st === "partial" ? "partial" : "unpaid"}">${escapeHtml(st)}</span></td>
          <td class="drill-row-actions">
            <a class="chip-action-btn" href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer" title="Share on WhatsApp">Share</a>
            <a class="chip-action-btn" data-close-dash-modal href="#/invoice/${encodeURIComponent(inv.id)}">Open ↗</a>
          </td>
        </tr>`;
      })
      .join("")}</tbody></table></div>`;
}

function rerouteToHistoryWithStatus(statusVal) {
  closeDashboardDetail();
  try {
    sessionStorage.setItem("easybilling_pending_hist_status", statusVal || "");
  } catch (_) {}
  window.location.hash = "#/history";
}

function rerouteToHistoryWithQuery(q) {
  closeDashboardDetail();
  try {
    sessionStorage.setItem("easybilling_pending_hist_q", q || "");
  } catch (_) {}
  window.location.hash = "#/history";
}

function buildDetailTable(key, a) {
  const fmt = (n) => `₹ ${round2(Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
  switch (key) {
    case "kpis":
      return `<table class="dashboard-detail-table"><thead><tr><th>Metric</th><th class="num">Value</th></tr></thead><tbody>
        <tr><td>Total billed (invoice totals)</td><td class="num">${fmt(a.kpis.totalBilled)}</td></tr>
        <tr><td>Collected on invoices</td><td class="num">${fmt(a.kpis.totalCollected)}</td></tr>
        <tr><td>Outstanding (customers)</td><td class="num">${fmt(a.kpis.outstanding)}</td></tr>
        <tr><td>Invoice count</td><td class="num">${a.kpis.invoiceCount}</td></tr>
        <tr><td>Average invoice value</td><td class="num">${fmt(a.kpis.avgInvoice)}</td></tr>
        <tr><td>CGST total</td><td class="num">${fmt(a.kpis.totalCgst)}</td></tr>
        <tr><td>SGST total</td><td class="num">${fmt(a.kpis.totalSgst)}</td></tr>
        <tr><td>IGST total</td><td class="num">${fmt(a.kpis.totalIgst ?? 0)}</td></tr>
      </tbody></table>`;
    case "payment-count": {
      const pc = a.paymentCount;
      const t = pc.paid + pc.unpaid + pc.partial;
      return `<table class="dashboard-detail-table"><thead><tr><th>Status</th><th class="num">Invoices</th><th class="num">Share</th></tr></thead><tbody>
        <tr><td>Paid</td><td class="num">${pc.paid}</td><td class="num">${t ? ((100 * pc.paid) / t).toFixed(1) : 0}%</td></tr>
        <tr><td>Unpaid</td><td class="num">${pc.unpaid}</td><td class="num">${t ? ((100 * pc.unpaid) / t).toFixed(1) : 0}%</td></tr>
        <tr><td>Partial</td><td class="num">${pc.partial}</td><td class="num">${t ? ((100 * pc.partial) / t).toFixed(1) : 0}%</td></tr>
      </tbody></table>`;
    }
    case "payment-amount": {
      const pa = a.paymentAmount;
      const t = pa.paid + pa.unpaid + pa.partial;
      return `<table class="dashboard-detail-table"><thead><tr><th>Status</th><th class="num">Amount (₹)</th><th class="num">Share</th></tr></thead><tbody>
        <tr><td>Paid</td><td class="num">${fmt(pa.paid)}</td><td class="num">${t ? ((100 * pa.paid) / t).toFixed(1) : 0}%</td></tr>
        <tr><td>Unpaid</td><td class="num">${fmt(pa.unpaid)}</td><td class="num">${t ? ((100 * pa.unpaid) / t).toFixed(1) : 0}%</td></tr>
        <tr><td>Partial</td><td class="num">${fmt(pa.partial)}</td><td class="num">${t ? ((100 * pa.partial) / t).toFixed(1) : 0}%</td></tr>
      </tbody></table>`;
    }
    case "monthly": {
      const mw = a.monthlyWindow;
      return `<p class="muted small drill-hint">Click any month below to inspect its invoices, payments &amp; GST breakdown.</p>
      <table class="dashboard-detail-table"><thead><tr><th>Month</th><th class="num">Invoices</th><th class="num">Billed</th><th class="num">Collected</th><th class="num">Due</th><th></th></tr></thead><tbody>${mw.labels
        .map((lab, i) => {
          const due = round2(Math.max(0, mw.billed[i] - mw.collected[i]));
          return `<tr class="drill-row-clickable" data-drill-month="${escapeHtml(mw.keys[i])}" data-drill-label="${escapeHtml(lab)}">
            <td><strong>${escapeHtml(lab)}</strong></td>
            <td class="num">${mw.counts[i]}</td>
            <td class="num">${fmt(mw.billed[i])}</td>
            <td class="num">${fmt(mw.collected[i])}</td>
            <td class="num">${fmt(due)}</td>
            <td class="num drill-chevron">›</td>
          </tr>`;
        })
        .join("")}</tbody></table>`;
    }
    case "daily": {
      const dw = a.dailyWindow;
      return `<p class="muted small drill-hint">Click any date below to inspect invoices created that day.</p>
      <table class="dashboard-detail-table"><thead><tr><th>Date</th><th class="num">Invoices</th><th class="num">Revenue (₹)</th><th></th></tr></thead><tbody>${dw.labels
        .map(
          (lab, i) => `<tr class="drill-row-clickable" data-drill-day="${escapeHtml(dw.keys[i])}" data-drill-label="${escapeHtml(lab)}">
            <td><strong>${escapeHtml(lab)}</strong></td>
            <td class="num">${dw.counts[i]}</td>
            <td class="num">${fmt(dw.revenue[i])}</td>
            <td class="num drill-chevron">›</td>
          </tr>`
        )
        .join("")}</tbody></table>`;
    }
    case "collection-rate": {
      const cr = a.collectionRate || { labels: [], rates: [] };
      return `<table class="dashboard-detail-table"><thead><tr><th>Month</th><th class="num">Collection %</th></tr></thead><tbody>${cr.labels
        .map((lab, i) => `<tr><td><strong>${escapeHtml(lab)}</strong></td><td class="num">${cr.rates[i]}%</td></tr>`)
        .join("")}</tbody></table>`;
    }
    case "fy-compare": {
      const fc = a.fyCompare;
      if (!fc) return "<p>No FY comparison data.</p>";
      return `<table class="dashboard-detail-table"><thead><tr><th>Month</th><th class="num">FY ${escapeHtml(fc.curLabel)}</th><th class="num">FY ${escapeHtml(fc.prevLabel)}</th></tr></thead><tbody>${fc.months
        .map((m, i) => `<tr><td><strong>${m}</strong></td><td class="num">${fmt(fc.curVals[i])}</td><td class="num">${fmt(fc.prevVals[i])}</td></tr>`)
        .join("")}</tbody></table>`;
    }
    case "aging": {
      const buckets = a.aging?.buckets || [];
      return `<p class="muted small drill-hint">Click an overdue bucket to view parties &amp; send WhatsApp reminders.</p>
      <table class="dashboard-detail-table"><thead><tr><th>Bucket</th><th class="num">Invoices</th><th class="num">Overdue (₹)</th><th></th></tr></thead><tbody>${buckets
        .map(
          (b) => `<tr class="drill-row-clickable" data-drill-bucket="${escapeHtml(b.key)}" data-drill-label="${escapeHtml(b.label)}">
            <td><strong>${escapeHtml(b.label)}</strong></td>
            <td class="num">${b.count}</td>
            <td class="num">${fmt(b.amount)}</td>
            <td class="num drill-chevron">›</td>
          </tr>`
        )
        .join("")}</tbody></table>`;
    }
    case "customers":
      return `<table class="dashboard-detail-table"><thead><tr><th>Customer</th><th class="num">Invoices</th><th class="num">Billed (₹)</th><th>Actions</th></tr></thead><tbody>${a.topCustomers
        .map(
          (r) =>
            `<tr>
              <td><strong>${escapeHtml(r.name)}</strong></td>
              <td class="num">${r.count}</td>
              <td class="num">${fmt(r.total)}</td>
              <td class="drill-row-actions">
                <button type="button" class="chip-action-btn" data-reroute-query="${escapeHtml(r.name)}">Invoices ↗</button>
                ${r.key && !String(r.key).startsWith("_") ? `<a class="chip-action-btn" data-close-dash-modal href="#/create?customer=${encodeURIComponent(r.key)}">+ Bill</a>` : ""}
              </td>
            </tr>`
        )
        .join("")}</tbody></table>`;
    case "tax":
      return `<table class="dashboard-detail-table"><thead><tr><th>Tax</th><th class="num">Amount (₹)</th></tr></thead><tbody>
        <tr><td>CGST (sum)</td><td class="num">${fmt(a.taxSplit.cgst)}</td></tr>
        <tr><td>SGST (sum)</td><td class="num">${fmt(a.taxSplit.sgst)}</td></tr>
        <tr><td>IGST (sum)</td><td class="num">${fmt(a.taxSplit.igst ?? 0)}</td></tr>
        <tr><td><strong>Total GST</strong></td><td class="num"><strong>${fmt(a.kpis.taxTotal)}</strong></td></tr>
      </tbody></table>`;
    case "methods":
      return `<table class="dashboard-detail-table"><thead><tr><th>Method</th><th class="num">Invoices</th></tr></thead><tbody>${a.paymentMethods
        .map(([k, v]) => `<tr><td>${escapeHtml(paymentMethodLabel(k))}</td><td class="num">${v}</td></tr>`)
        .join("")}</tbody></table>`;
    default:
      return "<p>No details.</p>";
  }
}

const detailTitles = {
  kpis: "Key metrics — full breakdown",
  "payment-count": "Payment status — invoice counts",
  "payment-amount": "Payment status — revenue split",
  monthly: "Revenue vs Collections (monthly)",
  daily: "Daily revenue — detail",
  aging: "Receivables aging — overdue breakdown",
  "collection-rate": "Monthly collection rate (%)",
  "fy-compare": "Year-over-Year FY comparison",
  customers: "Customers — billed totals",
  tax: "GST (CGST / SGST / IGST) — detail",
  methods: "Payment methods — detail",
};

function openDashboardDetail(key, drill = null) {
  if (!lastAnalytics || !Chart) return;
  const modal = document.getElementById("dashboard-detail-modal");
  const titleEl = document.getElementById("dashboard-detail-title");
  const bodyEl = document.getElementById("dashboard-detail-body");
  if (!modal || !titleEl || !bodyEl) return;

  const titleTextEl = document.getElementById("dashboard-detail-title-text");
  const a = lastAnalytics;

  if (modalChart) {
    try { modalChart.destroy(); } catch (_) {}
    modalChart = null;
  }

  // Deep Level-2 Drill-down: Month -> exact invoices, collections, GST split
  if (key === "monthly" && drill?.drillMonthKey) {
    const mKey = drill.drillMonthKey;
    const mLabel = drill.drillMonthLabel || mKey;
    const mInvs = lastScopedInvoices.filter((inv) => {
      const d = invToDateObj(inv.date);
      return d && `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` === mKey;
    });
    const mBilled = round2(mInvs.reduce((s, x) => s + (Number(x.total) || 0), 0));
    const mPaid = round2(mInvs.reduce((s, x) => s + (Number(x.amountPaidOnInvoice) || 0), 0));
    const mDue = round2(Math.max(0, mBilled - mPaid));
    if (titleTextEl) titleTextEl.textContent = `Month detail · ${mLabel}`;
    bodyEl.innerHTML = `
      <div class="drill-nav-bar">
        <button type="button" class="btn btn-secondary btn-small" id="btn-drill-back-monthly">← All months</button>
        <a href="#/history" class="btn btn-ghost btn-small" data-close-dash-modal>Open Invoice Register ↗</a>
      </div>
      ${buildDrillKpiStrip([
        { label: "Total billed", value: fmtInrDash(mBilled) },
        { label: "Collected", value: fmtInrDash(mPaid), tone: "good" },
        { label: "Pending due", value: fmtInrDash(mDue), tone: mDue > 0 ? "warn" : "" },
        { label: "Invoices", value: String(mInvs.length) },
      ])}
      ${buildInvoiceDrillRows(mInvs)}`;
    bodyEl.querySelector("#btn-drill-back-monthly")?.addEventListener("click", () => openDashboardDetail("monthly"));
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    bindDrillBodyLinks(bodyEl);
    return;
  }

  // Deep Level-2 Drill-down: Date -> exact day invoices
  if (key === "daily" && drill?.drillDayKey) {
    const dKey = drill.drillDayKey;
    const dLabel = drill.drillDayLabel || dKey;
    const dInvs = lastScopedInvoices.filter((inv) => {
      const d = invToDateObj(inv.date);
      return d && localYmdDash(d) === dKey;
    });
    const dBilled = round2(dInvs.reduce((s, x) => s + (Number(x.total) || 0), 0));
    const dPaid = round2(dInvs.reduce((s, x) => s + (Number(x.amountPaidOnInvoice) || 0), 0));
    const dDue = round2(Math.max(0, dBilled - dPaid));
    if (titleTextEl) titleTextEl.textContent = `Day detail · ${dLabel}`;
    bodyEl.innerHTML = `
      <div class="drill-nav-bar">
        <button type="button" class="btn btn-secondary btn-small" id="btn-drill-back-daily">← Back to 30 days</button>
        <a href="#/history" class="btn btn-ghost btn-small" data-close-dash-modal>Open Invoice Register ↗</a>
      </div>
      ${buildDrillKpiStrip([
        { label: "Day billed", value: fmtInrDash(dBilled) },
        { label: "Collected", value: fmtInrDash(dPaid), tone: "good" },
        { label: "Pending due", value: fmtInrDash(dDue), tone: dDue > 0 ? "warn" : "" },
        { label: "Invoices", value: String(dInvs.length) },
      ])}
      ${buildInvoiceDrillRows(dInvs)}`;
    bodyEl.querySelector("#btn-drill-back-daily")?.addEventListener("click", () => openDashboardDetail("daily"));
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    bindDrillBodyLinks(bodyEl);
    return;
  }

  // Deep Level-2 Drill-down: Aging Bucket -> overdue invoices + WhatsApp reminder
  if (key === "aging" && drill?.drillBucketKey) {
    const bKey = drill.drillBucketKey;
    const bLabel = drill.drillBucketLabel || bKey;
    const rows = (a.aging?.overdueInvoices || []).filter((x) => x.bucketKey === bKey);
    const ids = new Set(rows.map((r) => r.id));
    const matched = lastScopedInvoices.filter((inv) => ids.has(inv.id));
    const totalDue = round2(rows.reduce((s, r) => s + r.due, 0));
    if (titleTextEl) titleTextEl.textContent = `Overdue · ${bLabel}`;
    bodyEl.innerHTML = `
      <div class="drill-nav-bar">
        <button type="button" class="btn btn-secondary btn-small" id="btn-drill-back-aging">← All buckets</button>
        <a href="#/reports" class="btn btn-ghost btn-small" data-close-dash-modal>Open Reports ↗</a>
      </div>
      ${buildDrillKpiStrip([
        { label: "Overdue total", value: fmtInrDash(totalDue), tone: "warn" },
        { label: "Overdue invoices", value: String(rows.length) },
      ])}
      ${buildInvoiceDrillRows(matched)}`;
    bodyEl.querySelector("#btn-drill-back-aging")?.addEventListener("click", () => openDashboardDetail("aging"));
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    bindDrillBodyLinks(bodyEl);
    return;
  }

  const label = detailTitles[key] || "Details";
  if (titleTextEl) titleTextEl.textContent = label;
  else titleEl.textContent = label;

  const kpiStripHtml = buildDrillKpiStrip([
    { label: "Total billed", value: fmtInrDash(a.kpis.totalBilled) },
    { label: "Collected", value: fmtInrDash(a.kpis.totalCollected), tone: "good" },
    { label: "Outstanding", value: fmtInrDash(a.kpis.outstanding), tone: a.kpis.outstanding > 0 ? "warn" : "" },
    { label: "Invoices", value: String(a.kpis.invoiceCount) },
  ]);

  const rerouteStrip = `<div class="drill-nav-bar">
    <span class="muted small">Interactive breakdown</span>
    <div class="drill-reroute-btns">
      ${key === "payment-count" || key === "payment-amount" ? `<button type="button" class="chip-action-btn" data-reroute-status="unpaid">Unpaid ↗</button><button type="button" class="chip-action-btn" data-reroute-status="partial">Partial ↗</button><button type="button" class="chip-action-btn" data-reroute-status="paid">Paid ↗</button>` : ""}
      ${key === "tax" ? `<a href="#/reports" class="chip-action-btn" data-close-dash-modal>GSTR-1 &amp; 3B Reports ↗</a>` : ""}
      <a href="#/history" class="chip-action-btn" data-close-dash-modal>Invoice Register ↗</a>
    </div>
  </div>`;

  if (key === "kpis") {
    bodyEl.innerHTML = `${kpiStripHtml}${rerouteStrip}<div class="dashboard-detail-scroll">${buildDetailTable("kpis", lastAnalytics)}</div>`;
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
    bindDrillBodyLinks(bodyEl);
    return;
  }

  bodyEl.innerHTML = `${kpiStripHtml}${rerouteStrip}<div class="dashboard-detail-chart-wrap"><canvas id="dashboard-detail-canvas-inner"></canvas></div><div class="dashboard-detail-scroll">${buildDetailTable(key, lastAnalytics)}</div>`;
  bindDrillBodyLinks(bodyEl);

  const inner = document.getElementById("dashboard-detail-canvas-inner");
  if (!inner) return;

  const palette = ["#1a5f4a", "#2d8a6e", "#4a9d7e", "#0d6e4d", "#f59e0b", "#b42318"];

  if (key === "payment-count") {
    const pc = a.paymentCount;
    modalChart = new Chart(inner, {
      type: "doughnut",
      data: {
        labels: ["Paid", "Unpaid", "Partial"],
        datasets: [{ data: [pc.paid, pc.unpaid, pc.partial], backgroundColor: [palette[0], palette[5], palette[4]] }],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } },
    });
  } else if (key === "payment-amount") {
    const pa = a.paymentAmount;
    modalChart = new Chart(inner, {
      type: "doughnut",
      data: {
        labels: ["Paid", "Unpaid", "Partial"],
        datasets: [{ data: [pa.paid, pa.unpaid, pa.partial], backgroundColor: [palette[0], palette[5], palette[4]] }],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } },
    });
  } else if (key === "monthly") {
    const mw = a.monthlyWindow;
    modalChart = new Chart(inner, {
      type: "bar",
      data: {
        labels: mw.labels,
        datasets: [
          { label: "Billed (₹)", data: mw.billed, backgroundColor: palette[0], borderRadius: 4 },
          { label: "Collected (₹)", data: mw.collected, backgroundColor: "#34d399", borderRadius: 4 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom" } },
        scales: { y: { beginAtZero: true } },
        onClick: (_evt, els) => {
          if (els?.length) {
            const idx = els[0].index;
            openDashboardDetail("monthly", { drillMonthKey: mw.keys[idx], drillMonthLabel: mw.labels[idx] });
          }
        },
      },
    });
  } else if (key === "daily") {
    const dw = a.dailyWindow;
    modalChart = new Chart(inner, {
      type: "line",
      data: {
        labels: dw.labels,
        datasets: [
          {
            label: "Revenue (₹)",
            data: dw.revenue,
            borderColor: palette[1],
            backgroundColor: "rgba(45, 138, 110, 0.15)",
            fill: true,
            tension: 0.25,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { beginAtZero: true } },
        onClick: (_evt, els) => {
          if (els?.length) {
            const idx = els[0].index;
            openDashboardDetail("daily", { drillDayKey: dw.keys[idx], drillDayLabel: dw.labels[idx] });
          }
        },
      },
    });
  } else if (key === "aging") {
    const buckets = a.aging?.buckets || [];
    modalChart = new Chart(inner, {
      type: "bar",
      data: {
        labels: buckets.map((b) => b.label),
        datasets: [
          {
            label: "Overdue (₹)",
            data: buckets.map((b) => b.amount),
            backgroundColor: [palette[2], palette[4], "#ea580c", palette[5]],
            borderRadius: 4,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { beginAtZero: true } },
        onClick: (_evt, els) => {
          if (els?.length) {
            const b = buckets[els[0].index];
            if (b) openDashboardDetail("aging", { drillBucketKey: b.key, drillBucketLabel: b.label });
          }
        },
      },
    });
  } else if (key === "collection-rate") {
    const cr = a.collectionRate || { labels: [], rates: [] };
    const th = getChartTheme();
    modalChart = new Chart(inner, {
      type: "bar",
      data: {
        labels: cr.labels,
        datasets: [
          {
            label: "Collected %",
            data: cr.rates,
            backgroundColor: cr.rates.map((r) =>
              r >= 80 ? palette[0] : r >= 50 ? palette[4] : palette[5]
            ),
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: th.tick, maxRotation: 45 }, grid: { display: false } },
          y: { ticks: { color: th.tick, callback: (v) => `${v}%` }, grid: { color: th.grid }, beginAtZero: true, max: 100 },
        },
      },
    });
  } else if (key === "fy-compare") {
    const fc = a.fyCompare;
    const th = getChartTheme();
    if (fc) {
      modalChart = new Chart(inner, {
        type: "line",
        data: {
          labels: fc.months,
          datasets: [
            {
              label: `FY ${fc.curLabel}`,
              data: fc.curVals,
              borderColor: palette[0],
              backgroundColor: "rgba(26, 95, 74, 0.14)",
              fill: true,
              tension: 0.3,
              pointRadius: 3,
              pointHoverRadius: 5,
            },
            {
              label: `FY ${fc.prevLabel}`,
              data: fc.prevVals,
              borderColor: "#94a3b8",
              borderDash: [5, 4],
              fill: false,
              tension: 0.3,
              pointRadius: 2.5,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: "bottom", labels: { color: th.text } } },
          scales: {
            x: { ticks: { color: th.tick }, grid: { display: false } },
            y: { ticks: { color: th.tick }, grid: { color: th.grid }, beginAtZero: true },
          },
        },
      });
    }
  } else if (key === "customers") {
    const top = a.topCustomers.slice(0, 10);
    modalChart = new Chart(inner, {
      type: "bar",
      data: {
        labels: top.map((r) => r.name),
        datasets: [{ label: "₹", data: top.map((r) => r.total), backgroundColor: palette[2], borderRadius: 4 }],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        scales: { x: { beginAtZero: true } },
      },
    });
  } else if (key === "tax") {
    const pieM = filterGstPieSlices(a.taxSplit, palette);
    modalChart = new Chart(inner, {
      type: "pie",
      data: {
        labels: pieM.labels,
        datasets: [{ data: pieM.data, backgroundColor: pieM.colors }],
      },
      options: { responsive: true, maintainAspectRatio: false },
    });
  } else if (key === "methods") {
    const pm = a.paymentMethods;
    modalChart = new Chart(inner, {
      type: "bar",
      data: {
        labels: pm.map(([k]) => paymentMethodLabel(k)),
        datasets: [{ data: pm.map(([, v]) => v), backgroundColor: palette[1], borderRadius: 4 }],
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } },
    });
  }

  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden", "false");
}

function closeDashboardDetail() {
  const modal = document.getElementById("dashboard-detail-modal");
  if (modalChart) {
    try {
      modalChart.destroy();
    } catch (_) {}
    modalChart = null;
  }
  if (modal) {
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
  }
}

export async function mountDashboard(db, uid) {
  const root = document.getElementById("dashboard-root");
  if (!root) return;

  ensureDashboardQuickOrderModalWired();
  lastDashboardMount = { db, uid };

  destroyCharts();
  dashboardInvoicesCache = null;
  dashboardCustomersCache = null;

  let invoices;
  let customers;
  try {
    [invoices, customers] = await Promise.all([
      listInvoicesForUserSince(db, uid, defaultDashboardInvoiceSinceDate()),
      listCustomers(db, uid),
    ]);
  } catch (ex) {
    const msg =
      ex && ex.code === "permission-denied"
        ? "Could not load dashboard data. Check Firestore rules."
        : ex && ex.message
          ? String(ex.message)
          : "Could not load dashboard.";
    root.innerHTML = `<div class="card dashboard-error"><p class="muted">${escapeHtml(msg)}</p><p class="small"><a href="#/history">Invoice register</a> · <a href="#/settings">Business settings</a></p></div>`;
    console.error("[mountDashboard]", ex);
    return;
  }

  dashboardInvoicesCache = invoices;
  dashboardCustomersCache = customers;

  let quickStrip = "";
  try {
    const openQo = await listOpenQuickOrders(db, uid);
    quickStrip = buildQuickOrdersDashboardStrip(openQo);
  } catch (e) {
    console.warn("[mountDashboard] quick orders", e);
  }

  const fyOpts = `<option value="">All India FYs (in window)</option>${enumerateIndiaFYLabels(12)
    .map((l) => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`)
    .join("")}`;

  root.innerHTML = `${quickStrip}
    <div class="dashboard-toolbar">
      <div class="dashboard-toolbar-head">
        <h2 class="dashboard-section-title">Overview ${infoTipHtml(
          `Interactive GST billing overview — click any chart, bar, month, or date to drill deeper and jump straight into invoices. Invoice metrics use the last <strong>${DASHBOARD_INVOICE_LOOKBACK_MONTHS}</strong> months; customer outstanding is live.`,
          { label: "About this dashboard" }
        )}</h2>
      </div>
      <div class="btn-row wrap">
        <label class="dashboard-fy-inline">
          <span class="visually-hidden">Account period (India FY)</span>
          <select id="dashboard-account-period" autocomplete="off">${fyOpts}</select>
        </label>
        <button type="button" class="btn btn-secondary btn-small" id="btn-dash-customize">Customize graphs</button>
        <a class="btn btn-primary btn-small" href="#/create">+ New invoice</a>
      </div>
    </div>

    <div id="dash-customize-host">${buildCustomizeDashboardHtml()}</div>

    <div class="dashboard-kpi-strip" data-dashboard-detail="kpis" role="button" tabindex="0" title="Click for full metrics"></div>

    <div id="dashboard-charts-slot" class="dashboard-charts dashboard-charts--empty"></div>
  `;

  bindCustomizePanel(root);
  paintDashboardAnalytics(root);

  if (!root.dataset.dashboardFyChangeBound) {
    root.dataset.dashboardFyChangeBound = "1";
    root.addEventListener("change", (e) => {
      if (e.target?.id === "dashboard-account-period") {
        paintDashboardAnalytics(root);
      }
    });
  }

  root.onclick = (e) => {
    if (e.target.closest(".info-tip")) return;
    if (e.target.closest("#btn-dash-customize")) {
      root.querySelector("#dash-customize-panel")?.classList.toggle("hidden");
      return;
    }
    const shiftM = e.target.closest("[data-shift-monthly]");
    if (shiftM) {
      e.preventDefault();
      e.stopPropagation();
      const delta = Number(shiftM.getAttribute("data-shift-monthly")) || 0;
      monthlyWindowOffset = Math.min(0, monthlyWindowOffset + delta);
      paintDashboardAnalytics(root);
      return;
    }
    const shiftD = e.target.closest("[data-shift-daily]");
    if (shiftD) {
      e.preventDefault();
      e.stopPropagation();
      const delta = Number(shiftD.getAttribute("data-shift-daily")) || 0;
      dailyWindowOffset = Math.min(0, dailyWindowOffset + delta);
      paintDashboardAnalytics(root);
      return;
    }
    const dismiss = e.target.closest(".dashboard-qo-dismiss");
    if (dismiss) {
      e.preventDefault();
      e.stopPropagation();
      const id = dismiss.getAttribute("data-id");
      const { db: d, uid: u } = lastDashboardMount;
      if (!id || !d || !u) return;
      (async () => {
        const ok = await confirmAction("Mark this quick order as done? It will be removed from reminders.", {
          title: "Mark order done?",
          confirmLabel: "Mark done",
          cancelLabel: "Cancel",
        });
        if (!ok) return;
        try {
          await markQuickOrderDone(d, id, u);
          showToast("Marked as done.");
          await mountDashboard(d, u);
        } catch (ex) {
          showToast(ex?.message || "Could not update.", { type: "error" });
        }
      })();
      return;
    }
    if (e.target.closest(".dashboard-qo-create-link")) return;
    const qoCard = e.target.closest(".dashboard-qo-item-card");
    if (qoCard) {
      const id = qoCard.getAttribute("data-qo-id");
      const { db: d, uid: u } = lastDashboardMount;
      if (id && d && u) openDashboardQuickOrderModal(d, u, id);
      return;
    }
    const card = e.target.closest("[data-dashboard-detail]");
    if (!card) return;
    const key = card.dataset.dashboardDetail;
    if (key) openDashboardDetail(key);
  };

  root.onkeydown = (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const qoCard = e.target.closest(".dashboard-qo-item-card");
    if (qoCard) {
      e.preventDefault();
      const id = qoCard.getAttribute("data-qo-id");
      const { db: d, uid: u } = lastDashboardMount;
      if (id && d && u) openDashboardQuickOrderModal(d, u, id);
      return;
    }
    const card = e.target.closest("[data-dashboard-detail]");
    if (!card) return;
    e.preventDefault();
    const key = card.dataset.dashboardDetail;
    if (key) openDashboardDetail(key);
  };

  const closeBtn = document.getElementById("dashboard-detail-close");
  const backdrop = document.getElementById("dashboard-detail-backdrop");
  if (closeBtn && !closeBtn._dashBound) {
    closeBtn._dashBound = true;
    closeBtn.addEventListener("click", closeDashboardDetail);
  }
  if (backdrop && !backdrop._dashBound) {
    backdrop._dashBound = true;
    backdrop.addEventListener("click", closeDashboardDetail);
  }

  if (!document.body.dataset.dashboardResizeBound) {
    document.body.dataset.dashboardResizeBound = "1";
    window.addEventListener("resize", () => {
      for (const ch of chartInstances) {
        if (ch && typeof ch.resize === "function") ch.resize();
      }
    });
  }

  if (!document.body.dataset.dashboardEscBound) {
    document.body.dataset.dashboardEscBound = "1";
    window.addEventListener("eb-theme-change", () => {
      const th = getChartTheme();
      chartInstances.forEach((ch) => {
        if (!ch || !ch.options) return;
        const p = ch.options.plugins;
        if (p?.title) p.title.color = th.text;
        if (p?.legend?.labels) p.legend.labels.color = th.text;
        const sc = ch.options.scales;
        if (sc) {
          Object.values(sc).forEach((ax) => {
            if (ax?.ticks) ax.ticks.color = th.tick;
            if (ax?.grid && ax.grid.display !== false) ax.grid.color = th.grid;
          });
        }
        try {
          ch.update("none");
        } catch (_) {}
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const qoModal = document.getElementById("dashboard-qo-modal");
      if (qoModal && !qoModal.classList.contains("hidden")) {
        closeDashboardQuickOrderModal();
        return;
      }
      const modal = document.getElementById("dashboard-detail-modal");
      if (modal && !modal.classList.contains("hidden")) closeDashboardDetail();
    });
  }
}

export function clearDashboardCaches() {
  destroyCharts();
  dashboardInvoicesCache = null;
  dashboardCustomersCache = null;
  lastDashboardMount = { db: null, uid: null };
  closeDashboardDetail();
  closeDashboardQuickOrderModal();
}

export { closeDashboardDetail, closeDashboardQuickOrderModal };
