import test from "node:test";
import assert from "node:assert/strict";
import {
  GST_STATES,
  isValidGstin,
  stateFromGstin,
  isValidUpiId,
  normalizeIndianPhone,
  buildUpiUri,
  buildWhatsAppInvoiceShareUrl,
  buildGstr1Payload,
  gstr1ToCsv,
  buildGstr3bSummary,
  buildTallyXmlExport,
} from "../js/gst-helpers.js";

test("GST state table and GSTIN parsing", () => {
  assert.ok(GST_STATES.length >= 36);
  assert.deepEqual(stateFromGstin("33ABCDE1234F1Z5"), { code: "33", name: "Tamil Nadu" });
  assert.deepEqual(stateFromGstin("27AAACM1234A1Z2"), { code: "27", name: "Maharashtra" });
  assert.equal(isValidGstin("33ABCDE1234F1Z5"), true);
  assert.equal(isValidGstin("99ABCDE1234F1Z5"), false);
  assert.equal(isValidGstin("BAD"), false);
});

test("UPI validation and deep link generation", () => {
  assert.equal(isValidUpiId("shop@okaxis"), true);
  assert.equal(isValidUpiId("not-a-upi"), false);
  const uri = buildUpiUri({
    upiId: "shop@okaxis",
    payeeName: "Sri Textiles",
    amount: 1250.5,
    note: "Invoice 1/2026-2027",
  });
  assert.ok(uri.startsWith("upi://pay?"));
  assert.ok(uri.includes("pa=shop%40okaxis"));
  assert.ok(uri.includes("am=1250.50"));
  assert.ok(uri.includes("cu=INR"));
  assert.equal(buildUpiUri({ upiId: "invalid", amount: 100 }), "");
});

test("WhatsApp share URL normalizes phone and omits due text when paid", () => {
  assert.equal(normalizeIndianPhone("98765 43210"), "919876543210");
  assert.equal(normalizeIndianPhone("09876543210"), "919876543210");
  assert.equal(normalizeIndianPhone("+91-9876543210"), "919876543210");

  const unpaidUrl = buildWhatsAppInvoiceShareUrl({
    phone: "9876543210",
    customerName: "Ravi",
    businessName: "Sri Textiles",
    invoiceNumber: "5/2026-2027",
    total: 5000,
    balanceDue: 2000,
    upiId: "shop@okaxis",
  });
  assert.ok(unpaidUrl.startsWith("https://wa.me/919876543210?text="));
  assert.ok(decodeURIComponent(unpaidUrl).includes("Balance Due: ₹2000.00"));
  assert.ok(decodeURIComponent(unpaidUrl).includes("shop@okaxis"));

  const paidUrl = buildWhatsAppInvoiceShareUrl({
    phone: "9876543210",
    customerName: "Ravi",
    invoiceNumber: "5/2026-2027",
    total: 5000,
    balanceDue: 0,
    upiId: "shop@okaxis",
  });
  assert.ok(!decodeURIComponent(paidUrl).includes("Balance Due"));
  assert.ok(decodeURIComponent(paidUrl).includes("Paid in full"));
});

test("buildGstr1Payload groups B2B, B2CL, B2CS, HSN, and neutralizes CSV injection", () => {
  const invoices = [
    {
      invoiceNumber: "1/2026-2027",
      date: "2026-06-10",
      customerName: "=HYPERLINK(\"http://evil\")",
      buyerGstin: "33ABCDE1234F1Z5",
      buyerStateCode: "33",
      supplyType: "intra",
      subtotal: 1000,
      cgst: 25,
      sgst: 25,
      igst: 0,
      cgstPercent: 2.5,
      sgstPercent: 2.5,
      total: 1050,
      items: [{ hsn: "5208", per: "Kgs", quantity: 10, amount: 1000 }],
    },
    {
      invoiceNumber: "2/2026-2027",
      date: "2026-06-12",
      buyerGstin: "",
      buyerStateCode: "27",
      supplyType: "inter",
      subtotal: 300000,
      cgst: 0,
      sgst: 0,
      igst: 15000,
      igstPercent: 5,
      total: 315000,
      items: [{ hsn: "5208", per: "Kgs", quantity: 100, amount: 300000 }],
    },
    {
      invoiceNumber: "3/2026-2027",
      date: "2026-06-15",
      buyerGstin: "",
      buyerStateCode: "33",
      supplyType: "intra",
      subtotal: 500,
      cgst: 12.5,
      sgst: 12.5,
      igst: 0,
      cgstPercent: 2.5,
      sgstPercent: 2.5,
      total: 525,
      items: [{ hsn: "5208", per: "Kgs", quantity: 5, amount: 500 }],
    },
    {
      invoiceNumber: "4/2026-2027",
      isDeleted: true,
      total: 999,
      subtotal: 999,
    },
  ];

  const g = buildGstr1Payload({
    invoices,
    sellerGstin: "33AAAAA0000A1Z5",
    filingPeriod: "062026",
  });

  assert.equal(g.summary.invoiceCount, 3);
  assert.equal(g.b2b.length, 1);
  assert.equal(g.b2cl.length, 1);
  assert.equal(g.b2cs.length, 1);
  assert.equal(g.hsn.data.length, 1);
  assert.equal(g.hsn.data[0].qty, 115);
  assert.equal(g.doc_issue.doc_det[0].docs[0].from, "1/2026-2027");
  assert.equal(g.doc_issue.doc_det[0].docs[0].to, "3/2026-2027");

  const csv = gstr1ToCsv(g);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("B2B,33ABCDE1234F1Z5"));
  assert.ok(csv.includes("B2CL"));
  assert.ok(csv.includes("B2CS (INTRA)"));
});

test("buildGstr3bSummary and buildTallyXmlExport handle GST split and XML escaping", () => {
  const invoices = [
    {
      invoiceNumber: "10/2026-2027",
      date: "2026-07-05",
      customerName: "A & B <Textiles>",
      buyerGstin: "33ABCDE1234F1Z5",
      supplyType: "intra",
      subtotal: 1000,
      cgst: 25,
      sgst: 25,
      igst: 0,
      total: 1050,
    },
    {
      invoiceNumber: "11/2026-2027",
      date: "2026-07-06",
      customerName: "Mumbai Exports",
      buyerGstin: "27AAACM1234A1Z2",
      supplyType: "inter",
      subtotal: 2000,
      cgst: 0,
      sgst: 0,
      igst: 100,
      total: 2100,
    },
    { invoiceNumber: "12/2026-2027", isDeleted: true, subtotal: 999, total: 999 },
  ];

  const g3 = buildGstr3bSummary(invoices);
  assert.equal(g3.invoiceCount, 2);
  assert.equal(g3.intraCount, 1);
  assert.equal(g3.interCount, 1);
  assert.equal(g3.taxableValue, 3000);
  assert.equal(g3.cgst, 25);
  assert.equal(g3.sgst, 25);
  assert.equal(g3.igst, 100);
  assert.equal(g3.totalTaxLiability, 150);

  const xml = buildTallyXmlExport({ invoices, companyName: "Sri & Co" });
  assert.ok(xml.includes("<SVCURRENTCOMPANY>Sri &amp; Co</SVCURRENTCOMPANY>"));
  assert.ok(xml.includes("A &amp; B &lt;Textiles&gt;"));
  assert.ok(xml.includes("<LEDGERNAME>IGST Output</LEDGERNAME>"));
  assert.ok(xml.includes("<LEDGERNAME>CGST Output</LEDGERNAME>"));
  assert.ok(!xml.includes("12/2026-2027"));
});
