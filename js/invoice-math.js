/**
 * Pure invoice tax / rounding helpers (no Firebase). Used by invoices.js and tests.
 */

/**
 * Round to nearest whole rupee: fractional part &lt; 0.5 → floor, ≥ 0.5 → ceil.
 */
export function roundOffRupee(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  const a = Math.abs(x);
  const intPart = Math.floor(a);
  const frac = a - intPart;
  const rounded = frac < 0.5 ? intPart : intPart + 1;
  return x < 0 ? -rounded : rounded;
}

export function round2(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  const sign = x < 0 ? -1 : 1;
  const scaled = Math.abs(x) * 100;
  return (sign * Math.round(scaled + 1e-8)) / 100;
}

/**
 * Formats a GST Rule 46(b)-compliant invoice number (max 16 chars, only A-Z, 0-9, `/`, `-`).
 * Falls back to shortened FY (`26-27`) or trimmed prefix if needed to stay within 16 characters.
 */
export function formatRule46InvoiceNumber({ prefix = "", seq = 1, periodLabel = "" } = {}) {
  const n = Number(seq);
  const serial = Number.isFinite(n) && n >= 1 ? String(Math.floor(n)) : "1";
  const cleanPrefix = String(prefix || "")
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 6);
  const fullPeriod = String(periodLabel || "").trim();
  const shortPeriod = fullPeriod.replace(/^20(\d{2})-20(\d{2})$/, "$1-$2");

  const base = cleanPrefix ? `${cleanPrefix}/${serial}/${fullPeriod}` : `${serial}/${fullPeriod}`;
  if (base.length <= 16) return base;

  const compact = cleanPrefix ? `${cleanPrefix}/${serial}/${shortPeriod}` : `${serial}/${shortPeriod}`;
  if (compact.length <= 16) return compact;

  return `${serial}/${shortPeriod}`.slice(0, 16);
}

/**
 * Computes invoice-level discount safely (clamped 0–100%).
 */
export function applyInvoiceDiscount(grossSubtotal, discountPercent = 0) {
  const gross = round2(Math.max(0, Number(grossSubtotal) || 0));
  const pct = round2(Math.min(100, Math.max(0, Number(discountPercent) || 0)));
  const discountAmount = pct > 0 ? round2(gross * (pct / 100)) : 0;
  const taxableValue = round2(Math.max(0, gross - discountAmount));
  return { grossSubtotal: gross, discountPercent: pct, discountAmount, taxableValue };
}

export function computeTotals(subtotal, cgstPercent, sgstPercent) {
  const s = round2(subtotal);
  const c = Number(cgstPercent) || 0;
  const g = Number(sgstPercent) || 0;
  const cgst = round2(s * (c / 100));
  const sgst = round2(s * (g / 100));
  const rawTotal = round2(s + cgst + sgst);
  const total = roundOffRupee(rawTotal);
  const roundOff = round2(total - rawTotal);
  return {
    subtotal: s,
    cgst,
    sgst,
    igst: 0,
    igstPercent: 0,
    rawTotal,
    roundOff,
    total,
    cgstPercent: c,
    sgstPercent: g,
    supplyType: "intra",
  };
}

/** Inter-state: IGST = subtotal × (CGST% + SGST%) from settings. */
export function computeTotalsInterState(subtotal, cgstPercent, sgstPercent) {
  const s = round2(subtotal);
  const c = Number(cgstPercent) || 0;
  const g = Number(sgstPercent) || 0;
  const igstPct = round2(c + g);
  const igst = round2(s * (igstPct / 100));
  const rawTotal = round2(s + igst);
  const total = roundOffRupee(rawTotal);
  const roundOff = round2(total - rawTotal);
  return {
    subtotal: s,
    cgst: 0,
    sgst: 0,
    igst,
    igstPercent: igstPct,
    rawTotal,
    roundOff,
    total,
    cgstPercent: c,
    sgstPercent: g,
    supplyType: "inter",
  };
}
