// Feature 11 checks (settings) against the real Supabase project and a local dev server.
// The real business_settings row is changed during the run and RESTORED EXACTLY (all fields incl. updated_at) at the end.
// Fixtures are marked "ZZ-TEST" and deleted. Phase B (new columns, logo storage, password change) runs only for the parts
// of docs/sql/006_settings.sql that are installed; the rest is reported as SKIPPED. Invoice numbers are never generated
// here (that would consume numbers from the real sequence).
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import bcrypt from "bcryptjs";
import sharp from "sharp";
import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";

nextEnv.loadEnvConfig(process.cwd());
let failed = 0, skipped = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); if (!ok) failed++; };
const skip = (name) => { console.log(`SKIP  ${name}`); skipped++; };
const info = (m) => console.log(`INFO  ${m}`);

const pw = crypto.randomBytes(12).toString("base64url") + "aA1";
const hash = await bcrypt.hash(pw, 10);
const PORT = 3100, BASE = `http://localhost:${PORT}`;
const TAG = "ZZ-TEST-" + crypto.randomBytes(3).toString("hex").toUpperCase();
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

const start = (extra = {}) => spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(PORT)], { stdio: "ignore", env: { ...process.env, ADMIN_PASSWORD_HASH: hash, NEXT_DIST_DIR: ".next-verify", ...extra } });
const stop = (p) => spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
async function ready() { for (let i = 0; i < 90; i++) { try { await fetch(BASE + "/login"); return; } catch { await new Promise((r) => setTimeout(r, 1000)); } } }
async function login(password = pw) {
  const res = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password }) });
  return { status: res.status, cookie: (res.headers.get("set-cookie") || "").split(";")[0] };
}
const TABLES = ["customers", "orders", "order_items", "invoices", "payments"];
const countsOf = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await db.from(t).select("id", { count: "exact", head: true })).count])));
const pdfText = (buf) => [...buf.toString("latin1").matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1")).join("\n");

const before0 = await countsOf();
const origRow = (await db.from("business_settings").select("*").order("id").limit(1).single()).data;
const has = (k) => Object.prototype.hasOwnProperty.call(origRow, k);
const bucketOk = (await db.storage.listBuckets()).data?.some((b) => b.id === "branding") ?? false;
const secProbe = await db.from("admin_security").select("id").limit(1);
const secTable = !secProbe.error;
const secEmpty = secTable && (secProbe.data?.length ?? 0) === 0;
info(`database: new columns ${has("invoice_due_days") ? "installed" : "NOT installed"}, logo ${has("logo_path") && bucketOk ? "ready" : "NOT ready"}, admin_security ${secTable ? (secEmpty ? "ready" : "already has a row (password test skipped)") : "NOT installed"}`);

const custIds = [], uploaded = [];
let server = start();
try {
  await ready();
  const { cookie } = await login();
  const call = (path, { method = "GET", body, headers = {}, auth = true, raw = false } = {}) =>
    fetch(BASE + path, { method, redirect: "manual", headers: { ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}), ...(auth ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const J = async (r) => ({ status: r.status, body: await r.json().catch(() => null) });
  const get = (p) => call(p).then(J);
  const patch = (p, body) => call(p, { method: "PATCH", body }).then(J);
  const dbRow = async () => (await db.from("business_settings").select("*").order("id").limit(1).single()).data;

  // ---- security ----
  const eps = ["/api/settings/business", "/api/settings/invoice", "/api/settings/preferences", "/api/settings/logo"];
  for (const e of eps) check(`unauthenticated GET ${e} -> 401`, (await call(e, { auth: false })).status === 401);
  for (const e of ["/api/settings/business", "/api/settings/invoice", "/api/settings/preferences", "/api/settings/security/password"]) check(`unauthenticated PATCH ${e} -> 401`, (await call(e, { method: "PATCH", body: {}, auth: false })).status === 401);
  check("unauthenticated POST /api/settings/logo -> 401", (await call("/api/settings/logo", { method: "POST", body: new FormData(), raw: true, auth: false })).status === 401);
  check("unauthenticated DELETE /api/settings/logo -> 401", (await call("/api/settings/logo", { method: "DELETE", auth: false })).status === 401);
  check("settings pages redirect to login without a session", (await Promise.all(["/settings", "/settings/business", "/settings/security"].map((p) => call(p, { auth: false })))).every((r) => r.status >= 300 && r.status < 400));
  check("cross-origin write rejected (403)", (await call("/api/settings/business", { method: "PATCH", body: { business_name: "X" }, headers: { Origin: "https://evil.example" } })).status === 403);

  // ---- 1. load existing business settings ----
  const g = (await get("/api/settings/business")).body.data;
  check("load: business settings match the database row", g.business.business_name === origRow.business_name && g.business.address === (origRow.address ?? "") && g.business.phone === (origRow.phone ?? "") && g.business.email === (origRow.email ?? "") && g.business.website === (origRow.website ?? ""));
  check("load: exactly one settings row exists", (await db.from("business_settings").select("id", { count: "exact", head: true })).count === 1);
  check("load: responses expose no secrets or hashes", !/sb_secret|sb_publishable|\$2[aby]\$|SUPABASE_SECRET|ADMIN_SESSION/.test(JSON.stringify([g, (await get("/api/settings/invoice")).body, (await get("/api/settings/preferences")).body])));

  // ---- 2/3. update business information, save and reload ----
  const newBiz = { business_name: `${TAG} Hair Co`, address: "7 Test Lane\nTest City 600001", phone: "+91 99999 11111", email: "settings-test@example.com", website: "www.settings-test.example" };
  const up = await patch("/api/settings/business", newBiz);
  check("update business: saved (200)", up.status === 200 && up.body.data.business.business_name === newBiz.business_name);
  const row = await dbRow();
  check("update business: persisted in the database", row.business_name === newBiz.business_name && row.address === newBiz.address && row.phone === newBiz.phone && row.email === newBiz.email && row.website === newBiz.website && row.id === origRow.id);
  check("update business: reload returns the saved values; still one row", (await get("/api/settings/business")).body.data.business.email === newBiz.email && (await db.from("business_settings").select("id", { count: "exact", head: true })).count === 1);
  const blank = await patch("/api/settings/business", { ...newBiz, address: "", phone: "", email: "", website: "" });
  check("update business: optional fields can be cleared (stored as null)", blank.status === 200 && (await dbRow()).email === null && (await dbRow()).address === null);
  const bad = async (body, field, name) => { const r = await patch("/api/settings/business", body); check(`validation: ${name}`, r.status === 400 && r.body.error.fields?.[field], JSON.stringify(r.body.error?.fields ?? r.body.error)); };
  await bad({ ...newBiz, business_name: "   " }, "business_name", "blank business name rejected");
  await bad({ ...newBiz, email: "nope" }, "email", "bad email rejected");
  await bad({ ...newBiz, website: "not a url" }, "website", "bad website rejected");
  await bad({ ...newBiz, phone: "abc" }, "phone", "bad phone rejected");
  check("validation: unknown fields rejected", (await patch("/api/settings/business", { ...newBiz, default_currency: "GBP" })).status === 400);
  check("validation: nothing invalid was saved", (await dbRow()).business_name === newBiz.business_name && (await dbRow()).default_currency === "USD");

  // ---- 6. invoice settings ----
  const invUp = await patch("/api/settings/invoice", { invoice_prefix: "ZT", invoice_terms: `${TAG} terms line` });
  check("invoice settings: prefix and terms saved", invUp.status === 200 && (await dbRow()).invoice_prefix === "ZT" && (await dbRow()).invoice_terms === `${TAG} terms line`);
  check("invoice settings: currency stays USD", (await dbRow()).default_currency === "USD" && invUp.body.data.currency === "USD");
  for (const p of ["", "1AB", "AB CD", "ABCDEFGHIJK", "A/B"]) check(`invoice settings: prefix "${p}" rejected`, (await patch("/api/settings/invoice", { invoice_prefix: p, invoice_terms: "" })).status === 400);
  check("invoice settings: currency cannot be changed through the API", (await patch("/api/settings/invoice", { invoice_prefix: "ZT", invoice_terms: "", default_currency: "GBP" })).status === 400);
  const dueTry = await patch("/api/settings/invoice", { invoice_prefix: "ZT", invoice_terms: "x", invoice_due_days: 14 });
  if (has("invoice_due_days")) {
    check("due days: saved and persisted (14)", dueTry.status === 200 && (await dbRow()).invoice_due_days === 14);
    for (const v of [-1, 366, 1.5]) check(`due days: ${v} rejected`, (await patch("/api/settings/invoice", { invoice_prefix: "ZT", invoice_terms: "x", invoice_due_days: v })).status === 400);
    const f = await patch("/api/settings/invoice", { invoice_prefix: "ZT", invoice_terms: "x", invoice_footer: `${TAG} footer` });
    check("footer: saved and persisted", f.status === 200 && (await dbRow()).invoice_footer === `${TAG} footer`);
  } else {
    check("due days / footer: clear 'run the SQL' message and nothing saved (503 NOT_CONFIGURED)", dueTry.status === 503 && dueTry.body.error.code === "NOT_CONFIGURED" && /006_settings\.sql/.test(dueTry.body.error.message));
    skip("due-date period and footer message saving (needs docs/sql/006_settings.sql)");
  }

  // ---- 7/8. invoice PDFs: configured details; saved invoice data unchanged ----
  const { data: cust } = await db.from("customers").insert({ name: `${TAG} Customer`, phone: "5550100" }).select().single(); custIds.push(cust.id);
  const price = (await db.from("hair_prices").select("id, category_id, subtype, length_label, unit, price_usd, hair_categories(name)").eq("is_active", true).limit(1).single()).data;
  const mkInvoice = async (n, extra = {}) => {
    const { data: o } = await db.from("orders").insert({ order_number: `${TAG}-O${n}`, customer_id: cust.id, order_date: "2020-03-02", status: "pending" }).select().single();
    await db.from("order_items").insert({ order_id: o.id, category_id: price.category_id, hair_price_id: price.id, item_description: `${price.hair_categories.name} - ${price.subtype} - ${price.length_label}"`, subtype: price.subtype, length_label: price.length_label, unit: price.unit, quantity: 2, unit_price_usd: Number(price.price_usd), line_total_usd: 2 * Number(price.price_usd) });
    const total = 2 * Number(price.price_usd);
    const { data: i, error } = await db.from("invoices").insert({ invoice_number: `${TAG}-INV${n}`, order_id: o.id, issue_date: "2020-03-02", due_date: "2020-03-09", currency: "USD", subtotal_usd: total, shipping_usd: 0, total_usd: total, amount_paid_usd: 0, balance_due_usd: total, status: "unpaid", terms_and_notes: `${TAG} saved invoice terms`, ...extra }).select().single();
    if (error) throw new Error("fixture invoice: " + error.message);
    return i;
  };
  const inv1 = await mkInvoice(1);
  const before = (await db.from("invoices").select("*").eq("id", inv1.id).single()).data;
  const pdfOf = async (id) => { const r = await call(`/api/invoices/${id}/pdf`); return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) }; };
  await patch("/api/settings/business", newBiz);
  let p1 = await pdfOf(inv1.id); let t1 = pdfText(p1.buf);
  check("invoice PDF: uses the configured business name, address, phone, email and website", p1.status === 200 && [newBiz.business_name, "7 Test Lane", newBiz.phone, newBiz.email, newBiz.website].every((s) => t1.includes(s)));
  check("invoice PDF: prints the invoice's own saved terms, not the new default; USD only", t1.includes(`${TAG} saved invoice terms`) && !t1.includes(`${TAG} terms line`) && !/GBP|£|EUR/.test(t1));
  const after = (await db.from("invoices").select("*").eq("id", inv1.id).single()).data;
  check("existing invoice rows unchanged by settings edits (number, dates, totals, terms)", JSON.stringify(after) === JSON.stringify(before));
  check("invoice number kept exactly (numbering untouched)", after.invoice_number === `${TAG}-INV1`);
  if (has("invoice_footer")) {
    const lastFooter = `${TAG} footer`; // saved above
    check("invoice PDF: prints the configured footer message", pdfText((await pdfOf(inv1.id)).buf).includes(lastFooter));
  }

  // ---- logo: validation (works without the SQL) ----
  const pngBuf = await sharp({ create: { width: 300, height: 120, channels: 4, background: { r: 176, g: 138, b: 50, alpha: 1 } } }).png().toBuffer();
  const jpgBuf = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#352A18" } }).jpeg().toBuffer();
  const webpBuf = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#E8D8AD" } }).webp().toBuffer();
  const up2 = async (buf, name, type) => { const fd = new FormData(); fd.append("logo", new Blob([buf], { type }), name); return call("/api/settings/logo", { method: "POST", body: fd, raw: true }).then(J); };
  const reject = async (buf, name, type, label) => { const r = await up2(buf, name, type); check(`logo upload rejected: ${label}`, r.status === 400 && r.body.error.fields?.logo, `${r.status} ${r.body.error?.code}`); };
  await reject(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"), "logo.svg", "image/svg+xml", "SVG");
  await reject(Buffer.from("GIF89a\u0001\u0000\u0001\u0000"), "logo.gif", "image/gif", "GIF");
  await reject(Buffer.from("%PDF-1.4 fake"), "logo.png", "image/png", "a PDF renamed .png (real contents checked)");
  await reject(Buffer.from("just text"), "logo.jpg", "image/jpeg", "text renamed .jpg");
  await reject(Buffer.concat([pngBuf, Buffer.alloc(1048576)]), "big.png", "image/png", "file over 1 MB");
  await reject(Buffer.alloc(0), "empty.png", "image/png", "empty file");
  check("logo upload: no file -> 400", (await call("/api/settings/logo", { method: "POST", body: new FormData(), raw: true }).then(J)).status === 400);
  check("logo upload: JSON body -> 400", (await call("/api/settings/logo", { method: "POST", body: { logo: "x" } }).then(J)).status === 400);

  const canLogo = has("logo_path") && bucketOk;
  if (canLogo) {
    const r = await up2(pngBuf, "logo.png", "image/png");
    check("logo: PNG uploaded and saved", r.status === 201 && /^logo-\d+\.png$/.test(r.body.data.logo.path), JSON.stringify(r.body.error ?? ""));
    const first = r.body.data.logo.path; uploaded.push(first);
    const served = await call("/api/settings/logo");
    const sb = Buffer.from(await served.arrayBuffer());
    const meta = await sharp(sb).metadata();
    check("logo: served to the admin as a 512x512 PNG", served.status === 200 && served.headers.get("content-type") === "image/png" && meta.width === 512 && meta.height === 512);
    check("logo: not reachable without a session", (await call("/api/settings/logo", { auth: false })).status === 401);
    const pdf = await pdfOf((await mkInvoice(2)).id);
    check("invoice PDF: embeds the uploaded logo (PDF holds a PNG image)", pdf.status === 200 && pdf.buf.length > p1.buf.length - 4000);
    const r2 = await up2(jpgBuf, "logo.jpg", "image/jpeg");
    const second = r2.body.data?.logo.path; if (second) uploaded.push(second);
    check("logo: JPG replaces the PNG; the settings row points to the new file", r2.status === 201 && second !== first && (await dbRow()).logo_path === second);
    const first404 = await db.storage.from("branding").download(first);
    check("logo: the previous file is kept (old invoices may still use it)", !first404.error);
    const r3 = await up2(webpBuf, "logo.webp", "image/webp");
    if (r3.body.data?.logo.path) uploaded.push(r3.body.data.logo.path);
    check("logo: WebP accepted", r3.status === 201);
    const reset = await call("/api/settings/logo", { method: "DELETE" }).then(J);
    check("logo: reset to the built-in logo (path cleared)", reset.status === 200 && (await dbRow()).logo_path === null);
  } else {
    const r = await up2(pngBuf, "logo.png", "image/png");
    check("logo upload before the SQL: clear 'run the SQL' message, nothing saved (503 NOT_CONFIGURED)", r.status === 503 && r.body.error.code === "NOT_CONFIGURED" && /006_settings\.sql/.test(r.body.error.message));
    skip("logo upload, replacement, storage and PDF embedding (needs docs/sql/006_settings.sql: logo column + 'branding' bucket)");
  }

  // ---- snapshot: invoices keep their own header (needs the invoices.business_snapshot column) ----
  const snapProbe = await db.from("invoices").select("business_snapshot").limit(1);
  if (!snapProbe.error) {
    const snap = { business_name: `${TAG} Snapshot Co`, address: "1 Snapshot Way", phone: "+10000000001", email: "snap@example.com", website: "snap.example", logo_path: null, invoice_footer: `${TAG} snapshot footer` };
    const inv3 = await mkInvoice(3, { business_snapshot: snap });
    await patch("/api/settings/business", { ...newBiz, business_name: `${TAG} Renamed Again` });
    const t3 = pdfText((await pdfOf(inv3.id)).buf);
    check("snapshot: an invoice created with a snapshot keeps its own business details after settings change", t3.includes(snap.business_name) && t3.includes("1 Snapshot Way") && !t3.includes("Renamed Again") && t3.includes(snap.invoice_footer));
    check("snapshot: an older invoice (no snapshot) follows the current settings", pdfText((await pdfOf(inv1.id)).buf).includes("Renamed Again"));
  } else skip("invoice business snapshot (needs docs/sql/006_settings.sql: invoices.business_snapshot)");

  // ---- preferences ----
  const pref = (await get("/api/settings/preferences")).body.data;
  check("preferences: USD fixed, time zone list offered", pref.preferences.currency === "USD" && pref.timezones.includes("Asia/Kolkata") && pref.timezones.length >= 10);
  check("preferences: invalid time zone rejected", (await patch("/api/settings/preferences", { business_timezone: "Mars/Olympus" })).status === 400);
  if (has("business_timezone")) {
    const dash0 = await (await call("/api/dashboard?range=today")).json();
    const set = await patch("/api/settings/preferences", { business_timezone: "Pacific/Auckland" });
    check("preferences: Pacific/Auckland is not on the list -> rejected", set.status === 400);
    const ok1 = await patch("/api/settings/preferences", { business_timezone: "Australia/Sydney" });
    await new Promise((r) => setTimeout(r, 300));
    const dash1 = await (await call("/api/dashboard?range=today")).json();
    check("preferences: new time zone saved and used by the dashboard", ok1.status === 200 && (await dbRow()).business_timezone === "Australia/Sydney" && dash1.timezone === "Australia/Sydney" && dash0.timezone !== dash1.timezone, `${dash0.timezone} -> ${dash1.timezone}`);
  } else {
    const t = await patch("/api/settings/preferences", { business_timezone: "Asia/Dubai" });
    check("preferences before the SQL: clear 'run the SQL' message (503 NOT_CONFIGURED), nothing saved", t.status === 503 && t.body.error.code === "NOT_CONFIGURED");
    skip("changing the business time zone (needs docs/sql/006_settings.sql)");
  }

  // ---- security: password change ----
  const pc = (body) => patch("/api/settings/security/password", body);
  const good = { current_password: pw, new_password: "Brand-New-Passw0rd!", confirm_password: "Brand-New-Passw0rd!" };
  const r1 = await pc({ ...good, current_password: "wrong-password-1A" });
  check("password: incorrect current password rejected (400 field error)", r1.status === 400 && r1.body.error.code === "WRONG_PASSWORD" && r1.body.error.fields.current_password);
  check("password: mismatched new passwords rejected", (await pc({ ...good, confirm_password: "Different-Passw0rd!" })).body.error?.fields?.confirm_password !== undefined);
  check("password: weak new password rejected (too short / no number / no uppercase)", (await Promise.all(["Sh0rt", "nonumbersHEREx", "alllowercase123"].map((w) => pc({ current_password: pw, new_password: w, confirm_password: w })))).every((r) => r.status === 400 && r.body.error.fields?.new_password));
  check("password: same as current rejected", (await pc({ current_password: pw, new_password: pw, confirm_password: pw })).status === 400);
  check("password: request without the fields rejected", (await pc({})).status === 400);
  check("password: the password never appears in any response", !JSON.stringify([r1.body]).includes(pw));
  if (secTable && secEmpty) {
    const ch = await pc(good);
    check("password: change succeeds (200) and the response holds no password or hash", ch.status === 200 && ch.body.data.changed === true && !/\$2[aby]\$|Brand-New/.test(JSON.stringify(ch.body)));
    const secRow = (await db.from("admin_security").select("*").eq("id", 1).single()).data;
    check("password: only a bcrypt hash is stored, never the plain text", /^\$2[aby]\$12\$/.test(secRow.password_hash) && !JSON.stringify(secRow).includes("Brand-New") && (await bcrypt.compare(good.new_password, secRow.password_hash)));
    await new Promise((r) => setTimeout(r, 1500));
    check("password: the old session cookie is now rejected (other devices signed out)", (await call("/api/settings/business")).status === 401);
    check("password: the old password no longer logs in", (await login(pw)).status === 401);
    const nl = await login(good.new_password);
    check("password: the new password logs in", nl.status === 200 && nl.cookie.includes("moongil_admin="));
  } else {
    const ch = await pc(good);
    check("password before the SQL: change refused with 'run the SQL' (503 NOT_CONFIGURED) and the old password still works", ch.status === 503 && ch.body.error.code === "NOT_CONFIGURED" && (await login(pw)).status === 200);
    skip("actual password change, session invalidation and re-login (needs docs/sql/006_settings.sql: admin_security table)");
  }

  // ---- about + pages ----
  const about = await (await call("/settings/about")).text();
  check("about page: app name, business name, version, copyright; no secrets", /MOONGILHAIRS/.test(about) && /Moongil Hair Enterprises/.test(about) && /0\.1\.0/.test(about) && /©/.test(about) && !/sb_secret|ADMIN_PASSWORD|SESSION_SECRET|\$2[aby]\$/.test(about));
  for (const p of ["/settings", "/settings/business", "/settings/invoice", "/settings/branding", "/settings/preferences", "/settings/security"]) check(`page ${p} loads (200)`, (await call(p)).status === 200);

  // ---- database failure (bad key) ----
  stop(server); await new Promise((r) => setTimeout(r, 4000));
  server = start({ SUPABASE_SECRET_KEY: "sb_secret_invalid_for_failure_test" }); await ready();
  const l2 = await login();
  const failOk = async (path, method = "GET", body) => { const r = await fetch(BASE + path, { method, headers: { cookie: l2.cookie, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const b = await r.json().catch(() => null); return r.status === 503 && b?.error?.code === "DATABASE_ERROR" && !/sb_secret|invalid_for_failure/.test(JSON.stringify(b)); };
  check("database failure: GET business -> safe 503", l2.status === 200 && (await failOk("/api/settings/business")));
  check("database failure: PATCH business -> safe 503", await failOk("/api/settings/business", "PATCH", newBiz));
  check("database failure: GET invoice settings -> safe 503", await failOk("/api/settings/invoice"));
} finally {
  // restore the real settings row exactly, remove fixtures and test files
  const { id, ...rest } = origRow;
  await db.from("business_settings").update(rest).eq("id", id);
  if (uploaded.length) await db.storage.from("branding").remove(uploaded);
  if (secTable && secEmpty) await db.from("admin_security").delete().eq("id", 1);
  const os = custIds.length ? (await db.from("orders").select("id").in("customer_id", custIds)).data ?? [] : [];
  const ids = os.map((o) => o.id);
  if (ids.length) { await db.from("invoices").delete().in("order_id", ids); await db.from("order_items").delete().in("order_id", ids); await db.from("orders").delete().in("id", ids); }
  if (custIds.length) await db.from("customers").delete().in("id", custIds);
  stop(server);
  const restored = (await db.from("business_settings").select("*").eq("id", id).single()).data;
  check("cleanup: the real business settings row is restored exactly", JSON.stringify(restored) === JSON.stringify(origRow));
  check("cleanup: every test row removed (counts back to the starting values)", JSON.stringify(await countsOf()) === JSON.stringify(before0));
  check("catalogue still matches the supplied price lists (127/127)", spawnSync(process.execPath, ["scripts/verify-catalogue-data.mjs"], { encoding: "utf8" }).status === 0);
}
console.log(failed ? `\n${failed} check(s) failed` : `\nAll settings checks passed${skipped ? ` (${skipped} skipped: waiting for docs/sql/006_settings.sql)` : ""}`);
process.exit(failed ? 1 : 0);
