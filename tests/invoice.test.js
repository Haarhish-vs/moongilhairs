import test from "node:test";
import assert from "node:assert/strict";
import { generateInvoicePdf, pdfMoney, pdfDate, pdfQty, pdfTotalQty, itemDescription } from "../src/lib/invoices/pdf.js";
import { invoicePdfFilename } from "../src/lib/invoices/names.js";
import { canShareFile, sharePdf } from "../src/lib/invoices/share.js";
import { invoiceListQuerySchema, updateInvoiceSchema } from "../src/lib/invoices/schema.js";

const business = { business_name: "Moongil Hair Enterprises", address: "1 Test Street\nTest City", phone: "+10000000000", email: "biz@example.com", website: "www.example.com", invoice_terms: "Thanks for your business." };
const customer = { id: "c1", name: "Test Customer", phone: "555 0100", email: "cust@example.com", address: "9 Sample Road", country: "USA" };
const item = (n, over = {}) => ({ id: `i${n}`, category: "Raw Double Drawn Hair", subtype: "Curly (Wavy & Curly)", style: "Wavy", length: "16", unit: "bundle", quantity: 3, unitPrice: 90, lineTotal: 270, ...over });
const invoice = (items, over = {}) => {
  const subtotal = items.reduce((s, i) => s + Math.round(i.lineTotal * 100), 0) / 100;
  return { invoiceNumber: "INV00067", issueDate: "2026-12-22", dueDate: "2026-12-29", customer, items, subtotal, shipping: 25.5, total: subtotal + 25.5, paid: 100, balance: subtotal + 25.5 - 100, termsAndNotes: null, ...over };
};
const text = (buf) => buf.toString("latin1");
// Only the text the PDF actually draws (the embedded logo image contains arbitrary bytes).
const drawn = (buf) => [...text(buf).matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)].map((m) => m[1]).join("\n");
const pageCount = (buf) => (text(buf).match(/\/Type \/Page\b(?!s)/g) ?? []).length;

test("formatting helpers: USD only, reference date style, quantities", () => {
  assert.equal(pdfMoney(1234.5), "$1,234.50");
  assert.equal(pdfMoney(0), "$0.00");
  assert.equal(pdfDate("2026-11-15"), "15/11/26");
  assert.equal(pdfQty(3), "3");
  assert.equal(pdfQty(1.5), "1.5");
  assert.equal(pdfQty(1.125), "1.125");
  assert.equal(pdfTotalQty([1, 1, 1]), "3.00");
  assert.equal(pdfTotalQty([1.5, 2]), "3.50");
  assert.equal(pdfTotalQty([1.125, 1]), "2.125");
  assert.equal(invoicePdfFilename("INV00067"), "INV00067-MOONGILHAIRS.pdf");
  assert.equal(invoicePdfFilename("INV 0/67"), "INV_0_67-MOONGILHAIRS.pdf");
});

test("item description: category, style, length, unit (saved values, no catalogue lookup)", () => {
  assert.equal(itemDescription(item(1)), 'Raw Double Drawn Hair - Wavy 16" (Per bundle)');
  assert.equal(itemDescription(item(1, { style: "", subtype: "Standard", length: "15-18", unit: "kg", category: "Blonde 613 Bulk Hair" })), 'Blonde 613 Bulk Hair - Standard 15-18" (Per kg)');
});

test("PDF: real, single-page, reference layout text, USD only", () => {
  const buf = generateInvoicePdf(invoice([item(1), item(2, { length: "18", unitPrice: 115, lineTotal: 345 })]), business);
  const t = text(buf);
  assert.ok(buf.subarray(0, 5).toString() === "%PDF-");
  assert.equal(pageCount(buf), 1);
  for (const s of ["INVOICE", "BILL TO", "Test Customer", "INVOICE #", "INV00067", "DUE DATE", "22/12/26", "29/12/26", "Description", "QTY", "Price", "Amount", "Total Quantity", "Subtotal", "Shipping", "Total", "Paid", "Balance Due", "Terms or Notes", "Thanks for your business.", "Moongil Hair Enterprises", "www.example.com"]) {
    assert.ok(t.includes(`(${s})`) || t.includes(s), `missing "${s}"`);
  }
  assert.ok(t.includes("$270.00") && t.includes("$115.00") && t.includes("$345.00") && t.includes("$25.50"));
  assert.ok(!/GBP|£|\u00a3|EUR|€/.test(drawn(buf)), "no other currency may appear");
  assert.ok(drawn(buf).includes("$") && /\$270\.00/.test(drawn(buf)));
  assert.ok(t.includes("Per bundle"));
});

test("PDF: balance due = total - paid shown exactly", () => {
  const inv = invoice([item(1)]); // subtotal 270, shipping 25.50, total 295.50, paid 100, balance 195.50
  const t = text(generateInvoicePdf(inv, business));
  for (const v of ["$270.00", "$25.50", "$295.50", "$100.00", "$195.50"]) assert.ok(t.includes(v), v);
});

test("PDF: only configured business details are printed (nothing invented)", () => {
  const t = text(generateInvoicePdf(invoice([item(1)]), { business_name: "Moongil Hair Enterprises", address: null, phone: null, email: null, website: null, invoice_terms: "Thanks for your business." }));
  assert.ok(t.includes("Moongil Hair Enterprises"));
  assert.ok(!/Directors Colony|kodambakkam|chennai|@gmail|moongilhairs\.com/i.test(t));
});

test("PDF: many items run onto extra A4 pages and repeat the table header", () => {
  const items = Array.from({ length: 60 }, (_, i) => item(i, { length: String(8 + (i % 9) * 2), lineTotal: 270 }));
  const buf = generateInvoicePdf(invoice(items), business);
  const pages = pageCount(buf);
  assert.ok(pages >= 2, `expected multiple pages, got ${pages}`);
  const headers = (text(buf).match(/\(Description\)/g) ?? []).length;
  assert.ok(headers >= pages - 1, "table header repeated on every table page");
  assert.ok(headers >= 2);
  assert.ok(text(buf).includes(`Page ${pages} of ${pages}`));
  assert.ok(text(buf).includes("Balance Due"));
});

test("PDF: terms from the invoice override the business default", () => {
  const t = text(generateInvoicePdf(invoice([item(1)], { termsAndNotes: "Pay within 7 days." }), business));
  assert.ok(t.includes("Pay within 7 days."));
});

// ---------------- sharing ----------------
const file = new File(["%PDF-"], "INV00067-MOONGILHAIRS.pdf", { type: "application/pdf" });
const okFetch = async () => ({ ok: true, status: 200, blob: async () => new Blob(["%PDF-"], { type: "application/pdf" }) });

test("share capability detection", () => {
  assert.equal(canShareFile({ share() {}, canShare: () => true }, file), true);
  assert.equal(canShareFile({ share() {}, canShare: () => false }, file), false);
  assert.equal(canShareFile({ share() {} }, file), false); // no canShare (older browsers)
  assert.equal(canShareFile({}, file), false);
  assert.equal(canShareFile(undefined, file), false);
  assert.equal(canShareFile({ share() {}, canShare() { throw new Error("x"); } }, file), false);
});

test("share: file sharing available -> real PDF file passed to the share sheet", async () => {
  let shared;
  const nav = { canShare: () => true, share: async (data) => { shared = data; } };
  const res = await sharePdf({ url: "/p", filename: "INV00067-MOONGILHAIRS.pdf", title: "t", text: "x" }, { nav, fetchFn: okFetch, download: () => assert.fail("must not download") });
  assert.equal(res, "shared");
  assert.equal(shared.files.length, 1);
  assert.equal(shared.files[0].type, "application/pdf");
  assert.equal(shared.files[0].name, "INV00067-MOONGILHAIRS.pdf");
  assert.equal(shared.url, undefined, "a URL is never shared instead of the file");
});

test("share: unsupported -> downloads the PDF instead", async () => {
  let downloaded;
  const res = await sharePdf({ url: "/p", filename: "a.pdf" }, { nav: {}, fetchFn: okFetch, download: (f) => { downloaded = f; } });
  assert.equal(res, "downloaded");
  assert.equal(downloaded.name, "a.pdf");
});

test("share: closing the sheet is reported as cancelled, other failures fall back to download", async () => {
  const abort = { canShare: () => true, share: async () => { throw Object.assign(new Error("x"), { name: "AbortError" }); } };
  assert.equal(await sharePdf({ url: "/p", filename: "a.pdf" }, { nav: abort, fetchFn: okFetch, download: () => assert.fail("no download after cancel") }), "cancelled");
  let n = 0;
  const broken = { canShare: () => true, share: async () => { throw new Error("denied"); } };
  assert.equal(await sharePdf({ url: "/p", filename: "a.pdf" }, { nav: broken, fetchFn: okFetch, download: () => n++ }), "downloaded");
  assert.equal(n, 1);
});

test("share: server errors surface instead of sharing nothing", async () => {
  await assert.rejects(sharePdf({ url: "/p", filename: "a.pdf" }, { nav: {}, fetchFn: async () => ({ ok: false, status: 500 }) }), /could not be generated/);
  await assert.rejects(sharePdf({ url: "/p", filename: "a.pdf" }, { nav: {}, fetchFn: async () => ({ ok: false, status: 401 }) }), /session has expired/);
});

// ---------------- input validation ----------------
test("invoice list query validation", () => {
  assert.equal(invoiceListQuerySchema.safeParse({}).success, true);
  assert.equal(invoiceListQuerySchema.safeParse({ status: "paid" }).success, true);
  assert.equal(invoiceListQuerySchema.safeParse({ status: "cancelled" }).success, false, "cancelled is a view, not a status filter");
  assert.equal(invoiceListQuerySchema.safeParse({ view: "cancelled", status: "paid" }).success, false);
  assert.equal(invoiceListQuerySchema.safeParse({ from: "2026-12-31", to: "2026-01-01" }).success, false);
  assert.equal(invoiceListQuerySchema.safeParse({ page: "0" }).success, false);
  assert.equal(invoiceListQuerySchema.safeParse({ sort: "sideways" }).success, false);
});

test("invoice edits allow only due date and terms (never money, status, number)", () => {
  assert.equal(updateInvoiceSchema.safeParse({ due_date: "2026-12-30" }).success, true);
  assert.equal(updateInvoiceSchema.safeParse({ terms_and_notes: "Net 7" }).success, true);
  for (const bad of [{}, { total_usd: 1 }, { status: "paid" }, { invoice_number: "X" }, { amount_paid_usd: 5 }, { issue_date: "2020-01-01" }, { due_date: "2026-02-31" }, { due_date: "soon" }]) {
    assert.equal(updateInvoiceSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
});
