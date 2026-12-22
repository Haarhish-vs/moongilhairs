-- ============================================================================
-- PROPOSED MIGRATION 001 — atomic order creation  (NOT EXECUTED — awaiting approval)
--
-- Why this is needed
--   * Saving an order means inserting into orders, order_items, invoices and (optionally) payments.
--     PostgREST runs one statement per request, so doing this from the app could leave a half-saved
--     order if a later step fails. A single database function runs in ONE transaction: all or nothing.
--   * Order and invoice numbers must be unique under concurrent requests. MAX()+1 is unsafe;
--     sequences are the standard concurrency-safe answer. Invoice numbers continue from INV00067.
--   * Each item may carry the style the admin chose (Straight / Wavy / Curly ...). It is only used in the
--     item description (e.g. "Raw Double Drawn Hair - Wavy - 16 inch"); the saved subtype column keeps the real
--     catalogue label and the price always comes from hair_prices.
--   * The function re-reads prices from hair_prices itself, so the price saved in order_items is the
--     current ACTIVE catalogue price even if the caller is wrong or malicious.
--
-- What it creates (no existing table is altered, no rows are touched)
--   1. sequence order_number_seq   (starts at 1)    -> ORD00001, ORD00002, ...
--   2. sequence invoice_number_seq (starts at 67)   -> INV00067, INV00068, ...   (prefix from business_settings)
--   3. function create_order_with_invoice(p jsonb), callable ONLY by the server (service_role)
--
-- Notes
--   * Sequence values are never rolled back, so a failed save can leave a gap in the numbering
--     (e.g. INV00070 then INV00072). Numbers are always unique; gaps are normal for sequences.
--   * Invoice status written: 'unpaid' | 'partially_paid' | 'paid'  (please confirm these match your
--     invoices_status check constraint — see the verification query at the bottom).
--   * Invoice issue_date = order date; due_date = issue_date + 7 days; currency USD;
--     terms_and_notes = business_settings.invoice_terms.
-- ============================================================================

create sequence if not exists public.order_number_seq   as bigint start with 1  minvalue 1;
create sequence if not exists public.invoice_number_seq as bigint start with 67 minvalue 1;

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

  select invoice_prefix, invoice_terms into v_prefix, v_terms from business_settings where id = 1;
  v_prefix := coalesce(v_prefix, 'INV');

  -- 2. numbers from sequences (concurrency-safe)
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
                        shipping_usd, total_usd, amount_paid_usd, balance_due_usd, status, terms_and_notes)
  values (v_invoice_no, v_order_id, v_order_date, v_order_date + 7, 'USD', v_subtotal,
          v_shipping, v_total, v_paid, v_balance, v_status, v_terms)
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

-- Only the server (service_role key) may call it; never the browser-facing roles.
revoke all on function public.create_order_with_invoice(jsonb) from public, anon, authenticated;
grant execute on function public.create_order_with_invoice(jsonb) to service_role;

notify pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- VERIFICATION QUERY (read-only, run BEFORE approving): lists every CHECK / UNIQUE constraint and
-- trigger on the four tables so we can confirm the function matches your schema (status values,
-- uniqueness, any trigger that already maintains invoice totals).
-- ----------------------------------------------------------------------------
-- select 'constraint' as kind, conrelid::regclass::text as tbl, conname as name,
--        replace(replace(pg_get_constraintdef(oid), '::character varying', ''), '::text', '') as def
--   from pg_constraint
--  where contype in ('u', 'c')
--    and conrelid in ('public.orders'::regclass, 'public.order_items'::regclass,
--                     'public.invoices'::regclass, 'public.payments'::regclass)
-- union all
-- select 'trigger', tgrelid::regclass::text, tgname, pg_get_triggerdef(oid)
--   from pg_trigger
--  where not tgisinternal
--    and tgrelid in ('public.orders'::regclass, 'public.order_items'::regclass,
--                    'public.invoices'::regclass, 'public.payments'::regclass)
-- union all
-- select 'sequence', schemaname, sequencename, 'last_value=' || coalesce(last_value::text, 'null')
--   from pg_sequences where schemaname = 'public';
