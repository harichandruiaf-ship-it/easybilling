/**
 * Pure Indian GST compliance, UPI payment URI, WhatsApp share, and GSTR-1 export helpers.
 * No Firebase or DOM dependency — fully unit-testable in Node.
 */
import { round2 } from "./invoice-math.js";

export const GST_STATES = Object.freeze([
  { code: "01", name: "Jammu and Kashmir" },
  { code: "02", name: "Himachal Pradesh" },
  { code: "03", name: "Punjab" },
  { code: "04", name: "Chandigarh" },
  { code: "05", name: "Uttarakhand" },
  { code: "06", name: "Haryana" },
  { code: "07", name: "Delhi" },
  { code: "08", name: "Rajasthan" },
  { code: "09", name: "Uttar Pradesh" },
  { code: "10", name: "Bihar" },
  { code: "11", name: "Sikkim" },
  { code: "12", name: "Arunachal Pradesh" },
  { code: "13", name: "Nagaland" },
  { code: "14", name: "Manipur" },
  { code: "15", name: "Mizoram" },
  { code: "16", name: "Tripura" },
  { code: "17", name: "Meghalaya" },
  { code: "18", name: "Assam" },
  { code: "19", name: "West Bengal" },
  { code: "20", name: "Jharkhand" },
  { code: "21", name: "Odisha" },
  { code: "22", name: "Chhattisgarh" },
  { code: "23", name: "Madhya Pradesh" },
  { code: "24", name: "Gujarat" },
  { code: "26", name: "Dadra and Nagar Haveli and Daman and Diu" },
  { code: "27", name: "Maharashtra" },
  { code: "29", name: "Karnataka" },
  { code: "30", name: "Goa" },
  { code: "31", name: "Lakshadweep" },
  { code: "32", name: "Kerala" },
  { code: "33", name: "Tamil Nadu" },
  { code: "34", name: "Puducherry" },
  { code: "35", name: "Andaman and Nicobar Islands" },
  { code: "36", name: "Telangana" },
  { code: "37", name: "Andhra Pradesh" },
  { code: "38", name: "Ladakh" },
]);

const STATE_BY_CODE = new Map(GST_STATES.map((s) => [s.code, s.name]));
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const UPI_VPA_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;

export function isValidGstin(gstin) {
  const s = String(gstin || "").trim().toUpperCase();
  if (!s) return false;
  return GSTIN_REGEX.test(s) && STATE_BY_CODE.has(s.slice(0, 2));
}

export function stateFromGstin(gstin) {
  const s = String(gstin || "").trim().toUpperCase();
  if (s.length < 2) return null;
  const code = s.slice(0, 2);
  const name = STATE_BY_CODE.get(code);
  return name ? { code, name } : null;
}

export function isValidUpiId(upiId) {
  return UPI_VPA_REGEX.test(String(upiId || "").trim());
}

export function normalizeIndianPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return digits;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return "";
}

/**
 * Builds a standards-compliant UPI deep link (`upi://pay?...`).
 * Returns "" if `upiId` is missing or invalid.
 */
export function buildUpiUri({ upiId, payeeName = "", amount = 0, note = "" } = {}) {
  const pa = String(upiId || "").trim();
  if (!isValidUpiId(pa)) return "";
  const params = new URLSearchParams();
  params.set("pa", pa);
  if (String(payeeName || "").trim()) params.set("pn", String(payeeName).trim().slice(0, 60));
  const amt = round2(Number(amount) || 0);
  if (amt > 0) params.set("am", amt.toFixed(2));
  params.set("cu", "INR");
  if (String(note || "").trim()) params.set("tn", String(note).trim().slice(0, 50));
  return `upi://pay?${params.toString()}`;
}

/**
 * Builds a polite WhatsApp share link for an invoice.
 * Explicitly checks `balanceDue` so paid invoices never show "balance due" reminders.
 */
export function buildWhatsAppInvoiceShareUrl({
  phone = "",
  customerName = "",
  businessName = "",
  invoiceNumber = "",
  invoiceDate = "",
  total = 0,
  balanceDue = 0,
  upiId = "",
} = {}) {
  const waPhone = normalizeIndianPhone(phone);
  const tot = round2(Number(total) || 0);
  const due = round2(Math.max(0, Number(balanceDue) || 0));
  const lines = [];
  lines.push(customerName ? `Hello ${String(customerName).trim()},` : "Hello,");
  lines.push(
    `Here are the details for Invoice ${invoiceNumber || ""}${invoiceDate ? ` dated ${invoiceDate}` : ""}${businessName ? ` from ${String(businessName).trim()}` : ""}:`
  );
  lines.push(`• Invoice Total: ₹${tot.toFixed(2)}`);
  if (due > 0.005) {
    lines.push(`• Balance Due: ₹${due.toFixed(2)}`);
    if (isValidUpiId(upiId)) {
      lines.push(`• Pay via UPI: ${String(upiId).trim()}`);
    }
  } else {
    lines.push("• Status: Paid in full. Thank you!");
  }
  lines.push("Please reach out if you need a PDF copy or any assistance.");
  const text = encodeURIComponent(lines.join("\n"));
  return waPhone ? `https://wa.me/${waPhone}?text=${text}` : `https://wa.me/?text=${text}`;
}

function invDateDdMmYyyy(val) {
  if (!val) return "";
  let d = null;
  if (typeof val.toDate === "function") d = val.toDate();
  else if (val instanceof Date) d = val;
  else if (typeof val === "string" || typeof val === "number") d = new Date(val);
  if (!d || Number.isNaN(d.getTime())) return "";
  return `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
}

function posCodeForInvoice(inv) {
  const sc = String(inv.buyerStateCode || "").trim().padStart(2, "0");
  if (STATE_BY_CODE.has(sc)) return sc;
  const fromGstin = stateFromGstin(inv.buyerGstin);
  return fromGstin ? fromGstin.code : "";
}

function csvSafeCell(v) {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * Builds a CA-friendly GSTR-1 JSON payload (B2B, B2CL, B2CS, HSN summary, Doc Issue summary).
 */
export function buildGstr1Payload({ invoices = [], sellerGstin = "", filingPeriod = "" } = {}) {
  const gstinClean = String(sellerGstin || "").trim().toUpperCase();
  const active = (invoices || []).filter((inv) => inv && !inv.isDeleted);

  const b2bByCtin = new Map();
  const b2clByPos = new Map();
  const b2csMap = new Map();
  const hsnMap = new Map();
  let totalTaxable = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  const invNumbers = [];

  for (const inv of active) {
    const invNum = String(inv.invoiceNumber || inv.id || "").trim();
    if (invNum) invNumbers.push(invNum);
    const val = round2(Number(inv.total) || 0);
    const txval = round2(Number(inv.subtotal) || 0);
    const camt = round2(Number(inv.cgst) || 0);
    const samt = round2(Number(inv.sgst) || 0);
    const iamt = round2(Number(inv.igst) || 0);
    const isInter = String(inv.supplyType || "").toLowerCase() === "inter" || iamt > 0;
    const rt = isInter
      ? round2(Number(inv.igstPercent) || (Number(inv.cgstPercent) || 0) + (Number(inv.sgstPercent) || 0))
      : round2((Number(inv.cgstPercent) || 0) + (Number(inv.sgstPercent) || 0));
    const pos = posCodeForInvoice(inv) || stateFromGstin(gstinClean)?.code || "33";
    const buyerGstin = String(inv.buyerGstin || "").trim().toUpperCase();

    totalTaxable = round2(totalTaxable + txval);
    totalCgst = round2(totalCgst + camt);
    totalSgst = round2(totalSgst + samt);
    totalIgst = round2(totalIgst + iamt);

    const itmDet = isInter
      ? { txval, rt, iamt, csamt: 0 }
      : { txval, rt, camt, samt, csamt: 0 };

    if (isValidGstin(buyerGstin)) {
      if (!b2bByCtin.has(buyerGstin)) b2bByCtin.set(buyerGstin, []);
      b2bByCtin.get(buyerGstin).push({
        inum: invNum,
        idt: invDateDdMmYyyy(inv.date),
        val,
        pos,
        rchrg: "N",
        inv_typ: "R",
        itms: [{ num: 1, itm_det: itmDet }],
      });
    } else if (isInter && val > 250000) {
      if (!b2clByPos.has(pos)) b2clByPos.set(pos, []);
      b2clByPos.get(pos).push({
        inum: invNum,
        idt: invDateDdMmYyyy(inv.date),
        val,
        itms: [{ num: 1, itm_det: { txval, rt, iamt, csamt: 0 } }],
      });
    } else {
      const sply_ty = isInter ? "INTER" : "INTRA";
      const key = `${sply_ty}|${pos}|${rt}`;
      const cur = b2csMap.get(key) || { sply_ty, pos, rt, typ: "OE", txval: 0, camt: 0, samt: 0, iamt: 0, csamt: 0 };
      cur.txval = round2(cur.txval + txval);
      cur.camt = round2(cur.camt + camt);
      cur.samt = round2(cur.samt + samt);
      cur.iamt = round2(cur.iamt + iamt);
      b2csMap.set(key, cur);
    }

    for (const it of inv.items || []) {
      const hsn_sc = String(it.hsn || "").trim() || "UNSPECIFIED";
      const uqc = String(it.per || "OTH").trim().toUpperCase().slice(0, 8) || "OTH";
      const qty = round2(Number(it.quantity) || 0);
      const itTxval = round2(Number(it.amount) || 0);
      const hKey = `${hsn_sc}|${uqc}|${rt}`;
      const h = hsnMap.get(hKey) || {
        hsn_sc,
        uqc,
        rt,
        qty: 0,
        txval: 0,
        camt: 0,
        samt: 0,
        iamt: 0,
        csamt: 0,
      };
      h.qty = round2(h.qty + qty);
      h.txval = round2(h.txval + itTxval);
      if (isInter) {
        h.iamt = round2(h.iamt + round2(itTxval * (rt / 100)));
      } else {
        h.camt = round2(h.camt + round2(itTxval * (rt / 200)));
        h.samt = round2(h.samt + round2(itTxval * (rt / 200)));
      }
      hsnMap.set(hKey, h);
    }
  }

  invNumbers.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  return {
    gstin: gstinClean,
    fp: String(filingPeriod || "").trim(),
    b2b: [...b2bByCtin.entries()].map(([ctin, inv]) => ({ ctin, inv })),
    b2cl: [...b2clByPos.entries()].map(([pos, inv]) => ({ pos, inv })),
    b2cs: [...b2csMap.values()],
    hsn: {
      data: [...hsnMap.values()].map((row, idx) => ({ num: idx + 1, ...row })),
    },
    doc_issue: {
      doc_det: invNumbers.length
        ? [
            {
              doc_num: 1,
              docs: [
                {
                  num: 1,
                  from: invNumbers[0],
                  to: invNumbers[invNumbers.length - 1],
                  totnum: invNumbers.length,
                  cancel: 0,
                  net_issue: invNumbers.length,
                },
              ],
            },
          ]
        : [],
    },
    summary: {
      invoiceCount: active.length,
      totalTaxable,
      totalCgst,
      totalSgst,
      totalIgst,
      totalTax: round2(totalCgst + totalSgst + totalIgst),
    },
  };
}

/** Exports a CA-ready GSTR-1 summary CSV (HSN + Section summary). */
export function gstr1ToCsv(gstr1) {
  const lines = [];
  lines.push(["Section", "Party GSTIN", "Invoice No", "Invoice Date", "POS", "Rate %", "Taxable Value", "CGST", "SGST", "IGST", "Invoice Value"].map(csvSafeCell).join(","));

  for (const grp of gstr1.b2b || []) {
    for (const inv of grp.inv || []) {
      const d = inv.itms?.[0]?.itm_det || {};
      lines.push(["B2B", grp.ctin, inv.inum, inv.idt, inv.pos, d.rt ?? 0, d.txval ?? 0, d.camt ?? 0, d.samt ?? 0, d.iamt ?? 0, inv.val].map(csvSafeCell).join(","));
    }
  }
  for (const grp of gstr1.b2cl || []) {
    for (const inv of grp.inv || []) {
      const d = inv.itms?.[0]?.itm_det || {};
      lines.push(["B2CL", "", inv.inum, inv.idt, grp.pos, d.rt ?? 0, d.txval ?? 0, 0, 0, d.iamt ?? 0, inv.val].map(csvSafeCell).join(","));
    }
  }
  for (const row of gstr1.b2cs || []) {
    lines.push([`B2CS (${row.sply_ty})`, "", "", "", row.pos, row.rt, row.txval, row.camt, row.samt, row.iamt, ""].map(csvSafeCell).join(","));
  }
  lines.push("");
  lines.push(["HSN/SAC", "UQC", "Rate %", "Total Qty", "Taxable Value", "CGST", "SGST", "IGST"].map(csvSafeCell).join(","));
  for (const h of gstr1.hsn?.data || []) {
    lines.push([h.hsn_sc, h.uqc, h.rt, h.qty, h.txval, h.camt, h.samt, h.iamt].map(csvSafeCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

/**
 * Computes GSTR-3B Table 3.1(a) Outward Taxable Supplies summary from active invoices.
 */
export function buildGstr3bSummary(invoices = []) {
  const active = (invoices || []).filter((inv) => inv && !inv.isDeleted);
  let taxable = 0;
  let igst = 0;
  let cgst = 0;
  let sgst = 0;
  let interCount = 0;
  let intraCount = 0;

  for (const inv of active) {
    taxable = round2(taxable + (Number(inv.subtotal) || 0));
    const i = round2(Number(inv.igst) || 0);
    const c = round2(Number(inv.cgst) || 0);
    const s = round2(Number(inv.sgst) || 0);
    igst = round2(igst + i);
    cgst = round2(cgst + c);
    sgst = round2(sgst + s);
    if (String(inv.supplyType || "").toLowerCase() === "inter" || i > 0) interCount += 1;
    else intraCount += 1;
  }

  return {
    invoiceCount: active.length,
    interCount,
    intraCount,
    taxableValue: taxable,
    igst,
    cgst,
    sgst,
    cess: 0,
    totalTaxLiability: round2(igst + cgst + sgst),
  };
}

function xmlEscape(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function tallyDateYmd(val) {
  if (!val) return "";
  let d = null;
  if (typeof val.toDate === "function") d = val.toDate();
  else if (val instanceof Date) d = val;
  else if (typeof val === "string" || typeof val === "number") d = new Date(val);
  if (!d || Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Generates a TallyPrime-compatible Sales Voucher XML import envelope.
 * Zero lock-in: CAs can import sales directly without re-keying vouchers.
 */
export function buildTallyXmlExport({ invoices = [], companyName = "Easy Billing" } = {}) {
  const active = (invoices || []).filter((inv) => inv && !inv.isDeleted);
  const voucherBlocks = active.map((inv) => {
    const dt = tallyDateYmd(inv.date) || "20260401";
    const num = xmlEscape(inv.invoiceNumber || inv.id || "");
    const party = xmlEscape(String(inv.customerName || "Cash").trim() || "Cash");
    const gstin = xmlEscape(String(inv.buyerGstin || "").trim().toUpperCase());
    const total = round2(Number(inv.total) || 0).toFixed(2);
    const subtotal = round2(Number(inv.subtotal) || 0).toFixed(2);
    const cgst = round2(Number(inv.cgst) || 0);
    const sgst = round2(Number(inv.sgst) || 0);
    const igst = round2(Number(inv.igst) || 0);

    const taxLedgers = [];
    if (igst > 0) {
      taxLedgers.push(
        `<ALLLEDGERENTRIES.LIST><LEDGERNAME>IGST Output</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${igst.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`
      );
    } else {
      if (cgst > 0) {
        taxLedgers.push(
          `<ALLLEDGERENTRIES.LIST><LEDGERNAME>CGST Output</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${cgst.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`
        );
      }
      if (sgst > 0) {
        taxLedgers.push(
          `<ALLLEDGERENTRIES.LIST><LEDGERNAME>SGST Output</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${sgst.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`
        );
      }
    }

    return `<TALLYMESSAGE xmlns:UDF="TallyUDF">
  <VOUCHER VCHTYPE="Sales" ACTION="Create">
    <DATE>${dt}</DATE>
    <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
    <VOUCHERNUMBER>${num}</VOUCHERNUMBER>
    <PARTYLEDGERNAME>${party}</PARTYLEDGERNAME>
    ${gstin ? `<PARTYGSTIN>${gstin}</PARTYGSTIN>` : ""}
    <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>
    <ALLLEDGERENTRIES.LIST>
      <LEDGERNAME>${party}</LEDGERNAME>
      <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
      <AMOUNT>-${total}</AMOUNT>
    </ALLLEDGERENTRIES.LIST>
    <ALLLEDGERENTRIES.LIST>
      <LEDGERNAME>Sales Account</LEDGERNAME>
      <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
      <AMOUNT>${subtotal}</AMOUNT>
    </ALLLEDGERENTRIES.LIST>
    ${taxLedgers.join("\n    ")}
  </VOUCHER>
</TALLYMESSAGE>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${xmlEscape(companyName)}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        ${voucherBlocks.join("\n        ")}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}
