import test from "node:test";
import assert from "node:assert/strict";
import { businessSchema, invoiceSettingsSchema, preferencesSchema, passwordChangeSchema, passwordProblems, sniffImage, TIMEZONES, isValidTimezone, MAX_LOGO_BYTES } from "../src/lib/settings/schema.js";
import { generateInvoicePdf } from "../src/lib/invoices/pdf.js";
import { INVOICE_LOGO_JPEG_BASE64 } from "../src/lib/invoices/logo-data.js";

const ok = (schema, v) => schema.safeParse(v);

test("business: name required, trims, empty optional fields become null", () => {
  const r = ok(businessSchema, { business_name: "  Moongil Hair Enterprises ", address: "", phone: "", email: "", website: "" });
  assert.equal(r.success, true);
  assert.equal(r.data.business_name, "Moongil Hair Enterprises");
  assert.equal(r.data.address, null);
  assert.equal(r.data.email, null);
  assert.equal(ok(businessSchema, { business_name: "   " }).success, false);
  assert.equal(ok(businessSchema, { business_name: "x", extra: 1 }).success, false);
});

test("business: email, website and phone formats", () => {
  const base = { business_name: "Moongil" };
  assert.equal(ok(businessSchema, { ...base, email: "not-an-email" }).success, false);
  assert.equal(ok(businessSchema, { ...base, email: "a@b.co" }).success, true);
  assert.equal(ok(businessSchema, { ...base, website: "www.moongilhairs.com" }).success, true);
  assert.equal(ok(businessSchema, { ...base, website: "https://moongilhairs.com/shop" }).success, true);
  assert.equal(ok(businessSchema, { ...base, website: "not a website" }).success, false);
  assert.equal(ok(businessSchema, { ...base, website: "javascript:alert(1)" }).success, false);
  assert.equal(ok(businessSchema, { ...base, phone: "+91 78714 28829" }).success, true);
  assert.equal(ok(businessSchema, { ...base, phone: "abc" }).success, false);
});

test("invoice settings: prefix format, due days range, footer length; currency cannot be changed", () => {
  const base = { invoice_prefix: "INV", invoice_terms: "Thanks" };
  assert.equal(ok(invoiceSettingsSchema, base).success, true);
  assert.equal(ok(invoiceSettingsSchema, { ...base, invoice_prefix: "MH-" }).success, true);
  for (const bad of ["", "1INV", "INV 1", "INVOICE12345", "IN/V", "<b>"]) assert.equal(ok(invoiceSettingsSchema, { ...base, invoice_prefix: bad }).success, false, bad);
  assert.equal(ok(invoiceSettingsSchema, { ...base, invoice_due_days: "14" }).data.invoice_due_days, 14);
  for (const bad of ["-1", "366", "1.5", "abc"]) assert.equal(ok(invoiceSettingsSchema, { ...base, invoice_due_days: bad }).success, false, bad);
  assert.equal(ok(invoiceSettingsSchema, { ...base, invoice_footer: "x".repeat(301) }).success, false);
  assert.equal(ok(invoiceSettingsSchema, { ...base, default_currency: "GBP" }).success, false);
});

test("preferences: only listed, valid time zones", () => {
  assert.equal(ok(preferencesSchema, { business_timezone: "Asia/Kolkata" }).success, true);
  assert.equal(ok(preferencesSchema, { business_timezone: "Mars/Olympus" }).success, false);
  assert.equal(ok(preferencesSchema, { business_timezone: "Asia/Tokyo" }).success, false); // real zone, but not offered
  assert.ok(TIMEZONES.every(isValidTimezone));
});

test("password strength rules", () => {
  assert.deepEqual(passwordProblems("Str0ngEnoughPass"), []);
  assert.ok(passwordProblems("short1A").includes("At least 10 characters"));
  assert.ok(passwordProblems("alllowercase123").includes("An uppercase letter"));
  assert.ok(passwordProblems("ALLUPPERCASE123").includes("A lowercase letter"));
  assert.ok(passwordProblems("NoNumbersHereAtAll").includes("A number"));
  assert.ok(passwordProblems("Moongilhair9Secret", { email: "moongilhair@gmail.com" }).includes("Must not contain your email name"));
  assert.ok(passwordProblems("aaaaaaaaaaaa").length > 0);
  assert.ok(passwordProblems("x".repeat(73) + "Aa1").includes("At most 72 characters")); // bcrypt only reads 72 bytes
});

test("password change: all three fields, match and must differ", () => {
  const good = { current_password: "OldPassw0rdX", new_password: "NewPassw0rdY1", confirm_password: "NewPassw0rdY1" };
  assert.equal(passwordChangeSchema.safeParse(good).success, true);
  const mismatch = passwordChangeSchema.safeParse({ ...good, confirm_password: "Different1234" });
  assert.equal(mismatch.success, false);
  assert.equal(mismatch.error.issues[0].path[0], "confirm_password");
  assert.equal(passwordChangeSchema.safeParse({ ...good, new_password: good.current_password, confirm_password: good.current_password }).success, false);
  assert.equal(passwordChangeSchema.safeParse({ ...good, current_password: "" }).success, false);
  assert.equal(passwordChangeSchema.safeParse({ ...good, extra: "x" }).success, false);
});

test("logo files are identified by their contents, not by name or declared type", () => {
  assert.equal(sniffImage(Buffer.from("89504e470d0a1a0a0000", "hex")), "image/png");
  assert.equal(sniffImage(Buffer.from("ffd8ffe000104a46", "hex")), "image/jpeg");
  assert.equal(sniffImage(Buffer.concat([Buffer.from("RIFF"), Buffer.from([1, 2, 3, 4]), Buffer.from("WEBPVP8 ")])), "image/webp");
  assert.equal(sniffImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>")), null);
  assert.equal(sniffImage(Buffer.from("GIF89a....")), null);
  assert.equal(sniffImage(Buffer.from("%PDF-1.4")), null);
  assert.equal(sniffImage(Buffer.alloc(0)), null);
  assert.equal(MAX_LOGO_BYTES, 1048576);
});

const customer = { id: "c1", name: "Test Customer", phone: "555 0100", email: "cust@example.com", address: "9 Sample Road", country: "USA" };
const inv = { invoiceNumber: "INV00067", issueDate: "2026-12-22", dueDate: "2026-12-29", customer, items: [{ id: "i1", category: "Raw Double Drawn Hair", subtype: "Curly (Wavy & Curly)", style: "Wavy", length: "16", unit: "bundle", quantity: 3, unitPrice: 90, lineTotal: 270 }], subtotal: 270, shipping: 0, total: 270, paid: 0, balance: 270, termsAndNotes: "Saved terms" };
const drawn = (buf) => [...buf.toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join("\n");

test("invoice PDF uses the configured business details, footer and saved terms; USD only", () => {
  const biz = { business_name: "Renamed Hair Co", address: "5 New Road\nNew City", phone: "+10001112222", email: "new@example.com", website: "www.new.example", invoice_footer: "Pay by bank transfer within the due date.", invoice_terms: "Live terms (must NOT replace the saved ones)" };
  const t = drawn(generateInvoicePdf(inv, biz));
  for (const s of ["Renamed Hair Co", "5 New Road", "+10001112222", "new@example.com", "www.new.example", "Pay by bank transfer within the due date.", "Saved terms"]) assert.ok(t.includes(s), s);
  assert.ok(!t.includes("Live terms"));
  assert.ok(!/GBP|£|EUR/.test(t));
});

test("invoice PDF with an uploaded PNG logo, and with no footer", () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const buf = generateInvoicePdf(inv, { business_name: "X", logoImage: { base64: png, format: "PNG" } });
  assert.equal(buf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(buf.length > 1000);
  const plain = drawn(generateInvoicePdf(inv, { business_name: "X", invoice_footer: null }));
  assert.ok(!plain.includes("Pay by"));
  assert.ok(INVOICE_LOGO_JPEG_BASE64.length > 100); // built-in logo still present as the fallback
});
