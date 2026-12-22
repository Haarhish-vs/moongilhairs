import test from "node:test";
import assert from "node:assert/strict";
import { parseMoneyCents, parseQuantity, lineTotalCents, milliToDecimal, orderTotals, invoiceStatus } from "../src/lib/orders/money.js";

test("money parsing is exact", () => {
  assert.equal(parseMoneyCents("40"), 4000);
  assert.equal(parseMoneyCents(41.5), 4150);
  assert.equal(parseMoneyCents("0.1"), 10);
  assert.equal(parseMoneyCents(0.07), 7);
  assert.equal(parseMoneyCents("1050.00"), 105000);
  for (const bad of ["", "abc", "-1", "1.234", "1e3", 1e21, NaN, null, undefined, "1,000", "1000000"]) assert.equal(parseMoneyCents(bad), null, String(bad));
});

test("whole-number units reject fractions; kg allows up to 3 decimals", () => {
  for (const unit of ["100g_piece", "bundle", "piece"]) {
    assert.deepEqual(parseQuantity(unit, "3"), { milli: 3000 });
    assert.deepEqual(parseQuantity(unit, 3), { milli: 3000 });
    assert.deepEqual(parseQuantity(unit, "3.0"), { milli: 3000 });
    assert.ok(parseQuantity(unit, "2.5").error);
    assert.ok(parseQuantity(unit, 0.5).error);
  }
  assert.deepEqual(parseQuantity("kg", "2.5"), { milli: 2500 });
  assert.deepEqual(parseQuantity("kg", "0.125"), { milli: 125 });
  assert.deepEqual(parseQuantity("kg", 10), { milli: 10000 });
  assert.ok(parseQuantity("kg", "1.2345").error);
  assert.deepEqual(parseQuantity("kg", "1.2300"), { milli: 1230 });
});

test("quantity must be positive, numeric and bounded", () => {
  for (const [unit, v] of [["piece", "0"], ["kg", "0.000"], ["piece", "-1"], ["piece", "abc"], ["piece", ""], ["kg", "1e2"], ["piece", "10001"], ["kg", "10000.001"], ["piece", null], ["piece", NaN]]) {
    assert.ok(parseQuantity(unit, v).error, `${unit} ${v}`);
  }
  assert.deepEqual(parseQuantity("piece", "10000"), { milli: 10_000_000 });
});

test("line totals round half up in cents", () => {
  assert.equal(lineTotalCents(2000, 4000), 8000); // 2 x $40
  assert.equal(lineTotalCents(2500, 30000), 75000); // 2.5 kg x $300
  assert.equal(lineTotalCents(125, 40000), 5000); // 0.125 kg x $400 = $50
  assert.equal(lineTotalCents(333, 1005), 335); // 0.333 x 10.05 = 3.34665 -> 3.35
  assert.equal(lineTotalCents(1, 50), 0); // 0.001 x 0.50 = 0.0005 -> 0.00
  assert.equal(lineTotalCents(1, 500), 1); // 0.001 x 5.00 = 0.005 -> 0.01 (half up)
});

test("milliToDecimal gives exact strings", () => {
  assert.equal(milliToDecimal(3000), "3");
  assert.equal(milliToDecimal(2500), "2.5");
  assert.equal(milliToDecimal(125), "0.125");
  assert.equal(milliToDecimal(10_000_000), "10000");
});

test("order totals: subtotal, shipping, total, paid, balance", () => {
  const items = [
    { qtyMilli: 2000, priceCents: 4000 }, // 2 x $40 = $80
    { qtyMilli: 1500, priceCents: 105000 }, // 1.5 kg x $1,050 = $1,575
    { qtyMilli: 3000, priceCents: 7000 }, // 3 x $70 = $210
  ];
  const t = orderTotals(items, 2550, 50000);
  assert.deepEqual(t.lines, [8000, 157500, 21000]);
  assert.equal(t.subtotal, 186500);
  assert.equal(t.total, 189050);
  assert.equal(t.paid, 50000);
  assert.equal(t.balance, 139050);
});

test("no floating point drift across many lines", () => {
  const items = Array.from({ length: 50 }, () => ({ qtyMilli: 3000, priceCents: 1010 })); // 3 x $10.10
  assert.equal(orderTotals(items).subtotal, 50 * 3030);
});

test("invoice status follows the amount paid", () => {
  assert.equal(invoiceStatus(10000, 0), "unpaid");
  assert.equal(invoiceStatus(10000, 1), "partially_paid");
  assert.equal(invoiceStatus(10000, 9999), "partially_paid");
  assert.equal(invoiceStatus(10000, 10000), "paid");
  assert.equal(invoiceStatus(0, 0), "unpaid");
});

// ---- style / unit selection (derived only from catalogue entries) ----
import { styleOptions, unitOptions, lengthOptions, resolveEntry as resolveCatalogueEntry, isTextureCategory } from "../src/lib/orders/styles.js";

const e = (subtype, unit, length, priceUsd = 1) => ({ subtype, unit, length, priceUsd });
const RAW = [
  ...["8", "10"].map((l) => e("Straight", "kg", l, 300)), ...["8", "10"].map((l) => e("Curly (Wavy & Curly)", "kg", l, 350)),
  ...["8", "10"].map((l) => e("Straight", "bundle", l, 30)), ...["8", "10"].map((l) => e("Curly (Wavy & Curly)", "bundle", l, 35)),
];
const SINGLE = [e("Straight & Wavy", "100g_piece", "16", 65), e("Curly", "100g_piece", "16", 72)];
const SECOND = [e("Straight & Baby Curly", "bundle", "8", 250)];
const CLOSURE = [e("4x4 Closure", "piece", "8", 40), e("HD Closure", "piece", "8", 50)];

test("units are exactly those the category has", () => {
  assert.deepEqual(unitOptions(RAW), ["kg", "bundle"]);
  assert.deepEqual(unitOptions(SINGLE), ["100g_piece"]);
  assert.deepEqual(unitOptions(CLOSURE), ["piece"]);
});

test("texture categories offer Straight / Wavy / Curly, never the combined label", () => {
  assert.deepEqual(styleOptions(RAW, "kg"), ["Straight", "Wavy", "Curly"]);
  assert.deepEqual(styleOptions(RAW, "bundle"), ["Straight", "Wavy", "Curly"]);
  assert.deepEqual(styleOptions(SINGLE, "100g_piece"), ["Straight", "Wavy", "Curly"]);
  assert.deepEqual(styleOptions(SECOND, "bundle"), ["Straight", "Curly"]); // nothing in the catalogue names Wavy
  assert.ok(!styleOptions(RAW, "kg").some((s) => /\(/.test(s)));
});

test("non-texture categories keep their catalogue subtypes", () => {
  assert.equal(isTextureCategory(CLOSURE), false);
  assert.deepEqual(styleOptions(CLOSURE, "piece"), ["4x4 Closure", "HD Closure"]);
});

test("unit filters styles and lengths; each choice resolves to exactly one catalogue entry", () => {
  assert.deepEqual(lengthOptions(RAW, "bundle", "Wavy").sort(), ["10", "8"]);
  const wavy = resolveCatalogueEntry(RAW, { unit: "bundle", style: "Wavy", length: "8" });
  const curly = resolveCatalogueEntry(RAW, { unit: "bundle", style: "Curly", length: "8" });
  assert.equal(wavy.entry.priceUsd, 35);
  assert.equal(curly.entry.priceUsd, 35);
  assert.equal(resolveCatalogueEntry(RAW, { unit: "kg", style: "Straight", length: "10" }).entry.priceUsd, 300);
  assert.equal(resolveCatalogueEntry(RAW, { unit: "kg", style: "Straight", length: "10" }).entry.unit, "kg");
  assert.equal(resolveCatalogueEntry(SINGLE, { unit: "100g_piece", style: "Straight", length: "16" }).entry.priceUsd, 65);
  assert.equal(resolveCatalogueEntry(SINGLE, { unit: "100g_piece", style: "Curly", length: "16" }).entry.priceUsd, 72);
});

test("unavailable combinations never resolve", () => {
  assert.equal(resolveCatalogueEntry(RAW, { unit: "piece", style: "Straight", length: "8" }).error, "none");
  assert.equal(resolveCatalogueEntry(RAW, { unit: "kg", style: "Straight", length: "99" }).error, "none");
  assert.equal(resolveCatalogueEntry(RAW, { unit: "kg", style: "Curly (Wavy & Curly)", length: "8" }).error, "none"); // combined label is not an option
  assert.equal(resolveCatalogueEntry(SECOND, { unit: "bundle", style: "Wavy", length: "8" }).error, "none");
  assert.equal(resolveCatalogueEntry(SINGLE, { unit: "100g_piece", style: "Hacked", length: "16" }).error, "none");
});

test("ambiguous catalogues are refused, not guessed", () => {
  const dup = [e("Curly", "kg", "8", 1), e("Curly Deluxe", "kg", "8", 2)];
  assert.equal(resolveCatalogueEntry(dup, { unit: "kg", style: "Curly", length: "8" }).error, "ambiguous");
});
