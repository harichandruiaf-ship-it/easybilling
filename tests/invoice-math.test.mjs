import test from "node:test";
import assert from "node:assert/strict";
import {
  round2,
  roundOffRupee,
  applyInvoiceDiscount,
  formatRule46InvoiceNumber,
  computeTotals,
  computeTotalsInterState,
} from "../js/invoice-math.js";

test("round2 two decimal places", () => {
  assert.equal(round2(10.456), 10.46);
  assert.equal(round2(10.444), 10.44);
});

test("roundOffRupee: fraction below 0.5 floors", () => {
  assert.equal(roundOffRupee(100.49), 100);
});

test("roundOffRupee: fraction above 0.5 ceils", () => {
  assert.equal(roundOffRupee(100.51), 101);
});

test("roundOffRupee: exactly 0.5 rounds up", () => {
  assert.equal(roundOffRupee(100.5), 101);
});

test("computeTotals intra: CGST + SGST on subtotal", () => {
  const t = computeTotals(1000, 2.5, 2.5);
  assert.equal(t.supplyType, "intra");
  assert.equal(t.subtotal, 1000);
  assert.equal(t.igst, 0);
  assert.equal(t.cgst + t.sgst + t.subtotal, t.total);
});

test("computeTotalsInterState: IGST rate is sum of component percents", () => {
  const t = computeTotalsInterState(1000, 2.5, 2.5);
  assert.equal(t.supplyType, "inter");
  assert.equal(t.igstPercent, 5);
  assert.equal(t.cgst, 0);
  assert.equal(t.sgst, 0);
  assert.equal(t.subtotal + t.igst, t.total);
});

test("round2 is symmetric on negative numbers", () => {
  assert.equal(round2(-1.005), -1.01);
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(Number.NaN), 0);
  assert.equal(round2(Number.POSITIVE_INFINITY), 0);
});

test("computeTotals keeps paise precision and adds roundOff line", () => {
  const t = computeTotals(100.49, 2.5, 2.5);
  assert.equal(t.subtotal, 100.49);
  assert.equal(t.cgst, 2.51);
  assert.equal(t.sgst, 2.51);
  assert.equal(t.rawTotal, 105.51);
  assert.equal(t.total, 106);
  assert.equal(t.roundOff, 0.49);
  assert.equal(round2(t.rawTotal + t.roundOff), t.total);
});

test("computeTotals intra and inter agree on small taxable value (11 @ 5%)", () => {
  const intra = computeTotals(11, 2.5, 2.5);
  const inter = computeTotalsInterState(11, 2.5, 2.5);
  assert.equal(intra.total, 12);
  assert.equal(inter.total, 12);
  assert.equal(round2(intra.rawTotal + intra.roundOff), intra.total);
  assert.equal(round2(inter.rawTotal + inter.roundOff), inter.total);
});

test("computeTotalsInterState avoids float drift in igstPercent", () => {
  const t = computeTotalsInterState(100, 0.1, 0.2);
  assert.equal(t.igstPercent, 0.3);
});

test("applyInvoiceDiscount clamps percent and computes taxable value accurately", () => {
  assert.deepEqual(applyInvoiceDiscount(1000, 0), {
    grossSubtotal: 1000,
    discountPercent: 0,
    discountAmount: 0,
    taxableValue: 1000,
  });
  assert.deepEqual(applyInvoiceDiscount(1000, 10), {
    grossSubtotal: 1000,
    discountPercent: 10,
    discountAmount: 100,
    taxableValue: 900,
  });
  assert.deepEqual(applyInvoiceDiscount(500, 150), {
    grossSubtotal: 500,
    discountPercent: 100,
    discountAmount: 500,
    taxableValue: 0,
  });
  assert.deepEqual(applyInvoiceDiscount(500, -5), {
    grossSubtotal: 500,
    discountPercent: 0,
    discountAmount: 0,
    taxableValue: 500,
  });
});

test("formatRule46InvoiceNumber enforces GST Rule 46(b) 16-char cap and allowed charset", () => {
  assert.equal(formatRule46InvoiceNumber({ prefix: "", seq: 1, periodLabel: "2026-2027" }), "1/2026-2027");
  assert.equal(formatRule46InvoiceNumber({ prefix: "inv!", seq: 42, periodLabel: "2026-2027" }), "INV/42/2026-2027");
  const long = formatRule46InvoiceNumber({ prefix: "SRITEX", seq: 123, periodLabel: "2026-2027" });
  assert.ok(long.length <= 16);
  assert.equal(long, "SRITEX/123/26-27");
  const huge = formatRule46InvoiceNumber({ prefix: "SRITEX", seq: 999999, periodLabel: "2026-2027" });
  assert.ok(huge.length <= 16);
});
