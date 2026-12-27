import test from "node:test";
import assert from "node:assert/strict";
import {
  computeReceivablesAging,
  buildPartyLedgerRows,
  partyLedgerToCsv,
} from "../js/aging-and-ledger.js";

test("computeReceivablesAging buckets unpaid/partial invoices accurately", () => {
  const asOf = new Date(2026, 11, 27); // 2026-12-27
  const invoices = [
    { id: "1", invoiceNumber: "1", date: "2026-12-20", total: 1000, amountPaidOnInvoice: 400 }, // 7d -> due 600
    { id: "2", invoiceNumber: "2", date: "2026-11-12", total: 2000, amountPaidOnInvoice: 0 }, // 45d -> due 2000
    { id: "3", invoiceNumber: "3", date: "2026-10-13", total: 3000, amountPaidOnInvoice: 1000 }, // 75d -> due 2000
    { id: "4", invoiceNumber: "4", date: "2026-08-29", total: 5000, amountPaidOnInvoice: 0 }, // 120d -> due 5000
    { id: "5", invoiceNumber: "5", date: "2026-08-01", total: 900, amountPaidOnInvoice: 900 }, // paid
    { id: "6", invoiceNumber: "6", date: "2026-08-01", total: 900, amountPaidOnInvoice: 0, isDeleted: true }, // deleted
  ];
  const res = computeReceivablesAging(invoices, asOf);
  assert.equal(res.totalOverdue, 9600);
  assert.equal(res.buckets[0].amount, 600);
  assert.equal(res.buckets[1].amount, 2000);
  assert.equal(res.buckets[2].amount, 2000);
  assert.equal(res.buckets[3].amount, 5000);
  assert.equal(res.overdueInvoices[0].id, "4");
});

test("buildPartyLedgerRows computes opening, Dr/Cr, and closing running balance", () => {
  const res = buildPartyLedgerRows({
    customer: { outstandingBalance: 1700 },
    invoices: [
      { id: "i1", invoiceNumber: "1/26-27", date: "2026-05-01", total: 2000, amountPaidOnInvoice: 800, paymentStatus: "partial" },
    ],
    transactions: [
      { id: "p1", type: "PAYMENT_STANDALONE", amount: 800, paymentMethod: "upi", amountReceivedDate: "2026-05-05", ledgerStatus: "active" },
      { id: "p2", type: "PAYMENT_STANDALONE", amount: 500, ledgerStatus: "revoked" },
    ],
  });
  assert.equal(res.openingBalance, 500);
  assert.equal(res.totalDebit, 2000);
  assert.equal(res.totalCredit, 800);
  assert.equal(res.closingBalance, 1700);
  assert.equal(res.rows.length, 3); // opening + inv + payment
});

test("partyLedgerToCsv includes UTF-8 BOM and neutralizes formula injection", () => {
  const csv = partyLedgerToCsv({
    customerName: "=SUM(A1:A2)",
    rows: [{ date: "2026-05-01", ref: "1/26-27", description: "GST Invoice", debit: 100, credit: 0, runningBalance: 100 }],
  });
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("'=SUM(A1:A2)"));
});
