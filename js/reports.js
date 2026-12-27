/**
 * Reports view: period filters, Chart.js, PDF (jsPDF text) + CSV exports.
 */
import { loadUserSettings } from "./auth.js";
import { listCustomers } from "./customers.js";
import {
  accountPeriodLabelForInvoice,
  enumerateIndiaFYLabels,
  listInvoicesForUser,
  formatInvoiceDate,
  round2,
} from "./invoices.js";
import {
  buildGstr1Payload,
  gstr1ToCsv,
  buildGstr3bSummary,
  buildTallyXmlExport,
} from "./gst-helpers.js";
import {
  computeReceivablesAging,
  buildPartyLedgerRows,
  partyLedgerToCsv,
} from "./aging-and-ledger.js";
import { listDeletedInvoicesForUser } from "./invoices.js";
import { listMoneyTransactionsForCustomer } from "./payments.js";
import { infoTipHtml } from "./info-tip.js";
import { listOpenQuickOrders } from "./quick-orders.js";
import { listItems } from "./items.js";
import { parseAndValidateBackupJson, restoreBackupToFirestore } from "./backup-restore.js";
import { confirmAction } from "./confirm-dialog.js";
import {
  getPeriodBounds,
  filterInvoicesForReport,
  computeReportAnalytics,
} from "./reports-analytics.js";
import { showToast } from "./toast.js";

function getChartCtor() {
  return typeof globalThis.Chart === "function" ? globalThis.Chart : null;
}

const PALETTE = ["#1a5f4a", "#2d8a6e", "#4a9d7e", "#0d6e4d", "#f59e0b", "#b42318"];

let chartInstances = [];
/** @type {Record<string, import("chart.js").Chart>} */
let chartsByKey = {};

let cacheInvoices = null;
let cacheCustomers = null;
let cacheSettings = null;
let lastMountDb = null;
let lastMountUid = null;
let filtersWired = false;

/** Snapshot for PDF / CSV (set after each successful generate). */
let lastExportState = null;

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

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
  return m[k] || (k ? k.replace(/_/g, " ") : "—");
}

function fmtInr(n) {
  const x = Number(n) || 0;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(x);
  } catch (_) {
    return `₹${x.toFixed(2)}`;
  }
}

function localYmd(d) {
  if (!d || !(d instanceof Date) || Number.isNaN(d.getTime())) return "—";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function csvEscape(v) {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Omit zero GST slices in pie charts (same idea as dashboard). */
function filterGstPieSlicesReport(tax) {
  const labels = ["CGST", "SGST", "IGST"];
  const vals = [tax.cgst, tax.sgst, tax.igst ?? 0];
  const colors = [PALETTE[0], PALETTE[3], PALETTE[2]];
  const l = [];
  const v = [];
  const c = [];
  for (let i = 0; i < vals.length; i++) {
    if (round2(Number(vals[i]) || 0) > 0) {
      l.push(labels[i]);
      v.push(vals[i]);
      c.push(colors[i]);
    }
  }
  if (v.length === 0) {
    return { labels: ["No GST"], data: [1], colors: ["#e5e7eb"] };
  }
  return { labels: l, data: v, colors: c };
}

function sumInvoiceDue(rows) {
  let t = 0;
  for (const inv of rows) {
    const total = round2(Number(inv.total) || 0);
    const paid = round2(Number(inv.amountPaidOnInvoice) || 0);
    t = round2(t + round2(total - paid));
  }
  return t;
}

function destroyReportCharts() {
  chartInstances.forEach((c) => {
    try {
      c.destroy();
    } catch (_) {}
  });
  chartInstances = [];
  chartsByKey = {};
}

function readFilterCriteria() {
  const presetEl = document.getElementById("report-preset");
  const fromEl = document.getElementById("report-from");
  const toEl = document.getElementById("report-to");
  const custEl = document.getElementById("report-customer");
  const payEl = document.getElementById("report-payment-status");
  const fyEl = document.getElementById("report-account-period");
  const preset = (presetEl?.value || "today").trim();
  const custom =
    preset === "custom"
      ? { from: (fromEl?.value || "").trim(), to: (toEl?.value || "").trim() }
      : {};
  return {
    preset,
    custom,
    customerId: (custEl?.value || "").trim(),
    paymentStatus: (payEl?.value || "").trim(),
    accountPeriod: (fyEl?.value || "").trim(),
  };
}

function syncCustomRangeVisibility() {
  const presetEl = document.getElementById("report-preset");
  const wrap = document.getElementById("report-custom-dates");
  const isCustom = (presetEl?.value || "") === "custom";
  wrap?.classList.toggle("hidden", !isCustom);
}

function populateReportAccountPeriodSelect() {
  const sel = document.getElementById("report-account-period");
  if (!sel) return;
  const prev = sel.value;
  const labels = enumerateIndiaFYLabels(12);
  sel.innerHTML = `<option value="">All (date range only)</option>${labels
    .map((l) => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`)
    .join("")}`;
  if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
}

function populateCustomerSelect(customers) {
  const sel = document.getElementById("report-customer");
  if (!sel) return;
  const cur = sel.value;
  const opts = ['<option value="">All customers</option>']
    .concat(
      (customers || []).map(
        (c) =>
          `<option value="${escapeHtml(c.id)}">${escapeHtml((c.name || "").trim() || c.id)}</option>`
      )
    )
    .join("");
  sel.innerHTML = opts;
  if (cur && [...sel.options].some((o) => o.value === cur)) sel.value = cur;
}

function wireFiltersOnce() {
  if (filtersWired) return;
  const presetEl = document.getElementById("report-preset");
  const gen = document.getElementById("report-generate");
  const pdf = document.getElementById("report-download-pdf");
  const csv = document.getElementById("report-download-csv");

  const pillsWrap = document.getElementById("report-period-pills");
  const syncPeriodPills = () => {
    const val = presetEl?.value || "";
    pillsWrap?.querySelectorAll("[data-report-preset]").forEach((btn) => {
      btn.classList.toggle("is-active", (btn.getAttribute("data-report-preset") || "") === val);
    });
  };
  syncPeriodPills();

  presetEl?.addEventListener("change", () => {
    syncCustomRangeVisibility();
    syncPeriodPills();
  });

  pillsWrap?.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-report-preset]");
    if (!btn || !presetEl) return;
    const val = btn.getAttribute("data-report-preset") || "";
    if (!val) return;
    presetEl.value = val;
    syncCustomRangeVisibility();
    syncPeriodPills();
    if (val !== "custom") {
      runRefreshFromCache().catch((ex) => {
        console.error("[reports period pill]", ex);
        showToast(ex?.message || "Could not refresh report.", { type: "error" });
      });
    } else {
      document.getElementById("report-from")?.focus();
    }
  });

  const refreshOnFilter = () => {
    runRefreshFromCache().catch((ex) => {
      console.error("[reports filter]", ex);
      showToast(ex?.message || "Could not refresh report.", { type: "error" });
    });
  };
  document.getElementById("report-account-period")?.addEventListener("change", refreshOnFilter);
  document.getElementById("report-customer")?.addEventListener("change", refreshOnFilter);
  document.getElementById("report-payment-status")?.addEventListener("change", refreshOnFilter);

  gen?.addEventListener("click", () => {
    runRefreshFromCache().catch((ex) => {
      console.error("[reports generate]", ex);
      showToast(ex?.message || "Could not refresh report.", { type: "error" });
    });
  });

  pdf?.addEventListener("click", () => {
    try {
      downloadReportPdf();
    } catch (ex) {
      console.error("[reports pdf]", ex);
      showToast(ex?.message || "Could not create PDF.", { type: "error" });
    }
  });

  csv?.addEventListener("click", () => {
    try {
      downloadReportCsv();
    } catch (ex) {
      console.error("[reports csv]", ex);
      showToast(ex?.message || "Could not download CSV.", { type: "error" });
    }
  });

  document.getElementById("report-download-gstr1-json")?.addEventListener("click", () => {
    try {
      downloadGstr1("json");
    } catch (ex) {
      console.error("[reports gstr1 json]", ex);
      showToast(ex?.message || "Could not export GSTR-1 JSON.", { type: "error" });
    }
  });

  document.getElementById("report-download-gstr1-csv")?.addEventListener("click", () => {
    try {
      downloadGstr1("csv");
    } catch (ex) {
      console.error("[reports gstr1 csv]", ex);
      showToast(ex?.message || "Could not export GSTR-1 CSV.", { type: "error" });
    }
  });

  document.getElementById("report-download-ledger-csv")?.addEventListener("click", () => {
    void downloadPartyLedgerCsv();
  });

  document.getElementById("report-download-tally-xml")?.addEventListener("click", () => {
    try {
      downloadTallyXml();
    } catch (ex) {
      console.error("[reports tally xml]", ex);
      showToast(ex?.message || "Could not export Tally XML.", { type: "error" });
    }
  });

  document.getElementById("report-print")?.addEventListener("click", () => {
    window.print();
  });

  document.getElementById("report-download-backup-json")?.addEventListener("click", () => {
    void downloadFullBackupJson();
  });

  const restoreBtn = document.getElementById("report-restore-backup-btn");
  const restoreInput = document.getElementById("report-restore-backup-file");
  restoreBtn?.addEventListener("click", () => {
    if (!lastMountDb || !lastMountUid) {
      showToast("Wait for reports to load before restoring a backup.", { type: "error" });
      return;
    }
    if (restoreInput) {
      restoreInput.value = "";
      restoreInput.click();
    }
  });
  restoreInput?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file || !lastMountDb || !lastMountUid) return;
    try {
      const text = await file.text();
      const backup = parseAndValidateBackupJson(text);
      const summary = `${backup.customers.length} customers, ${backup.invoices.length} invoices, ${backup.items.length} items, ${backup.quickOrders.length} quick orders${backup.settings ? ", and business settings" : ""}`;
      const ok = await confirmAction(
        `Restore ${summary} into your current account? Existing records with the same ID will be merged.`,
        {
          title: "Restore JSON backup?",
          confirmLabel: "Restore backup",
          cancelLabel: "Cancel",
        }
      );
      if (!ok) return;
      const counts = await restoreBackupToFirestore(lastMountDb, lastMountUid, backup);
      showToast(
        `Restored ${counts.invoices} invoices, ${counts.customers} customers, ${counts.items} items.`,
        { type: "success" }
      );
      await mountReports(lastMountDb, lastMountUid);
    } catch (ex) {
      console.error("[restore backup]", ex);
      showToast(ex?.message || "Could not restore backup.", { type: "error" });
    }
  });

  const exportMenu = document.getElementById("report-export-menu");
  exportMenu?.querySelectorAll(".export-menu-item").forEach((item) => {
    item.addEventListener("click", () => {
      exportMenu.open = false;
    });
  });

  document.addEventListener("click", (e) => {
    if (exportMenu?.open && !exportMenu.contains(e.target)) {
      exportMenu.open = false;
    }
  });

  filtersWired = true;
  syncCustomRangeVisibility();
}

async function runRefreshFromCache() {
  if (cacheInvoices == null || cacheCustomers == null) {
    showToast("Reports are still loading.", { type: "info" });
    return;
  }
  await renderReportBody(cacheInvoices, cacheCustomers, cacheSettings || {});
}

/**
 * @param {Array<object>} invoices
 * @param {Array<object>} customers
 * @param {object} settings
 */
async function renderReportBody(invoices, customers, settings) {
  const root = document.getElementById("reports-root");
  if (!root) return;

  destroyReportCharts();

  const { preset, custom, customerId, paymentStatus, accountPeriod } = readFilterCriteria();
  const { start, end, label: periodLabel } = getPeriodBounds(preset, custom);
  const range = { start, end };

  const filtered = filterInvoicesForReport(invoices, {
    start,
    end,
    customerId,
    paymentStatus,
    accountPeriod,
  });

  let a;
  try {
    a = computeReportAnalytics(filtered, customers, range, { customerId });
  } catch (aggEx) {
    console.error("[computeReportAnalytics]", aggEx);
    root.innerHTML = `<div class="card report-error"><p class="muted">Could not compute report totals. Try a different period.</p></div>`;
    showToast(aggEx?.message || "Report calculation failed.", { type: "error" });
    return;
  }

  const k = a.kpis;
  const dueOnInvoices = sumInvoiceDue(filtered);

  const business = (settings.sellerName || "").trim() || "Your business";
  const gstin = (settings.sellerGstin || "").trim();
  const genStr = new Date().toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const empty = filtered.length === 0;
  const bucketModeLabelEsc = escapeHtml(String(a.series?.bucketMode ?? ""));
  const fyHead =
    accountPeriod &&
    `<p class="report-head-meta"><span class="report-head-k">Account period (India FY)</span> ${escapeHtml(accountPeriod)}</p>`;

  root.innerHTML = `
    <div class="report-card report-head card">
      <div class="report-head-main">
        <h2 class="report-head-title">${escapeHtml(business)}</h2>
        ${gstin ? `<p class="report-head-meta"><span class="report-head-k">GSTIN</span> ${escapeHtml(gstin)}</p>` : ""}
        <p class="report-head-period"><strong>${escapeHtml(periodLabel)}</strong> · ${escapeHtml(localYmd(start))} → ${escapeHtml(localYmd(end))}</p>
        ${fyHead || ""}
        <p class="report-head-generated muted small">Generated ${escapeHtml(genStr)}</p>
      </div>
    </div>

    <div class="report-kpi-strip">
      <div class="report-kpi">
        <span class="report-kpi-label">Invoices</span>
        <span class="report-kpi-value">${k.invoiceCount}</span>
      </div>
      <div class="report-kpi report-kpi--accent">
        <span class="report-kpi-label">Total billed</span>
        <span class="report-kpi-value">${escapeHtml(fmtInr(k.totalBilled))}</span>
      </div>
      <div class="report-kpi">
        <span class="report-kpi-label">Collected on invoice</span>
        <span class="report-kpi-value">${escapeHtml(fmtInr(k.totalCollected))}</span>
      </div>
      <div class="report-kpi report-kpi--warn">
        <span class="report-kpi-label">Due (filtered)</span>
        <span class="report-kpi-value">${escapeHtml(fmtInr(dueOnInvoices))}</span>
        <span class="report-kpi-sub">Unpaid balance on invoices in range</span>
      </div>
      <div class="report-kpi">
        <span class="report-kpi-label">Avg ticket</span>
        <span class="report-kpi-value">${escapeHtml(fmtInr(k.avgInvoice))}</span>
      </div>
      <div class="report-kpi">
        <span class="report-kpi-label">GST (CGST+SGST+IGST)</span>
        <span class="report-kpi-value">${escapeHtml(fmtInr(k.taxTotal))}</span>
      </div>
      <div class="report-kpi">
        <span class="report-kpi-label">Customer outstanding</span>
        <span class="report-kpi-value">${escapeHtml(fmtInr(k.outstanding))}</span>
        <span class="report-kpi-sub">All customers (ledger)</span>
      </div>
    </div>

    ${
      empty
        ? `<div class="card report-empty"><p class="muted">No invoices match these filters for the selected period.</p></div>`
        : `<div class="report-charts">
      <div class="report-charts-grid">
        <div class="report-chart-card report-chart-card--wide">
          <div class="report-card-head">
            <h3 class="report-card-title">Revenue trend</h3>
            ${infoTipHtml(`Total billed invoice value grouped by <strong>${bucketModeLabelEsc}</strong> for the active period and filters.`, { label: "About Revenue trend" })}
          </div>
          <div class="report-chart-inner report-chart-inner--tall"><canvas id="report-canvas-trend"></canvas></div>
        </div>
        <div class="report-chart-card">
          <div class="report-card-head">
            <h3 class="report-card-title">Invoices by status</h3>
            ${infoTipHtml("Count of <strong>Paid</strong>, <strong>Unpaid</strong>, and <strong>Partial</strong> invoices matching your current filters.", { label: "About Invoices by status" })}
          </div>
          <div class="report-chart-inner"><canvas id="report-canvas-pay-count"></canvas></div>
        </div>
        <div class="report-chart-card">
          <div class="report-card-head">
            <h3 class="report-card-title">GST split</h3>
            ${infoTipHtml("Breakdown of <strong>CGST &amp; SGST</strong> (intra-state) vs <strong>IGST</strong> (inter-state) tax liability across matching invoices.", { label: "About GST split" })}
          </div>
          <div class="report-chart-inner"><canvas id="report-canvas-tax"></canvas></div>
        </div>
        <div class="report-chart-card report-chart-card--wide">
          <div class="report-card-head">
            <h3 class="report-card-title">Top customers</h3>
            ${infoTipHtml("Up to 10 highest-billing customers ranked by total invoice amount for this period.", { label: "About Top customers" })}
          </div>
          <div class="report-chart-inner report-chart-inner--tall"><canvas id="report-canvas-customers"></canvas></div>
        </div>
        <div class="report-chart-card report-chart-card--wide">
          <div class="report-card-head">
            <h3 class="report-card-title">Payment methods</h3>
            ${infoTipHtml("Number of invoices recorded under each payment mode (Credit sale, Cash, UPI, Bank, Cheque, Card).", { label: "About Payment methods" })}
          </div>
          <div class="report-chart-inner report-chart-inner--tall"><canvas id="report-canvas-methods"></canvas></div>
        </div>
      </div>
    </div>

    <div class="card report-gstr3b-card">
      <div class="report-card-head">
        <h3 class="h3-small report-card-title">GSTR-3B Table 3.1(a) — Outward taxable supplies summary</h3>
        ${infoTipHtml("Summarizes taxable value, IGST, CGST, SGST, and total tax liability to help prepare monthly/quarterly <strong>GSTR-3B Table 3.1(a)</strong> filings.", { label: "About GSTR-3B summary" })}
      </div>
      ${(() => {
        const g3 = buildGstr3bSummary(filtered);
        return `<div class="gstr3b-grid">
          <div class="aging-bucket"><span class="aging-bucket-label">Taxable Value</span><strong class="aging-bucket-amount">${escapeHtml(fmtInr(g3.taxableValue))}</strong><span class="muted small">${g3.invoiceCount} inv (${g3.intraCount} intra · ${g3.interCount} inter)</span></div>
          <div class="aging-bucket"><span class="aging-bucket-label">Integrated Tax (IGST)</span><strong class="aging-bucket-amount">${escapeHtml(fmtInr(g3.igst))}</strong></div>
          <div class="aging-bucket"><span class="aging-bucket-label">Central Tax (CGST)</span><strong class="aging-bucket-amount">${escapeHtml(fmtInr(g3.cgst))}</strong></div>
          <div class="aging-bucket"><span class="aging-bucket-label">State/UT Tax (SGST)</span><strong class="aging-bucket-amount">${escapeHtml(fmtInr(g3.sgst))}</strong></div>
          <div class="aging-bucket gstr3b-bucket--total"><span class="aging-bucket-label">Total Tax Liability</span><strong class="aging-bucket-amount">${escapeHtml(fmtInr(g3.totalTaxLiability))}</strong></div>
        </div>`;
      })()}
    </div>

    <div class="card report-aging-card">
      <div class="report-card-head">
        <h3 class="h3-small report-card-title">Receivables aging (active unpaid &amp; partial invoices)</h3>
        ${infoTipHtml("Groups unpaid and partially paid invoice balances by age (<strong>0–30, 31–60, 61–90, 90+ days</strong>) measured from invoice date to today.", { label: "About Receivables aging" })}
      </div>
      <div class="aging-grid">
        ${computeReceivablesAging(filtered)
          .buckets.map(
            (b) => `<div class="aging-bucket${b.key === "90_plus" && b.amount > 0 ? " aging-bucket--warn" : ""}">
              <span class="aging-bucket-label">${escapeHtml(b.label)}</span>
              <strong class="aging-bucket-amount">${escapeHtml(fmtInr(b.amount))}</strong>
              <span class="aging-bucket-count muted small">${b.count} invoice${b.count === 1 ? "" : "s"}</span>
            </div>`
          )
          .join("")}
      </div>
    </div>

    <div class="report-tables-grid">
      <div class="card report-table-card">
        <div class="report-card-head">
          <h3 class="h3-small report-card-title">Recent invoices (period)</h3>
          ${infoTipHtml("Shows the latest 15 invoices matching your filters. Use <strong>Export ▾ → Report CSV</strong> for the complete list.", { label: "About Recent invoices" })}
        </div>
        <div class="table-wrap">
          <table class="report-table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Date</th>
                <th>Customer</th>
                <th class="num">Total</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${a.topInvoiceRows
                .slice(0, 15)
                .map(
                  (r) => `<tr>
                <td>${escapeHtml(r.invoiceNumber || r.id || "—")}</td>
                <td>${escapeHtml(formatInvoiceDate(r.date))}</td>
                <td>${escapeHtml((r.customerName || "").trim() || "—")}</td>
                <td class="num">${escapeHtml(fmtInr(r.total))}</td>
                <td>${escapeHtml(String(r.paymentStatus || "—"))}</td>
              </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
      <div class="card report-table-card">
        <div class="report-card-head">
          <h3 class="h3-small report-card-title">Summary by bucket (${bucketModeLabelEsc})</h3>
          ${infoTipHtml("Exact tabular totals matching each bar or point in the <strong>Revenue trend</strong> chart above.", { label: "About Summary by bucket" })}
        </div>
        <div class="table-wrap">
          <table class="report-table">
            <thead>
              <tr>
                <th>Period</th>
                <th class="num">Billed (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${a.series.labels
                .map(
                  (lab, i) => `<tr>
                <td>${escapeHtml(lab)}</td>
                <td class="num">${escapeHtml(fmtInr(a.series.revenue[i] ?? 0))}</td>
              </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    </div>`
    }
  `;

  if (empty) {
    lastExportState = {
      settings,
      periodLabel,
      range,
      accountPeriodFilter: accountPeriod || "",
      analytics: a,
      filteredRows: filtered,
      dueOnInvoices,
      empty: true,
    };
    return;
  }

  await new Promise((r) => requestAnimationFrame(r));

  const Chart = getChartCtor();
  if (!Chart) {
    const warn = document.createElement("p");
    warn.className = "muted small report-chart-missing";
    warn.textContent =
      "Charts could not load (Chart.js missing). Tables and KPIs above are still valid — refresh the page or check your network.";
    root.appendChild(warn);
    lastExportState = {
      settings,
      periodLabel,
      range,
      accountPeriodFilter: accountPeriod || "",
      analytics: a,
      filteredRows: filtered,
      dueOnInvoices,
      empty: false,
      chartsByKey: {},
    };
    return;
  }

  const trendType = a.series.bucketMode === "day" ? "line" : "bar";
  const cTrend = document.getElementById("report-canvas-trend");
  const cPay = document.getElementById("report-canvas-pay-count");
  const cTax = document.getElementById("report-canvas-tax");
  const cCust = document.getElementById("report-canvas-customers");
  const cMeth = document.getElementById("report-canvas-methods");

  const isDarkChart = document.documentElement.getAttribute("data-theme") === "dark";
  const chartTitleColor = isDarkChart ? "#e6efeb" : "#1c1f1e";
  const chartTickColor = isDarkChart ? "#a8b8b1" : "#5c6562";
  const chartGridColor = isDarkChart ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const rLegend = { labels: { color: chartTitleColor } };
  const rAxisX = { ticks: { color: chartTickColor }, grid: { color: chartGridColor } };
  const rAxisY = { ticks: { color: chartTickColor }, grid: { color: chartGridColor }, beginAtZero: true };
  try {
  if (cTrend && Chart && a.series.labels.length > 0) {
    const ch =
      trendType === "line"
        ? new Chart(cTrend, {
            type: "line",
            data: {
              labels: a.series.labels,
              datasets: [
                {
                  label: "Billed (₹)",
                  data: a.series.revenue,
                  borderColor: PALETTE[1],
                  backgroundColor: "rgba(45, 138, 110, 0.14)",
                  fill: true,
                  tension: 0.25,
                },
              ],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                title: { display: false, text: "Revenue trend", color: chartTitleColor, font: { size: 13 } },
                legend: { display: false },
              },
              scales: { x: rAxisX, y: rAxisY },
            },
          })
        : new Chart(cTrend, {
            type: "bar",
            data: {
              labels: a.series.labels,
              datasets: [
                {
                  label: "Billed (₹)",
                  data: a.series.revenue,
                  backgroundColor: PALETTE[0],
                  borderRadius: 4,
                },
              ],
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                title: { display: false, text: "Revenue trend", color: chartTitleColor, font: { size: 13 } },
                legend: { display: false },
              },
              scales: { x: rAxisX, y: rAxisY },
            },
          });
    chartInstances.push(ch);
    chartsByKey.trend = ch;
  }

  if (cPay && Chart) {
    const pc = a.paymentCount;
    const ch = new Chart(cPay, {
      type: "doughnut",
      data: {
        labels: ["Paid", "Unpaid", "Partial"],
        datasets: [
          {
            data: [pc.paid, pc.unpaid, pc.partial],
            backgroundColor: [PALETTE[0], PALETTE[5], PALETTE[4]],
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          title: { display: false, text: "Invoices by status", color: chartTitleColor, font: { size: 13 } },
          legend: { position: "bottom", ...rLegend },
        },
      },
    });
    chartInstances.push(ch);
    chartsByKey.payCount = ch;
  }

  if (cTax && Chart) {
    const pieT = filterGstPieSlicesReport(a.taxSplit);
    const ch = new Chart(cTax, {
      type: "pie",
      data: {
        labels: pieT.labels,
        datasets: [
          {
            data: pieT.data,
            backgroundColor: pieT.colors,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          title: { display: false, text: "GST split", color: chartTitleColor, font: { size: 13 } },
          legend: { position: "bottom", ...rLegend },
        },
      },
    });
    chartInstances.push(ch);
    chartsByKey.tax = ch;
  }

  if (cCust && Chart && a.topCustomers.length > 0) {
    const top = a.topCustomers.slice(0, 10);
    const ch = new Chart(cCust, {
      type: "bar",
      data: {
        labels: top.map((r) => {
          const nm = String(r.name ?? "").trim() || "—";
          return nm.length > 32 ? `${nm.slice(0, 30)}…` : nm;
        }),
        datasets: [
          {
            label: "Billed (₹)",
            data: top.map((r) => r.total),
            backgroundColor: PALETTE[2],
            borderRadius: 4,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          title: { display: false, text: "Top customers", color: chartTitleColor, font: { size: 13 } },
          legend: { display: false },
        },
        scales: { x: { ticks: { color: chartTickColor }, grid: { color: chartGridColor }, beginAtZero: true }, y: { ticks: { color: chartTickColor }, grid: { display: false } } },
      },
    });
    chartInstances.push(ch);
    chartsByKey.customers = ch;
  }

  if (cMeth && Chart && a.paymentMethods.length > 0) {
    const pm = a.paymentMethods;
    const ch = new Chart(cMeth, {
      type: "bar",
      data: {
        labels: pm.map(([k]) => paymentMethodLabel(k)),
        datasets: [
          {
            label: "Invoices",
            data: pm.map(([, v]) => v),
            backgroundColor: PALETTE[1],
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          title: { display: false, text: "Payment methods", color: chartTitleColor, font: { size: 13 } },
          legend: { display: false },
        },
        scales: { x: rAxisX, y: rAxisY },
      },
    });
    chartInstances.push(ch);
    chartsByKey.methods = ch;
  }
  } catch (chartEx) {
    console.error("[reports charts]", chartEx);
    showToast("Some charts could not be drawn. Tables and KPIs are still shown.", { type: "info" });
  }

  await new Promise((r) => requestAnimationFrame(r));

  lastExportState = {
    settings,
    periodLabel,
    range,
    accountPeriodFilter: accountPeriod || "",
    analytics: a,
    filteredRows: filtered,
    dueOnInvoices,
    empty: false,
    chartsByKey,
  };
}

function fmtPdfInr(n) {
  const x = Number(n) || 0;
  return `INR ${x.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Standard PDF fonts only support WinAnsi; Unicode arrows/dots break spacing in viewers.
 */
function pdfAscii(s) {
  return String(s ?? "")
    .replace(/\u2192/g, " to ")
    .replace(/\u00b7/g, " | ")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00a0/g, " ");
}

function truncatePdfCell(s, maxChars) {
  const t = pdfAscii(String(s ?? "").trim());
  if (t.length <= maxChars) return t;
  return `${t.slice(0, Math.max(0, maxChars - 3))}...`;
}

/** jsPDF UMD sets `window.jspdf.jsPDF` (vendored in js/vendor). */
function getJsPDFConstructor() {
  const w = typeof globalThis !== "undefined" ? globalThis : window;
  const pkg = w.jspdf;
  if (pkg && typeof pkg.jsPDF === "function") return pkg.jsPDF;
  if (typeof w.jsPDF === "function") return w.jsPDF;
  return null;
}

/**
 * Report PDF: jsPDF vector text, ASCII-safe strings, sectioned layout, table columns, footers.
 */
function downloadReportPdf() {
  if (!lastExportState) {
    showToast("Generate a report first.", { type: "info" });
    return;
  }
  const JsPDF = getJsPDFConstructor();
  if (!JsPDF) {
    showToast("PDF library not loaded. Hard-refresh the page (Ctrl+Shift+R) or check that js/vendor/jspdf.umd.min.js is deployed.", {
      type: "error",
    });
    return;
  }

  const state = lastExportState;
  const k = state.analytics?.kpis;
  const a = state.analytics;
  if (!k || !a) {
    showToast("Generate a report first.", { type: "info" });
    return;
  }

  try {
    const doc = new JsPDF({ unit: "mm", format: "a4", compress: true });
    const margin = 14;
    const footerH = 8;
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const innerRight = pageW - margin;
    const maxW = pageW - margin * 2;
    const contentBottom = pageH - margin - footerH;
    let y = margin;

    const business = pdfAscii((state.settings.sellerName || "").trim() || "Your business");
    const gstin = pdfAscii((state.settings.sellerGstin || "").trim());
    const genStr = pdfAscii(
      new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
    );
    const r0 = state.range.start;
    const r1 = state.range.end;
    const periodTitle = pdfAscii(state.periodLabel);
    const dateRangeLine = `${localYmd(r0)} to ${localYmd(r1)}`;

    const colInv = margin;
    const colDate = 44;
    const colCust = 66;
    /** Amount is right-aligned to this x; status column starts after. */
    const colAmtRight = 150;
    const colStat = 154;

    const drawHLine = (y1) => {
      doc.setDrawColor(210, 216, 213);
      doc.setLineWidth(0.35);
      doc.line(margin, y1, innerRight, y1);
    };

    const ensureRoom = (needMm) => {
      if (y + needMm <= contentBottom) return;
      doc.addPage();
      y = margin;
    };

    const writeTitle = (text, size, style) => {
      doc.setFont("helvetica", style);
      doc.setFontSize(size);
      doc.setTextColor(15, 47, 42);
      for (const ln of doc.splitTextToSize(text, maxW)) {
        ensureRoom(6);
        doc.text(ln, margin, y);
        y += size * 0.45;
      }
      doc.setTextColor(0, 0, 0);
    };

    const writeBody = (text, size, color) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(size);
      if (color) doc.setTextColor(color[0], color[1], color[2]);
      for (const ln of doc.splitTextToSize(text, maxW)) {
        ensureRoom(5);
        doc.text(ln, margin, y);
        y += size * 0.42;
      }
      doc.setTextColor(0, 0, 0);
    };

    const sectionRule = () => {
      y += 2;
      drawHLine(y);
      y += 4;
    };

    const drawKv = (label, value) => {
      ensureRoom(5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(label, margin, y);
      doc.text(String(value), innerRight, y, { align: "right" });
      y += 4.5;
    };

    /* --- Cover / header --- */
    writeTitle(business, 16, "bold");
    y += 2;
    drawHLine(y);
    y += 5;

    if (gstin) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      ensureRoom(5);
      doc.text(`GSTIN: ${gstin}`, margin, y);
      y += 5;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    ensureRoom(5);
    doc.text("Reporting period", margin, y);
    y += 4;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    ensureRoom(5);
    doc.text(periodTitle, margin, y);
    y += 4;
    ensureRoom(5);
    doc.text(dateRangeLine, margin, y);
    y += 5;

    if (state.accountPeriodFilter) {
      ensureRoom(5);
      doc.text(`Account period (India FY): ${pdfAscii(state.accountPeriodFilter)}`, margin, y);
      y += 5;
    }

    doc.setTextColor(75, 82, 78);
    doc.setFontSize(8.5);
    ensureRoom(4);
    doc.text(`Generated: ${genStr}`, margin, y);
    doc.setTextColor(0, 0, 0);
    y += 6;

    sectionRule();

    /* --- Summary (aligned label / value) --- */
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(26, 95, 74);
    ensureRoom(6);
    doc.text("Summary", margin, y);
    doc.setTextColor(0, 0, 0);
    y += 6;

    drawKv("Invoices in period", k.invoiceCount);
    drawKv("Total billed", fmtPdfInr(k.totalBilled));
    drawKv("Collected on invoice", fmtPdfInr(k.totalCollected));
    drawKv("Due (filtered invoices)", fmtPdfInr(state.dueOnInvoices));
    drawKv("Average ticket", fmtPdfInr(k.avgInvoice));
    drawKv("GST (total)", fmtPdfInr(k.taxTotal));
    drawKv("Customer outstanding (ledger)", fmtPdfInr(k.outstanding));
    drawKv("Rows in CSV export (same filters)", state.filteredRows?.length ?? 0);

    y += 4;
    sectionRule();

    /* --- Embedded Chart.js PNGs (light ink for white-paper PDF) --- */
    const chartEntries = [
      ["trend", "Revenue trend", true],
      ["payCount", "Invoices by status", false],
      ["tax", "GST split", false],
      ["customers", "Top customers", true],
      ["methods", "Payment methods", true],
    ];
    const captures = [];
    const chartsMap = state.chartsByKey || {};
    const isDarkNow = document.documentElement.getAttribute("data-theme") === "dark";
    for (const [key, label, isWide] of chartEntries) {
      const ch = chartsMap[key];
      if (!ch || typeof ch.toBase64Image !== "function") continue;
      let prevTitleColor = null;
      let prevLegendColor = null;
      const prevScales = [];
      try {
        if (isDarkNow && ch.options) {
          if (ch.options.plugins?.title) {
            prevTitleColor = ch.options.plugins.title.color;
            ch.options.plugins.title.color = "#1c1f1e";
          }
          if (ch.options.plugins?.legend?.labels) {
            prevLegendColor = ch.options.plugins.legend.labels.color;
            ch.options.plugins.legend.labels.color = "#1c1f1e";
          }
          if (ch.options.scales) {
            Object.values(ch.options.scales).forEach((ax) => {
              prevScales.push([ax, ax?.ticks?.color, ax?.grid?.color]);
              if (ax?.ticks) ax.ticks.color = "#4b5563";
              if (ax?.grid && ax.grid.display !== false) ax.grid.color = "rgba(0,0,0,0.08)";
            });
          }
          ch.update("none");
        }
        const imgData = ch.toBase64Image("image/png", 1);
        const wPx = ch.canvas?.width || 600;
        const hPx = ch.canvas?.height || 300;
        captures.push({ label, isWide, imgData, ratio: hPx / Math.max(1, wPx) });
      } catch (_) {
        /* skip chart if canvas tainted/destroyed */
      } finally {
        if (isDarkNow && ch.options) {
          if (prevTitleColor !== null && ch.options.plugins?.title) {
            ch.options.plugins.title.color = prevTitleColor;
          }
          if (prevLegendColor !== null && ch.options.plugins?.legend?.labels) {
            ch.options.plugins.legend.labels.color = prevLegendColor;
          }
          prevScales.forEach(([ax, tc, gc]) => {
            if (ax?.ticks && tc !== undefined) ax.ticks.color = tc;
            if (ax?.grid && gc !== undefined) ax.grid.color = gc;
          });
          try {
            ch.update("none");
          } catch (_) {}
        }
      }
    }

    if (captures.length) {
      ensureRoom(75);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(26, 95, 74);
      doc.text("Charts & visual breakdown", margin, y);
      doc.setTextColor(0, 0, 0);
      y += 6;

      let pendingHalf = null;
      const flushHalf = (item, x, wMm) => {
        const hMm = Math.min(62, Math.max(38, wMm * item.ratio));
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(31, 41, 37);
        doc.text(item.label, x + 1, y + 3);
        doc.setTextColor(0, 0, 0);
        doc.setDrawColor(225, 232, 229);
        doc.setLineWidth(0.25);
        doc.roundedRect(x, y + 4.5, wMm, hMm + 2, 1.5, 1.5);
        doc.addImage(item.imgData, "PNG", x + 1, y + 5.5, wMm - 2, hMm);
        return hMm + 9.5;
      };

      for (const cap of captures) {
        if (cap.isWide) {
          if (pendingHalf) {
            const hUsed = flushHalf(pendingHalf, margin, (maxW - 6) / 2);
            y += hUsed;
            pendingHalf = null;
          }
          const hMm = Math.min(72, Math.max(40, maxW * cap.ratio));
          ensureRoom(hMm + 8);
          y += flushHalf(cap, margin, maxW);
        } else {
          if (!pendingHalf) {
            pendingHalf = cap;
          } else {
            const halfW = (maxW - 6) / 2;
            const h1 = Math.min(62, Math.max(38, halfW * pendingHalf.ratio));
            const h2 = Math.min(62, Math.max(38, halfW * cap.ratio));
            ensureRoom(Math.max(h1, h2) + 8);
            const u1 = flushHalf(pendingHalf, margin, halfW);
            const u2 = flushHalf(cap, margin + halfW + 6, halfW);
            y += Math.max(u1, u2);
            pendingHalf = null;
          }
        }
      }
      if (pendingHalf) {
        const halfW = (maxW - 6) / 2;
        ensureRoom(68);
        y += flushHalf(pendingHalf, margin, halfW);
      }
      y += 2;
      sectionRule();
    }

    /* --- Invoice table --- */
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(26, 95, 74);
    ensureRoom(6);
    doc.text(state.empty ? "Invoices" : "Recent invoices (sample)", margin, y);
    doc.setTextColor(0, 0, 0);
    y += 7;

    const drawInvoiceHeader = () => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(55, 65, 62);
      doc.text("Invoice", colInv, y);
      doc.text("Date", colDate, y);
      doc.text("Customer", colCust, y);
      doc.text("Amount (INR)", colAmtRight, y, { align: "right" });
      doc.text("Status", colStat, y);
      doc.setTextColor(0, 0, 0);
      y += 3;
      doc.setDrawColor(200, 206, 203);
      doc.setLineWidth(0.25);
      doc.line(margin, y, innerRight, y);
      y += 4;
      doc.setFont("helvetica", "normal");
    };

    if (state.empty) {
      writeBody("No invoices match these filters for the selected period.", 9, [90, 95, 93]);
    } else {
      ensureRoom(14);
      drawInvoiceHeader();
      for (const r of a.topInvoiceRows.slice(0, 20)) {
        if (y + 6 > contentBottom) {
          doc.addPage();
          y = margin;
          drawInvoiceHeader();
        }
        const inv = truncatePdfCell(r.invoiceNumber || r.id || "—", 14);
        const dt = truncatePdfCell(formatInvoiceDate(r.date), 12);
        const cust = truncatePdfCell((r.customerName || "").trim() || "—", 28);
        const amt = fmtPdfInr(Number(r.total) || 0);
        const st = truncatePdfCell(String(r.paymentStatus || "—"), 12);

        doc.setFontSize(8);
        doc.text(inv, colInv, y);
        doc.text(dt, colDate, y);
        doc.text(cust, colCust, y);
        doc.text(amt, colAmtRight, y, { align: "right" });
        doc.text(st, colStat, y);
        y += 5;
      }
    }

    /* --- Footers on every page --- */
    const totalPages = doc.internal.getNumberOfPages();
    const footerBrand = (state.settings.sellerName || "").trim()
      ? `Easy Billing - ${business}`
      : "Easy Billing";
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(120, 128, 124);
      doc.text(
        `${footerBrand} - Sales report  |  Page ${p} of ${totalPages}`,
        pageW / 2,
        pageH - 5,
        { align: "center" }
      );
      doc.setTextColor(0, 0, 0);
    }

    const fn = `report-${localYmd(state.range.start)}--${localYmd(state.range.end)}.pdf`;
    doc.save(fn);
    showToast("PDF downloaded.", { type: "success" });
  } catch (pdfEx) {
    console.error("[downloadReportPdf]", pdfEx);
    showToast(pdfEx?.message || "PDF export failed.", { type: "error" });
  }
}

function downloadReportCsv() {
  if (!lastExportState || !lastExportState.filteredRows?.length) {
    showToast("No rows to export. Adjust filters or generate again.", { type: "info" });
    return;
  }
  const rows = lastExportState.filteredRows;
  const headers = [
    "Invoice number",
    "Account period (India FY)",
    "Date",
    "Customer",
    "Total (INR)",
    "Paid (INR)",
    "Due (INR)",
    "Status",
    "Payment method",
    "CGST",
    "SGST",
    "IGST",
  ];
  const lines = [headers.map(csvEscape).join(",")];
  for (const r of rows) {
    const total = round2(Number(r.total) || 0);
    const paid = round2(Number(r.amountPaidOnInvoice) || 0);
    const due = round2(total - paid);
    const fyCell = String(r.accountPeriodLabel || accountPeriodLabelForInvoice(r) || "").trim();
    const line = [
      r.invoiceNumber || r.id || "",
      fyCell,
      formatInvoiceDate(r.date),
      (r.customerName || "").trim(),
      String(total),
      String(paid),
      String(due),
      String(r.paymentStatus || ""),
      paymentMethodLabel(r.paymentMethod),
      String(round2(Number(r.cgst) || 0)),
      String(round2(Number(r.sgst) || 0)),
      String(round2(Number(r.igst) || 0)),
    ].map(csvEscape);
    lines.push(line.join(","));
  }
  const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  const fn = `report-${localYmd(lastExportState.range.start)}--${localYmd(lastExportState.range.end)}.csv`;
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = fn;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("CSV downloaded.", { type: "success" });
}

/**
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} uid
 */
export async function mountReports(db, uid) {
  const root = document.getElementById("reports-root");
  if (!root) return;

  destroyReportCharts();
  root.innerHTML = `<p class="muted report-loading-msg">Loading invoice data…</p>`;

  let invoices;
  let customers;
  let settings;
  try {
    [invoices, customers, settings] = await Promise.all([
      listInvoicesForUser(db, uid),
      listCustomers(db, uid),
      loadUserSettings(uid),
    ]);
  } catch (ex) {
    const msg =
      ex && ex.code === "permission-denied"
        ? "Could not load data. Check Firestore rules."
        : ex?.message
          ? String(ex.message)
          : "Could not load reports.";
    root.innerHTML = `<div class="card report-error"><p class="muted">${escapeHtml(msg)}</p></div>`;
    console.error("[mountReports]", ex);
    return;
  }

  cacheInvoices = invoices;
  cacheCustomers = customers;
  cacheSettings = settings;
  lastMountDb = db;
  lastMountUid = uid;

  populateCustomerSelect(customers);
  populateReportAccountPeriodSelect();
  wireFiltersOnce();

  const today = new Date();
  const fromEl = document.getElementById("report-from");
  const toEl = document.getElementById("report-to");
  if (fromEl && !fromEl.value) fromEl.value = localYmd(today);
  if (toEl && !toEl.value) toEl.value = localYmd(today);

  try {
    await renderReportBody(invoices, customers, settings);
  } catch (ex) {
    console.error("[mountReports] renderReportBody", ex);
    root.innerHTML = `<div class="card report-error"><p class="muted">${escapeHtml(
      ex?.message || "Could not build this report."
    )}</p><p class="small muted">Try another date range or refresh the page.</p></div>`;
    showToast("Could not render report.", { type: "error" });
  }
}

function downloadGstr1(format) {
  if (!lastExportState || !lastExportState.filteredRows?.length) {
    showToast("Generate a report with invoices first.", { type: "error" });
    return;
  }
  const s = lastExportState.range.start;
  const fp = `${String(s.getMonth() + 1).padStart(2, "0")}${s.getFullYear()}`;
  const gstr1 = buildGstr1Payload({
    invoices: lastExportState.filteredRows,
    sellerGstin: cacheSettings?.sellerGstin || "",
    filingPeriod: fp,
  });
  const suffix = `${localYmd(lastExportState.range.start)}--${localYmd(lastExportState.range.end)}`;
  const isJson = format === "json";
  const content = isJson ? JSON.stringify(gstr1, null, 2) : gstr1ToCsv(gstr1);
  const mime = isJson ? "application/json;charset=utf-8" : "text/csv;charset=utf-8";
  const ext = isJson ? "json" : "csv";
  const blob = new Blob([content], { type: mime });
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `gstr1-${suffix}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(
    `GSTR-1 ${ext.toUpperCase()} exported (${gstr1.summary.invoiceCount} inv, tax ₹${gstr1.summary.totalTax.toFixed(2)}).`,
    { type: "success" }
  );
}

function downloadTallyXml() {
  if (!lastExportState || !lastExportState.filteredRows?.length) {
    showToast("Generate a report with invoices first.", { type: "error" });
    return;
  }
  const xml = buildTallyXmlExport({
    invoices: lastExportState.filteredRows,
    companyName: cacheSettings?.sellerName || "Easy Billing",
  });
  const suffix = `${localYmd(lastExportState.range.start)}--${localYmd(lastExportState.range.end)}`;
  const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `tally-sales-vouchers-${suffix}.xml`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Tally XML exported (${lastExportState.filteredRows.filter((r) => !r.isDeleted).length} vouchers).`, {
    type: "success",
  });
}

async function downloadPartyLedgerCsv() {
  if (!lastMountDb || !lastMountUid) {
    showToast("Generate a report first.", { type: "error" });
    return;
  }
  const custId = String(document.getElementById("report-customer")?.value || "").trim();
  if (!custId) {
    showToast("Select a specific customer in Filters above to export their party ledger.", { type: "info" });
    return;
  }
  const customer = (cacheCustomers || []).find((c) => c.id === custId) || { id: custId, name: custId };
  const custInvoices = (cacheInvoices || []).filter((inv) => (inv.customerId || "") === custId);
  let transactions = [];
  try {
    transactions = await listMoneyTransactionsForCustomer(lastMountDb, lastMountUid, custId);
  } catch (ex) {
    console.warn("[ledger tx fallback]", ex);
  }
  const ledger = buildPartyLedgerRows({ customer, invoices: custInvoices, transactions });
  const csv = partyLedgerToCsv({ customerName: customer.name || custId, rows: ledger.rows });
  const safeName = String(customer.name || custId).replace(/[^a-zA-Z0-9-_]+/g, "_").slice(0, 40);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `party-ledger-${safeName}-${localYmd(new Date())}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Party ledger exported (${ledger.rows.length} entries, closing ₹${ledger.closingBalance.toFixed(2)}).`, { type: "success" });
}

async function downloadFullBackupJson() {
  if (!lastMountDb || !lastMountUid) {
    showToast("Generate a report first.", { type: "error" });
    return;
  }
  const db = lastMountDb;
  const uid = lastMountUid;
  try {
    const [deletedInvoices, quickOrders, items] = await Promise.all([
      listDeletedInvoicesForUser(db, uid).catch(() => []),
      listOpenQuickOrders(db, uid).catch(() => []),
      listItems(db, uid).catch(() => []),
    ]);
    const payload = {
      exportedAt: new Date().toISOString(),
      app: "Easy Billing",
      settings: cacheSettings || {},
      customers: cacheCustomers || [],
      invoices: cacheInvoices || [],
      deletedInvoices,
      quickOrders,
      items,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `easybilling-backup-${localYmd(new Date())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(
      `Backup downloaded (${payload.invoices.length} invoices, ${payload.customers.length} customers, ${payload.items.length} items).`,
      { type: "success" }
    );
  } catch (ex) {
    console.error("[backup]", ex);
    showToast(ex?.message || "Could not create backup.", { type: "error" });
  }
}

export function clearReportsCaches() {
  destroyReportCharts();
  cacheInvoices = null;
  cacheCustomers = null;
  cacheSettings = null;
  lastMountDb = null;
  lastMountUid = null;
  lastExportState = null;
}

export function teardownReports() {
  destroyReportCharts();
  lastExportState = null;
  const root = document.getElementById("reports-root");
  if (root) root.innerHTML = "";
  const exp = document.getElementById("report-export-root");
  if (exp) {
    exp.innerHTML = "";
    exp.classList.remove("report-export-root--active");
  }
}

if (typeof window !== "undefined" && !window.__ebReportsThemeBound) {
  window.__ebReportsThemeBound = true;
  window.addEventListener("eb-theme-change", () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const text = isDark ? "#e6efeb" : "#1c1f1e";
    const tick = isDark ? "#a8b8b1" : "#5c6562";
    const grid = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
    chartInstances.forEach((ch) => {
      if (!ch || !ch.options) return;
      const p = ch.options.plugins;
      if (p?.title) p.title.color = text;
      if (p?.legend?.labels) p.legend.labels.color = text;
      const sc = ch.options.scales;
      if (sc) {
        Object.values(sc).forEach((ax) => {
          if (ax?.ticks) ax.ticks.color = tick;
          if (ax?.grid && ax.grid.display !== false) ax.grid.color = grid;
        });
      }
      try {
        ch.update("none");
      } catch (_) {}
    });
  });
}
