// READ-ONLY: compares hair_categories / hair_prices in Supabase against the supplied catalogue
// and reports every mismatch. It never modifies data.
import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { SOURCE, SOURCE_TOTAL } from "../tests/fixtures/catalogue-source.js";

nextEnv.loadEnvConfig(process.cwd());
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const [{ data: cats }, { data: prices }] = await Promise.all([db.from("hair_categories").select("*"), db.from("hair_prices").select("*")]);

const problems = [];
let verified = 0;
const key = (sub, len, unit) => `${sub}|${len}|${unit}`;

for (const src of SOURCE) {
  const cat = cats.find((c) => c.slug === src.slug);
  if (!cat) { problems.push(`MISSING CATEGORY: ${src.name}`); continue; }
  if (cat.name !== src.name) problems.push(`CATEGORY NAME: "${cat.name}" expected "${src.name}"`);
  if (!cat.is_active) problems.push(`CATEGORY INACTIVE: ${src.name}`);
  const rows = prices.filter((p) => p.category_id === cat.id);
  const seen = new Set();
  for (const s of src.prices) {
    const k = key(s.subtype, s.length, s.unit);
    const match = rows.filter((r) => key(r.subtype, r.length_label, r.unit) === k);
    if (match.length === 0) { problems.push(`MISSING PRICE: ${src.name} / ${s.subtype} / ${s.length} (${s.unit}) expected $${s.price}`); continue; }
    if (match.length > 1) problems.push(`DUPLICATE: ${src.name} / ${s.subtype} / ${s.length} x${match.length}`);
    const r = match[0];
    seen.add(r.id);
    if (Number(r.price_usd) !== s.price) problems.push(`PRICE MISMATCH: ${src.name} / ${s.subtype} / ${s.length}: database $${r.price_usd}, source $${s.price}`);
    else if (!r.is_active) problems.push(`INACTIVE: ${src.name} / ${s.subtype} / ${s.length}`);
    else verified++;
  }
  for (const r of rows) if (!seen.has(r.id)) problems.push(`EXTRA PRICE (not in source): ${src.name} / ${r.subtype} / ${r.length_label} (${r.unit}) $${r.price_usd}`);
}
for (const c of cats) if (!SOURCE.some((s) => s.slug === c.slug)) problems.push(`EXTRA CATEGORY: ${c.name}`);

console.log(`Categories in DB: ${cats.length} (expected ${SOURCE.length})`);
console.log(`Price rows in DB: ${prices.length} (expected ${SOURCE_TOTAL})`);
console.log(`Prices verified exactly (subtype, length, unit, price, active): ${verified} / ${SOURCE_TOTAL}`);
console.log(problems.length ? `\n${problems.length} problem(s):\n- ${problems.join("\n- ")}` : "\nNo mismatches, no missing, no extra, no duplicates.");
process.exit(problems.length ? 1 : 0);
