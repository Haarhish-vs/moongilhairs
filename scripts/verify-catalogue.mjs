// End-to-end checks for the price catalogue against the real Supabase project and a local dev server.
// Temporarily edits ONE price row and ALWAYS restores it (including updated_at) afterwards.
// Temporary test customer/order/order-item rows are marked "ZZ-TEST" and deleted at the end.
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import bcrypt from "bcryptjs";
import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { SOURCE, SOURCE_TOTAL } from "../tests/fixtures/catalogue-source.js";
import { findActivePrice } from "../src/lib/catalogue/lookup.js";

nextEnv.loadEnvConfig(process.cwd());
let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); if (!ok) failed++; };

const pw = crypto.randomBytes(12).toString("base64url");
const hash = await bcrypt.hash(pw, 10);
const email = process.env.ADMIN_EMAIL;
const PORT = 3100, BASE = `http://localhost:${PORT}`;
const TAG = "ZZ-TEST " + crypto.randomBytes(3).toString("hex");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

const start = (extraEnv = {}) =>
  spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORT)], {
    stdio: "ignore", env: { ...process.env, ADMIN_PASSWORD_HASH: hash, NEXT_DIST_DIR: ".next-verify", ...extraEnv },
  });
const stop = (p) => spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
async function ready() { for (let i = 0; i < 90; i++) { try { await fetch(BASE + "/login"); return; } catch { await new Promise((r) => setTimeout(r, 1000)); } } }
async function login() {
  const res = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: pw }) });
  return (res.headers.get("set-cookie") || "").split(";")[0];
}

const created = { customer: null, order: null, item: null };
let original = null; // full original row of the price we edit
let server = start();

try {
  await ready();
  const cookie = await login();
  const api = (path, { method = "GET", body, headers = {}, auth = true } = {}) =>
    fetch(BASE + path, { method, redirect: "manual", headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(auth ? { cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const json = (r) => r.json();
  const fakeId = crypto.randomUUID();

  // 9. unauthorized
  const un = await Promise.all([
    api("/api/catalogue/categories", { auth: false }),
    api(`/api/catalogue/categories/${fakeId}/prices`, { auth: false }),
    api(`/api/catalogue/prices/${fakeId}`, { method: "PATCH", body: { price_usd: 1 }, auth: false }),
  ]);
  check("9 unauthorized API requests rejected (401 x3)", un.every((r) => r.status === 401), un.map((r) => r.status).join(","));
  let r = await fetch(BASE + "/catalogue", { redirect: "manual" });
  check("unauthenticated /catalogue page redirects to /login", r.status >= 300 && r.status < 400);

  // 1. categories
  r = await api("/api/catalogue/categories"); let j = await json(r);
  const cats = j.data.categories;
  const expectedNames = SOURCE.map((s) => s.name).sort();
  check("1 all seven categories load, no extras", r.status === 200 && cats.length === 7 && JSON.stringify(cats.map((c) => c.name).sort()) === JSON.stringify(expectedNames), cats.map((c) => c.name).join(" | "));
  check("category shows active price count + subtypes", cats.every((c) => c.activePriceCount > 0 && c.subtypes.length > 0));
  check("active price counts total 127", cats.reduce((n, c) => n + c.activePriceCount, 0) === SOURCE_TOTAL);

  // 2. every price through the API vs supplied catalogue
  let verified = 0; const mismatches = [];
  const catIdBySlug = Object.fromEntries(cats.map((c) => [c.slug, c.id]));
  for (const src of SOURCE) {
    const res = await json(await api(`/api/catalogue/categories/${catIdBySlug[src.slug]}/prices`));
    const rows = res.data.prices;
    for (const s of src.prices) {
      const m = rows.find((p) => p.subtype === s.subtype && p.length === s.length && p.unit === s.unit);
      if (!m) mismatches.push(`missing ${src.name}/${s.subtype}/${s.length}`);
      else if (m.priceUsd !== s.price || !m.isActive) mismatches.push(`${src.name}/${s.subtype}/${s.length}: api ${m.priceUsd} vs ${s.price}`);
      else verified++;
    }
    if (rows.length !== src.prices.length) mismatches.push(`${src.name}: ${rows.length} rows, expected ${src.prices.length}`);
  }
  check(`2 all ${SOURCE_TOTAL} price entries verified via API against the supplied catalogue`, verified === SOURCE_TOTAL && mismatches.length === 0, `${verified}/${SOURCE_TOTAL} ${mismatches.join("; ")}`);

  // 3-5 filters/search
  const raw = catIdBySlug["raw-double-drawn-hair"], single = catIdBySlug["single-drawn-hair"], bulk = catIdBySlug["blonde-613-bulk-hair"];
  const get = async (id, qs) => (await json(await api(`/api/catalogue/categories/${id}/prices?${qs}`))).data;
  let d = await get(single, `subtype=${encodeURIComponent("Curly")}`);
  check("3 subtype filter (Single Drawn / Curly -> 12 rows, all Curly)", d.prices.length === 12 && d.prices.every((p) => p.subtype === "Curly"));
  d = await get(single, "length=24");
  check("4 length filter (24 -> one row per subtype)", d.prices.length === 2 && d.prices.every((p) => p.length === "24"));
  d = await get(raw, "q=1050");
  check("5 price search (1050 -> Raw Straight 20)", d.prices.length === 1 && d.prices[0].subtype === "Straight" && d.prices[0].length === "20");
  d = await get(bulk, "q=19-22");
  check("search by length range label", d.prices.length === 1 && d.prices[0].priceUsd === 950);
  d = await get(raw, "q=curly&length=8");
  check("combined search + length filter (Curly 8: $350 per kg and $35 per bundle)", d.prices.length === 2 && d.prices.map((p) => `${p.unit}=${p.priceUsd}`).sort().join() === "bundle=35,kg=350");
  d = await get(single, "q=zzzz");
  check("no-match search returns empty list", d.prices.length === 0 && d.total === 24);
  check("rows sorted by subtype then numeric length", (await get(single, "subtype=Curly")).prices.map((p) => Number(p.length)).join() === "10,12,14,16,18,20,22,24,26,28,30,32");
  check("API returns USD numeric prices + units for labels", (await get(raw, "")).prices.every((p) => typeof p.priceUsd === "number" && (p.unit === "kg" || p.unit === "bundle")));

  // 404s
  r = await api(`/api/catalogue/categories/${fakeId}/prices`); check("unknown category -> 404", r.status === 404);
  r = await api("/api/catalogue/categories/nope/prices"); check("malformed category id -> 404", r.status === 404);
  r = await api(`/api/catalogue/prices/${fakeId}`, { method: "PATCH", body: { price_usd: 1 } }); check("unknown price id -> 404", r.status === 404);
  r = await api("/api/catalogue/prices/nope", { method: "PATCH", body: { price_usd: 1 } }); check("malformed price id -> 404", r.status === 404);

  // choose a target price: Single Drawn / Straight & Wavy / 10 ($40)
  original = (await db.from("hair_prices").select("*").eq("category_id", single).eq("subtype", "Straight & Wavy").eq("length_label", "10").single()).data;
  const pid = original.id;
  const patch = (body, extra = {}) => api(`/api/catalogue/prices/${pid}`, { method: "PATCH", body, ...extra });
  const row = async () => (await db.from("hair_prices").select("*").eq("id", pid).single()).data;

  // validation
  const bad = [[{ price_usd: -1 }, "negative"], [{ price_usd: "abc" }, "non-numeric"], [{ price_usd: 10.555 }, "3 decimals"], [{ price_usd: 1e9 }, "too large"], [{ price_usd: "" }, "empty string"],
    [{ price_usd: null }, "null"], [{}, "empty body"], [{ subtype: "Hacked" }, "subtype change"], [{ length_label: "99" }, "length change"], [{ unit: "kg" }, "unit change"], [{ category_id: fakeId }, "category change"], [{ price_usd: 50, id: fakeId }, "extra field"]];
  for (const [body, label] of bad) {
    r = await patch(body);
    check(`PATCH rejects ${label} (400)`, r.status === 400, `got ${r.status}`);
  }
  r = await patch({ price_usd: 50 }, { headers: { Origin: "https://evil.example" } }); check("cross-origin PATCH rejected (403)", r.status === 403);
  check("rejected requests changed nothing", Number((await row()).price_usd) === Number(original.price_usd));

  // 7. edit persists
  await new Promise((res) => setTimeout(res, 1100));
  r = await patch({ price_usd: "41.50" }); j = await json(r);
  let now = await row();
  check("7 price edit persists in Supabase (40 -> 41.50)", r.status === 200 && Number(now.price_usd) === 41.5 && j.data.previous.priceUsd === 40 && j.data.price.priceUsd === 41.5 && j.data.changed);
  check("only price/updated_at changed (subtype, length, unit, category, active, created_at intact)",
    now.subtype === original.subtype && now.length_label === original.length_label && now.unit === original.unit && now.category_id === original.category_id && now.is_active === original.is_active && now.created_at === original.created_at && new Date(now.updated_at) > new Date(original.updated_at));
  r = await patch({ price_usd: 41.5 }); j = await json(r);
  check("saving an identical price is a no-op (changed:false)", r.status === 200 && j.data.changed === false);
  r = await patch({ price_usd: 0 });
  check("zero is an allowed non-negative price", r.status === 200 && Number((await row()).price_usd) === 0);

  // 10. historical order item snapshot stays unchanged
  const cust = (await db.from("customers").insert({ name: `${TAG} Customer`, phone: "5550100" }).select().single()).data; created.customer = cust.id;
  const ord = (await db.from("orders").insert({ order_number: `${TAG.replace(/ /g, "")}-1`, customer_id: cust.id, order_date: "2026-12-22", status: "pending" }).select().single()).data; created.order = ord.id;
  const item = await db.from("order_items").insert({ order_id: ord.id, category_id: single, hair_price_id: pid, item_description: "ZZ-TEST snapshot", subtype: original.subtype, length_label: original.length_label, unit: original.unit, quantity: 2, unit_price_usd: 40, line_total_usd: 80 }).select().single();
  if (item.error) console.log("ORDER ITEM INSERT ERROR:", item.error.message);
  created.item = item.data?.id;
  await patch({ price_usd: 99.99 });
  const snap = (await db.from("order_items").select("unit_price_usd, line_total_usd").eq("id", created.item).single()).data;
  check("10 existing order item price is unchanged after a catalogue price edit", Number(snap.unit_price_usd) === 40 && Number(snap.line_total_usd) === 80 && Number((await row()).price_usd) === 99.99, JSON.stringify(snap));

  // 8 + lookup: inactive prices are not selectable
  const crit = { categoryId: single, subtype: "Straight & Wavy", length: "10", unit: "100g_piece" };
  let found = await findActivePrice(db, crit);
  check("lookup: exact active match returns the current price", found?.id === pid && found.priceUsd === 99.99, JSON.stringify(found));
  check("lookup by category slug works", (await findActivePrice(db, { categorySlug: "single-drawn-hair", subtype: "Curly", length: 32, unit: "100g_piece" }))?.priceUsd === 170);
  check("lookup: wrong unit / length / subtype return null", (await findActivePrice(db, { ...crit, unit: "kg" })) === null && (await findActivePrice(db, { ...crit, length: "11" })) === null && (await findActivePrice(db, { ...crit, subtype: "Nope" })) === null);
  check("lookup: incomplete criteria return null", (await findActivePrice(db, { categoryId: single })) === null);
  r = await patch({ is_active: false }); j = await json(r);
  check("8 deactivating a price works (200, is_active false in DB)", r.status === 200 && (await row()).is_active === false && j.data.price.isActive === false);
  check("8 inactive price is NOT returned by lookup", (await findActivePrice(db, crit)) === null);
  d = await get(single, "status=active");
  check("8 status=active excludes it; category active count drops to 23", d.prices.length === 23 && !d.prices.some((p) => p.id === pid) && (await json(await api("/api/catalogue/categories"))).data.categories.find((c) => c.id === single).activePriceCount === 23);
  d = await get(single, "status=inactive");
  check("status=inactive lists it so it can be re-activated", d.prices.length === 1 && d.prices[0].id === pid);
  r = await patch({ is_active: true });
  check("re-activating works and lookup finds it again", r.status === 200 && (await findActivePrice(db, crit))?.id === pid);

  // pages
  for (const p of ["/catalogue", `/catalogue/${single}`]) { r = await api(p); check(`page ${p.replace(single, "[categoryId]")} loads (200)`, r.status === 200); }
  const text = await (await api("/api/catalogue/categories")).text();
  check("responses contain no secrets", !/sb_secret|service_role|ADMIN_SESSION/i.test(text));

  // db failure
  stop(server); await new Promise((res) => setTimeout(res, 4000));
  server = start({ SUPABASE_SECRET_KEY: "sb_secret_invalid_for_failure_test" }); await ready();
  const cookieB = await login();
  r = await fetch(BASE + "/api/catalogue/categories", { headers: { cookie: cookieB } }); const body = await r.text();
  check("database failure returns safe 503", r.status === 503 && !/invalid|sb_secret|supabase|postgres|JWT/i.test(body), body);
} catch (e) {
  console.log("FAIL  unexpected error:", e.message); failed++;
} finally {
  // Always clean up: temp rows first, then restore the edited price exactly as it was.
  if (created.item) await db.from("order_items").delete().eq("id", created.item);
  if (created.order) await db.from("orders").delete().eq("id", created.order);
  if (created.customer) await db.from("customers").delete().eq("id", created.customer);
  if (original) {
    await db.from("hair_prices").update({ price_usd: original.price_usd, is_active: original.is_active, updated_at: original.updated_at }).eq("id", original.id);
  }
  stop(server);
  const restored = original ? (await db.from("hair_prices").select("*").eq("id", original.id).single()).data : null;
  check("cleanup: edited price restored exactly (price, active, updated_at)", !original || (Number(restored.price_usd) === Number(original.price_usd) && restored.is_active === original.is_active && restored.updated_at === original.updated_at));
  const leftC = (await db.from("customers").select("id", { count: "exact", head: true }).ilike("name", `${TAG}%`)).count;
  check("cleanup: temporary test rows removed", leftC === 0);
  const data = spawnSync(process.execPath, ["scripts/verify-catalogue-data.mjs"], { encoding: "utf8" });
  check("final: database still matches the supplied catalogue (127/127)", data.status === 0, data.stdout.split("\n").find((l) => l.startsWith("Prices verified")) ?? "");
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll catalogue checks passed");
process.exit(failed ? 1 : 0);
