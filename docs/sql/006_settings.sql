-- ============================================================================
-- MOONGILHAIRS - Feature 11: Settings & Business Configuration        (006_settings.sql)
-- FOR YOUR REVIEW. NOT EXECUTED. Run it yourself in Supabase -> SQL Editor.
--
-- Nothing is dropped, truncated, renamed or deleted. Every statement is additive and re-runnable
-- (add column if not exists / create table if not exists / on conflict do nothing / create or replace).
-- Your existing business_settings row (id = 1) is kept exactly as it is; new columns get safe defaults.
--
-- WHAT THE APP ALREADY DOES WITHOUT THIS SQL (no change needed):
--   * Business name, address, phone, email, website, invoice prefix and default invoice terms are
--     existing columns. They can be edited right away.
--   * The installed create_order_with_invoice() already reads invoice_prefix + invoice_terms for every NEW
--     invoice. The number itself still comes from invoice_number_seq, so changing the prefix never resets or
--     renumbers anything: the next invoice is simply  <new prefix> + the next sequence number.
--
-- WHAT THIS SQL ADDS, AND WHY
--   PART 1  business_settings: 4 new columns
--             invoice_due_days   how many days after the invoice date payment is due (today fixed at 7)
--             invoice_footer     the footer line printed on invoices (today the terms text doubles as the footer)
--             business_timezone  the business time zone used for "today", "this week" etc. (today fixed at Asia/Kolkata)
--             logo_path          where the uploaded logo is stored in Supabase Storage
--   PART 2  Storage: ONE private bucket "branding" (1 MB limit, PNG/JPEG/WebP only). Private = nobody on the
--           internet can open files in it; the app reads them on the server with the secret key.
--   PART 3  admin_security: ONE new single-row table holding the admin password hash and a "sessions valid
--           after" timestamp. Today the hash only exists in the ADMIN_PASSWORD_HASH environment variable, which a
--           web page cannot change on a deployed server. With this table, "Change password" works from the app and
--           signs out every other session. Row Level Security is ON and no policies are created, so only your
--           server (secret key) can read or write it; the browser-facing keys cannot touch it. The table starts
--           EMPTY: until the first password change, login keeps using ADMIN_PASSWORD_HASH exactly as now.
--           (A new table is the only safe place for this; business_settings may be readable by other roles.)
--   PART 4  invoices.business_snapshot (jsonb, nullable): a copy of the business name/address/phone/email/
--           website/logo printed on the invoice, taken when the invoice is created. Existing invoices stay
--           NULL (unchanged); their PDFs keep using the current settings. NEW invoices keep their own header
--           forever, so editing settings later never changes an old invoice.
--   PART 5  create_order_with_invoice(): re-created with exactly two differences from the installed version:
--             due date = invoice date + business_settings.invoice_due_days (instead of a fixed 7)
--             business_snapshot is saved on the new invoice.
--           Everything else (validation, price snapshots, sequences, payments, error codes) is identical.
-- ============================================================================

-- PART 1 ----------------------------------------------------------------------------------------------------
alter table public.business_settings
  add column if not exists invoice_due_days  integer      not null default 7,
  add column if not exists invoice_footer    text,
  add column if not exists business_timezone varchar(64)  not null default 'Asia/Kolkata',
  add column if not exists logo_path         text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'business_settings_due_days_check') then
    alter table public.business_settings
      add constraint business_settings_due_days_check check (invoice_due_days between 0 and 365);
  end if;
end $$;

-- PART 2 ----------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', false, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- PART 3 ----------------------------------------------------------------------------------------------------
create table if not exists public.admin_security (
  id                   integer     primary key default 1 check (id = 1),
  password_hash        text        not null,
  password_changed_at  timestamptz not null default now(),
  sessions_valid_after timestamptz not null default now()
);
alter table public.admin_security enable row level security;       -- no policies on purpose
revoke all on public.admin_security from anon, authenticated;

-- PART 4 ----------------------------------------------------------------------------------------------------
alter table public.invoices add column if not exists business_snapshot jsonb;

-- PART 5 ----------------------------------------------------------------------------------------------------
create or replace function public.create_order_with_invoice(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_customer_id   uuid;
  v_order_date    date;
  v_shipping      numeric(12,2);
  v_paid          numeric(12,2) := 0;
  v_pay_method    text;
  v_prefix        text;
  v_terms         text;
  v_due_days      integer;
  v_snapshot      jsonb;
  v_order_id      uuid;
  v_order_number  text;
  v_invoice_id    uuid;
  v_invoice_no    text;
  v_item          jsonb;
  v_price         record;
  v_qty           numeric;
  v_line          numeric(14,2);
  v_subtotal      numeric(14,2) := 0;
  v_total         numeric(14,2);
  v_balance       numeric(14,2);
  v_status        text;
  v_order         jsonb;
  v_invoice       jsonb;
begin
  -- 1. customer must exist
  v_customer_id := (p->>'customer_id')::uuid;
  perform 1 from customers where id = v_customer_id;
  if not found then raise exception 'ORDER_ERR:CUSTOMER_NOT_FOUND'; end if;

  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'ORDER_ERR:NO_ITEMS';
  end if;

  v_order_date := coalesce(nullif(p->>'order_date', '')::date, current_date);
  v_shipping   := coalesce(nullif(p->>'shipping_usd', '')::numeric, 0);
  if v_shipping < 0 then raise exception 'ORDER_ERR:INVALID_SHIPPING'; end if;

  select invoice_prefix, invoice_terms, invoice_due_days,
         jsonb_build_object('business_name', business_name, 'address', address, 'phone', phone,
                            'email', email, 'website', website, 'logo_path', logo_path,
                            'invoice_footer', invoice_footer)
    into v_prefix, v_terms, v_due_days, v_snapshot
    from business_settings where id = 1;
  v_prefix   := coalesce(v_prefix, 'INV');
  v_due_days := coalesce(v_due_days, 7);

  -- 2. numbers from sequences (concurrency-safe; the prefix never affects the sequence)
  v_order_number := 'ORD' || lpad(nextval('public.order_number_seq')::text, 5, '0');
  v_invoice_no   := v_prefix || lpad(nextval('public.invoice_number_seq')::text, 5, '0');

  -- 3. order header (status uses the table default: pending)
  insert into orders (order_number, customer_id, order_date, notes)
  values (v_order_number, v_customer_id, v_order_date, nullif(p->>'notes', ''))
  returning id into v_order_id;

  -- 4. items: price is read from the ACTIVE catalogue row and stored as a snapshot
  for v_item in select * from jsonb_array_elements(p->'items') loop
    select hp.id, hp.category_id, hp.subtype, hp.length_label, hp.unit, hp.price_usd, hc.name as category_name
      into v_price
      from hair_prices hp
      join hair_categories hc on hc.id = hp.category_id
     where hp.id = (v_item->>'hair_price_id')::uuid
       and hp.is_active and hc.is_active;
    if not found then raise exception 'ORDER_ERR:PRICE_UNAVAILABLE'; end if;

    v_qty := (v_item->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > 10000 or scale(v_qty) > 3 then
      raise exception 'ORDER_ERR:INVALID_QUANTITY';
    end if;
    if v_price.unit in ('piece', 'bundle', '100g_piece') and v_qty <> trunc(v_qty) then
      raise exception 'ORDER_ERR:INVALID_QUANTITY';
    end if;

    v_line := round(v_qty * v_price.price_usd, 2);
    v_subtotal := v_subtotal + v_line;

    insert into order_items (order_id, category_id, hair_price_id, item_description, subtype,
                             length_label, unit, quantity, unit_price_usd, line_total_usd)
    values (v_order_id, v_price.category_id, v_price.id,
            v_price.category_name || ' - ' || coalesce(nullif(left(v_item->>'style', 60), ''), v_price.subtype) || ' - ' || v_price.length_label || '"',
            v_price.subtype, v_price.length_label, v_price.unit, v_qty, v_price.price_usd, v_line);
  end loop;

  -- 5. invoice + optional initial payment
  v_total := v_subtotal + v_shipping;
  if p->'initial_payment' is not null and jsonb_typeof(p->'initial_payment') = 'object' then
    v_paid := coalesce(nullif(p->'initial_payment'->>'amount_usd', '')::numeric, 0);
    v_pay_method := nullif(p->'initial_payment'->>'method', '');
  end if;
  if v_paid < 0 or v_paid > v_total then raise exception 'ORDER_ERR:PAYMENT_EXCEEDS_TOTAL'; end if;

  v_balance := v_total - v_paid;
  v_status  := case when v_paid <= 0 then 'unpaid' when v_paid >= v_total then 'paid' else 'partially_paid' end;

  insert into invoices (invoice_number, order_id, issue_date, due_date, currency, subtotal_usd,
                        shipping_usd, total_usd, amount_paid_usd, balance_due_usd, status, terms_and_notes,
                        business_snapshot)
  values (v_invoice_no, v_order_id, v_order_date, v_order_date + v_due_days, 'USD', v_subtotal,
          v_shipping, v_total, v_paid, v_balance, v_status, v_terms, v_snapshot)
  returning id into v_invoice_id;

  if v_paid > 0 then
    insert into payments (invoice_id, amount_usd, payment_date, payment_method)
    values (v_invoice_id, v_paid, v_order_date, v_pay_method);
  end if;

  select to_jsonb(o) into v_order   from orders   o where o.id = v_order_id;
  select to_jsonb(i) into v_invoice from invoices i where i.id = v_invoice_id;
  return jsonb_build_object('order', v_order, 'invoice', v_invoice);
end;
$$;

revoke all on function public.create_order_with_invoice(jsonb) from public, anon, authenticated;
grant execute on function public.create_order_with_invoice(jsonb) to service_role;

notify pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- VERIFICATION (read-only; run after the SQL above and send me a screenshot)
-- ----------------------------------------------------------------------------
-- select column_name, data_type, column_default from information_schema.columns
--  where table_schema = 'public' and table_name = 'business_settings' order by ordinal_position;
-- select id, name, public, file_size_limit, allowed_mime_types from storage.buckets;
-- select relname, relrowsecurity from pg_class where relname = 'admin_security';          -- expect true
-- select count(*) as admin_security_rows from public.admin_security;                       -- expect 0
-- select count(*) filter (where business_snapshot is null) as old_invoices_unchanged, count(*) as total from public.invoices;
-- select * from public.business_settings;                                                  -- your existing row, unchanged
