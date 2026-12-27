/**
 * Pure receivables aging & customer party ledger statement helpers.
 * No Firebase or DOM dependency — fully unit-testable in Node.
 */
import { round2 } from "./invoice-math.js";

function toDateObj(val) {
  if (!val) return null;
  if (typeof val.toDate === "function") {
    const d = val.toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
  if (typeof val === "string") {
    const m = val.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === "number") {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function fmtIsoYmd(d) {
  if (!d) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function csvSafeCell(v) {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * Buckets unpaid / partial active invoices into 0–30, 31–60, 61–90, and 90+ days.
 * @param {Array<object>} invoices
 * @param {Date} [asOfDate]
 */
export function computeReceivablesAging(invoices, asOfDate = new Date()) {
  const ref = new Date(asOfDate.getFullYear(), asOfDate.getMonth(), asOfDate.getDate());
  const buckets = [
    { key: "0_30", label: "0–30 days", min: 0, max: 30, count: 0, amount: 0 },
    { key: "31_60", label: "31–60 days", min: 31, max: 60, count: 0, amount: 0 },
    { key: "61_90", label: "61–90 days", min: 61, max: 90, count: 0, amount: 0 },
    { key: "90_plus", label: "90+ days", min: 91, max: Infinity, count: 0, amount: 0 },
  ];
  let totalOverdue = 0;
  const overdueInvoices = [];

  for (const inv of invoices || []) {
    if (!inv || inv.isDeleted) continue;
    const total = round2(Number(inv.total) || 0);
    const paid = round2(Number(inv.amountPaidOnInvoice) || 0);
    const due = round2(total - paid);
    if (due <= 0.005) continue;

    const d = toDateObj(inv.date);
    let ageDays = 0;
    if (d) {
      const invMid = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      ageDays = Math.max(0, Math.floor((ref.getTime() - invMid.getTime()) / 86400000));
    }

    const bucket = buckets.find((b) => ageDays >= b.min && ageDays <= b.max) || buckets[0];
    bucket.count += 1;
    bucket.amount = round2(bucket.amount + due);
    totalOverdue = round2(totalOverdue + due);
    overdueInvoices.push({
      id: inv.id || "",
      invoiceNumber: inv.invoiceNumber || inv.id || "",
      customerName: String(inv.customerName || "").trim() || "—",
      date: fmtIsoYmd(d),
      ageDays,
      due,
      bucketKey: bucket.key,
    });
  }

  overdueInvoices.sort((a, b) => b.ageDays - a.ageDays || b.due - a.due);
  return { buckets, totalOverdue, overdueInvoices };
}

/**
 * Builds a chronological Dr/Cr running balance statement for one customer.
 */
export function buildPartyLedgerRows({ customer, invoices = [], transactions = [] } = {}) {
  const events = [];
  for (const inv of invoices || []) {
    if (!inv || inv.isDeleted) continue;
    const d = toDateObj(inv.date) || new Date(0);
    const total = round2(Number(inv.total) || 0);
    const paidOnInv = round2(Number(inv.amountPaidOnInvoice) || 0);
    events.push({
      sortMs: d.getTime(),
      date: fmtIsoYmd(d),
      ref: inv.invoiceNumber || inv.id || "",
      description: `GST Invoice (${inv.paymentStatus || "unpaid"})`,
      debit: total,
      credit: 0,
      order: 1,
    });
    if (paidOnInv > 0 && transactions.length === 0) {
      events.push({
        sortMs: d.getTime(),
        date: fmtIsoYmd(d),
        ref: inv.invoiceNumber || inv.id || "",
        description: `Payment received (${inv.paymentMethod || "recorded"})`,
        debit: 0,
        credit: paidOnInv,
        order: 2,
      });
    }
  }

  for (const tx of transactions || []) {
    if (!tx || tx.ledgerStatus === "revoked") continue;
    if (tx.type !== "PAYMENT_STANDALONE") continue;
    const d = toDateObj(tx.amountReceivedDate || tx.createdAt) || new Date(0);
    const amt = round2(Number(tx.amount) || 0);
    if (amt <= 0) continue;
    events.push({
      sortMs: d.getTime(),
      date: fmtIsoYmd(d),
      ref: tx.id || "",
      description: `Payment received${tx.paymentMethod ? ` (${tx.paymentMethod})` : ""}${tx.note ? ` — ${tx.note}` : ""}`,
      debit: 0,
      credit: amt,
      order: 3,
    });
  }

  events.sort((a, b) => a.sortMs - b.sortMs || a.order - b.order);

  // Derive opening balance as currentBalance - (sum(debits) - sum(credits)) when known
  const sumDr = round2(events.reduce((s, e) => s + e.debit, 0));
  const sumCr = round2(events.reduce((s, e) => s + e.credit, 0));
  const hasClosing = customer && Number.isFinite(Number(customer.outstandingBalance));
  const opening = hasClosing
    ? round2(Number(customer.outstandingBalance) - (sumDr - sumCr))
    : 0;

  const rows = [];
  let running = opening;
  if (Math.abs(opening) > 0.005) {
    rows.push({
      date: "",
      ref: "OPENING",
      description: opening > 0 ? "Opening Balance (Dr)" : "Opening Advance (Cr)",
      debit: opening > 0 ? opening : 0,
      credit: opening < 0 ? Math.abs(opening) : 0,
      runningBalance: running,
    });
  }

  for (const e of events) {
    running = round2(running + e.debit - e.credit);
    rows.push({
      date: e.date,
      ref: e.ref,
      description: e.description,
      debit: e.debit,
      credit: e.credit,
      runningBalance: running,
    });
  }

  return { openingBalance: opening, closingBalance: running, totalDebit: sumDr, totalCredit: sumCr, rows };
}

export function partyLedgerToCsv({ customerName = "", rows = [] } = {}) {
  const lines = [];
  lines.push(["Party", customerName].map(csvSafeCell).join(","));
  lines.push(["Date", "Ref / Invoice", "Particulars", "Debit (INR)", "Credit (INR)", "Running Balance (INR)"].map(csvSafeCell).join(","));
  for (const r of rows) {
    lines.push([
      r.date,
      r.ref,
      r.description,
      r.debit ? r.debit.toFixed(2) : "",
      r.credit ? r.credit.toFixed(2) : "",
      r.runningBalance.toFixed(2),
    ].map(csvSafeCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}`;
}
