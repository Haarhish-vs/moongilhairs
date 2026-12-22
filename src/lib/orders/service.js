import "server-only";
import { ApiError } from "@/lib/api";
import { lengthSortKey } from "@/lib/catalogue/units.js";
import { CATEGORY_ORDER_INDEX } from "@/lib/catalogue/service";
import { resolveEntry as resolveCatalogueEntry } from "./styles.js";
import { parseMoneyCents, parseQuantity, milliToDecimal, orderTotals, invoiceStatus } from "./money.js";

const dbError = () => new ApiError(503, "DATABASE_ERROR", "The database is temporarily unavailable");
const fieldFail = (fields) => new ApiError(400, "VALIDATION_ERROR", "Please correct the highlighted fields", fields);

/** Active categories with their active prices, for the dependent dropdowns (2 queries). */
export async function listPriceOptions(supabase) {
  const [cats, prices] = await Promise.all([
    supabase.from("hair_categories").select("id, name, slug").eq("is_active", true),
    supabase.from("hair_prices").select("id, category_id, subtype, length_label, unit, price_usd").eq("is_active", true),
  ]);
  if (cats.error || prices.error) throw dbError();

  const categories = [...cats.data]
    .sort((a, b) => CATEGORY_ORDER_INDEX(a.slug) - CATEGORY_ORDER_INDEX(b.slug) || a.name.localeCompare(b.name))
    .map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      prices: prices.data
        .filter((p) => p.category_id === c.id)
        .map((p) => ({ id: p.id, subtype: p.subtype, length: p.length_label, unit: p.unit, priceUsd: Number(p.price_usd) }))
        .sort((a, b) => a.subtype.localeCompare(b.subtype) || lengthSortKey(a.length) - lengthSortKey(b.length)),
    }))
    .filter((c) => c.prices.length > 0);
  return { categories };
}

/**
 * Validates and prices an order from the CURRENT database state, then saves it atomically through the
 * create_order_with_invoice database function (order + items + invoice + optional payment in one
 * transaction). Nothing the browser calculated is trusted: prices come from hair_prices.
 */
export async function createOrder(supabase, input) {
  const fields = {};

  // 1. customer must exist
  const customer = await supabase.from("customers").select("id, name").eq("id", input.customer_id).maybeSingle();
  if (customer.error) throw dbError();
  if (!customer.data) fields.customer_id = "Customer not found";

  // 2. resolve every item against the CURRENT active catalogue from category + unit + style + length.
  //    The browser never supplies a price or a price id: the server finds the single matching active entry
  //    itself, then checks the quantity against that entry's unit.
  const categoryIds = [...new Set(input.items.map((i) => i.category_id))];
  const priceRes = await supabase
    .from("hair_prices")
    .select("id, category_id, subtype, length_label, unit, price_usd, is_active, hair_categories(is_active)")
    .in("category_id", categoryIds)
    .eq("is_active", true);
  if (priceRes.error) throw dbError();
  const activeByCategory = new Map();
  for (const p of priceRes.data) {
    const cat = Array.isArray(p.hair_categories) ? p.hair_categories[0] : p.hair_categories;
    if (!cat?.is_active) continue;
    const list = activeByCategory.get(p.category_id) ?? [];
    list.push({ id: p.id, subtype: p.subtype, length: p.length_label, unit: p.unit, priceUsd: p.price_usd });
    activeByCategory.set(p.category_id, list);
  }

  const priced = [];
  input.items.forEach((item, idx) => {
    const { entry, error } = resolveCatalogueEntry(activeByCategory.get(item.category_id) ?? [], item);
    if (!entry) {
      fields[`items.${idx}`] =
        error === "ambiguous"
          ? "More than one catalogue price matches this selection. Please contact support."
          : "No active catalogue price exists for this category, unit, style and length. Please reselect the item.";
      return;
    }
    const q = parseQuantity(entry.unit, item.quantity);
    if (q.error) {
      fields[`items.${idx}.quantity`] = q.error;
      return;
    }
    priced.push({ hair_price_id: entry.id, style: item.style, qtyMilli: q.milli, priceCents: Math.round(Number(entry.priceUsd) * 100) });
  });

  // 3. shipping and initial payment
  const shippingCents = input.shipping_usd === undefined || input.shipping_usd === "" ? 0 : parseMoneyCents(input.shipping_usd);
  if (shippingCents === null) fields.shipping_usd = "Enter a valid USD amount with up to 2 decimals";
  let paidCents = 0;
  if (input.initial_payment) {
    paidCents = parseMoneyCents(input.initial_payment.amount_usd);
    if (paidCents === null) fields.initial_payment = "Enter a valid USD amount with up to 2 decimals";
  }
  if (Object.keys(fields).length) throw fieldFail(fields);

  const totals = orderTotals(priced, shippingCents, paidCents);
  if (paidCents > totals.total) throw fieldFail({ initial_payment: "The initial payment cannot exceed the order total" });

  // 4. one atomic database call
  const payload = {
    customer_id: input.customer_id,
    order_date: input.order_date ?? null,
    notes: input.notes ?? null,
    shipping_usd: (shippingCents / 100).toFixed(2),
    initial_payment: paidCents > 0 ? { amount_usd: (paidCents / 100).toFixed(2), method: input.initial_payment.method ?? null } : null,
    items: priced.map((i) => ({ hair_price_id: i.hair_price_id, quantity: milliToDecimal(i.qtyMilli), style: i.style })),
  };
  const { data, error } = await supabase.rpc("create_order_with_invoice", { p: payload });
  if (error) throw mapRpcError(error);

  // 5. sanity-check the database's totals against ours (never silently diverge)
  const inv = data.invoice;
  if (Math.round(Number(inv.total_usd) * 100) !== totals.total || Math.round(Number(inv.balance_due_usd) * 100) !== totals.balance) {
    console.error("[orders] total mismatch between server calculation and database function");
  }

  return {
    order: { id: data.order.id, orderNumber: data.order.order_number, status: data.order.status, orderDate: data.order.order_date },
    customer: { id: customer.data.id, name: customer.data.name },
    invoice: {
      id: inv.id,
      invoiceNumber: inv.invoice_number,
      subtotal: Number(inv.subtotal_usd),
      shipping: Number(inv.shipping_usd),
      total: Number(inv.total_usd),
      paid: Number(inv.amount_paid_usd),
      balance: Number(inv.balance_due_usd),
      status: inv.status,
      expectedStatus: invoiceStatus(totals.total, totals.paid),
    },
    itemCount: priced.length,
  };
}

function mapRpcError(error) {
  const msg = String(error.message ?? "");
  if (error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(msg)) {
    return new ApiError(503, "NOT_CONFIGURED", "Order saving isn’t set up yet: the database function create_order_with_invoice is not installed.");
  }
  const m = /ORDER_ERR:([A-Z_]+)/.exec(msg);
  if (m) {
    const code = m[1];
    if (code === "CUSTOMER_NOT_FOUND") return fieldFail({ customer_id: "Customer not found" });
    if (code === "PRICE_UNAVAILABLE") return fieldFail({ items: "A selected price is no longer available. Please reselect the items." });
    if (code === "INVALID_QUANTITY") return fieldFail({ items: "A quantity is not valid for its unit." });
    if (code === "PAYMENT_EXCEEDS_TOTAL") return fieldFail({ initial_payment: "The initial payment cannot exceed the order total" });
    return fieldFail({ _form: "The order could not be saved. Please check the details." });
  }
  return dbError();
}
