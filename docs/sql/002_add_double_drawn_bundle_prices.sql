-- ============================================================================
-- PROPOSED CHANGE 002 — Per-bundle prices for Double Drawn Hair   (NOT EXECUTED — awaiting your review)
--
-- Source: "MOONGIL HAIR ENTERPRISES – Premium Hair Collection / Double Drawn Hair Price List"
--         (the 9 lengths x 2 styles you listed; every price is per BUNDLE).
--
-- What this does
--   * Inserts 18 NEW rows into public.hair_prices, all in the EXISTING category
--     "Raw Double Drawn Hair" (slug raw-double-drawn-hair), unit = 'bundle'.
--       - 9 rows subtype 'Straight'              (8"-24")
--       - 9 rows subtype 'Curly (Wavy & Curly)'  (8"-24")   <- combined label, exactly as in your image
--   * Each row is inserted ONLY IF that exact (category, subtype, length, unit) does not already exist,
--     so running the script twice cannot create duplicates.
--
-- What this does NOT do
--   * No existing row is updated, deleted or overwritten (the 18 existing PER-KG rows are not touched).
--   * No table / column / constraint is created, altered or dropped. No category is created.
--   * orders, order_items, invoices, payments and customers are not touched; historical price snapshots
--     live in order_items and are unaffected.
--   * No separate Wavy or Curly prices are created — your list only gives the combined price.
--
-- Columns used (from the live schema): category_id, subtype, length_label, unit, price_usd.
-- id, is_active (default true), created_at and updated_at come from the table defaults.
--
-- ----------------------------------------------------------------------------
-- STEP 1 (read-only, run first): is there a UNIQUE constraint that would stop bundle rows from sitting
-- next to the kg rows of the same subtype and length? Expected: no row with only
-- (category_id, subtype, length_label) — i.e. unit must be part of any unique key.
-- ----------------------------------------------------------------------------
-- select conname as constraint_name, contype, pg_get_constraintdef(oid) as definition
--   from pg_constraint
--  where conrelid = 'public.hair_prices'::regclass and contype in ('u', 'c', 'p');
--
-- select indexname, indexdef from pg_indexes where schemaname = 'public' and tablename = 'hair_prices';
--
-- ----------------------------------------------------------------------------
-- STEP 2: the insert (one statement = all 18 rows or none)
-- ----------------------------------------------------------------------------
insert into public.hair_prices (category_id, subtype, length_label, unit, price_usd)
select c.id, v.subtype, v.length_label, 'bundle', v.price_usd
from public.hair_categories c
cross join (values
  ('Straight',             '8',   30::numeric), ('Straight',             '10',  40::numeric),
  ('Straight',             '12',  50::numeric), ('Straight',             '14',  65::numeric),
  ('Straight',             '16',  75::numeric), ('Straight',             '18',  90::numeric),
  ('Straight',             '20', 105::numeric), ('Straight',             '22', 110::numeric),
  ('Straight',             '24', 130::numeric),
  ('Curly (Wavy & Curly)', '8',   35::numeric), ('Curly (Wavy & Curly)', '10',  50::numeric),
  ('Curly (Wavy & Curly)', '12',  60::numeric), ('Curly (Wavy & Curly)', '14',  70::numeric),
  ('Curly (Wavy & Curly)', '16',  90::numeric), ('Curly (Wavy & Curly)', '18', 115::numeric),
  ('Curly (Wavy & Curly)', '20', 130::numeric), ('Curly (Wavy & Curly)', '22', 140::numeric),
  ('Curly (Wavy & Curly)', '24', 150::numeric)
) as v(subtype, length_label, price_usd)
where c.slug = 'raw-double-drawn-hair'
  and not exists (
    select 1 from public.hair_prices p
     where p.category_id  = c.id
       and p.subtype      = v.subtype
       and p.length_label = v.length_label
       and p.unit         = 'bundle'
  );
-- Expected result: "Success. 18 rows affected" the first time, "0 rows affected" if run again.

-- ----------------------------------------------------------------------------
-- STEP 3: verification (read-only). Expected values are in the comments.
-- ----------------------------------------------------------------------------
-- 3a. Total prices: expected 127 (109 existing + 18 new)
-- select count(*) as total_prices from public.hair_prices;

-- 3b. Raw Double Drawn Hair by unit/subtype: expected kg Straight 9 (sum 6950), kg Curly 9 (sum 8400),
--                                            bundle Straight 9 (sum 695), bundle Curly 9 (sum 840)
-- select p.unit, p.subtype, count(*) as rows, sum(p.price_usd) as price_sum
--   from public.hair_prices p join public.hair_categories c on c.id = p.category_id
--  where c.slug = 'raw-double-drawn-hair'
--  group by p.unit, p.subtype order by p.unit, p.subtype;

-- 3c. The 18 new rows, side by side with the kg price of the same length
-- select p.subtype, p.length_label, p.unit, p.price_usd, p.is_active
--   from public.hair_prices p join public.hair_categories c on c.id = p.category_id
--  where c.slug = 'raw-double-drawn-hair' and p.unit = 'bundle'
--  order by p.subtype, p.length_label::int;

-- 3d. No duplicates anywhere: expected 0 rows
-- select category_id, subtype, length_label, unit, count(*) from public.hair_prices
--  group by 1, 2, 3, 4 having count(*) > 1;

-- 3e. Other categories unchanged: expected counts
--   single-drawn-hair 24, raw-double-drawn-hair 36, blonde-613-wefted-hair 9, blonde-613-bulk-hair 4,
--   closure-double-drawn-hair 27, frontal-double-drawn-hair 16, second-quality-double-drawn-hair 11
-- select c.slug, count(*) from public.hair_prices p join public.hair_categories c on c.id = p.category_id
--  group by c.slug order by c.slug;

-- 3f. Still exactly 7 categories: expected 7
-- select count(*) from public.hair_categories;
