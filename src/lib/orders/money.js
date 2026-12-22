// Exact money / quantity arithmetic for orders, shared by the browser (live summary) and the server.
//
// Nothing here uses floating-point math on money:
//   - prices and amounts are parsed from decimal text into integer CENTS,
//   - quantities are parsed into integer THOUSANDTHS (kg allows 3 decimals),
//   - line total (cents) = round_half_up(quantityMilli * priceCents / 1000), all in integers.
// The database function applies the same rule: round(quantity * unit_price, 2).

export const MAX_QUANTITY = 10000;
export const MAX_MONEY_CENTS = 99999999; // $999,999.99
export const WHOLE_NUMBER_UNITS = ["100g_piece", "bundle", "piece"]; // kg is the only decimal unit

const asText = (v) => (typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : typeof v === "string" ? v.trim() : "");

/** "12.5" | 12.5 -> 1250 cents; null when not a valid non-negative USD amount with <= 2 decimals. */
export function parseMoneyCents(value) {
  const t = asText(value);
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || 0);
  return cents <= MAX_MONEY_CENTS ? cents : null;
}

/** Quantity -> { milli } or { error }. Whole numbers only for piece/bundle units, up to 3 decimals for kg. */
export function parseQuantity(unit, value) {
  const t = asText(value);
  if (t === "") return { error: "Enter a quantity" };
  const m = /^(\d+)(?:\.(\d+))?$/.exec(t);
  if (!m) return { error: "Quantity must be a positive number" };
  const frac = m[2] ?? "";
  if (WHOLE_NUMBER_UNITS.includes(unit)) {
    if (/[1-9]/.test(frac)) return { error: "Quantity must be a whole number for this product" };
  } else if (frac.replace(/0+$/, "").length > 3) {
    return { error: "Up to 3 decimal places are allowed" };
  }
  const milli = Number(m[1]) * 1000 + Number(frac.slice(0, 3).padEnd(3, "0"));
  if (milli <= 0) return { error: "Quantity must be greater than zero" };
  if (milli > MAX_QUANTITY * 1000) return { error: `Quantity cannot exceed ${MAX_QUANTITY.toLocaleString("en-US")}` };
  return { milli };
}

/** Integer cents for quantityMilli * priceCents / 1000, rounded half up. */
export function lineTotalCents(qtyMilli, priceCents) {
  const x = qtyMilli * priceCents + 500;
  return (x - (x % 1000)) / 1000;
}

/** Quantity as an exact decimal string for the database, e.g. 2500 -> "2.5", 3000 -> "3". */
export function milliToDecimal(milli) {
  const whole = Math.floor(milli / 1000);
  const frac = String(milli % 1000).padStart(3, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
}

export const centsToDollars = (cents) => cents / 100;

/**
 * items: [{ qtyMilli, priceCents }]. Returns every figure in integer cents.
 *   subtotal = sum(line totals); total = subtotal + shipping; balance = total - paid
 */
export function orderTotals(items, shippingCents = 0, paidCents = 0) {
  const lines = items.map((i) => lineTotalCents(i.qtyMilli, i.priceCents));
  const subtotal = lines.reduce((a, b) => a + b, 0);
  const total = subtotal + shippingCents;
  return { lines, subtotal, shipping: shippingCents, total, paid: paidCents, balance: total - paidCents };
}

/** Invoice status for an amount paid: unpaid | partially_paid | paid. */
export function invoiceStatus(totalCents, paidCents) {
  if (paidCents <= 0) return "unpaid";
  return paidCents >= totalCents ? "paid" : "partially_paid";
}
