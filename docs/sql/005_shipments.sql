-- ============================================================================
-- PROPOSED MIGRATION 005 — shipments & delivery tracking   (NOT EXECUTED — awaiting your approval)
--
-- WHAT I FOUND (read-only inspection)
--   * There is no shipments table, no status-history table, no courier / tracking columns anywhere,
--     and no shipment code in the app. Your 8 tables are: customers, hair_categories, hair_prices, orders,
--     order_items, invoices, payments, business_settings.
--   * orders has NO address columns. The delivery address therefore comes from customers.address/country.
--   * orders.status allows: pending, confirmed, processing, completed, cancelled. Shipment status is kept
--     SEPARATE from order status on purpose; nothing here changes an order, invoice or payment.
--   So this feature needs new tables. No existing table, column, constraint or row is altered.
--
-- WHAT THIS CREATES
--   1. sequence  shipment_number_seq      -> SHP00001, SHP00002, ...   (concurrency-safe, like invoice numbers)
--   2. table     shipments                -- one row per shipment
--   3. table     shipment_status_history  -- append-only log of every status change (who/when/from/to)
--   4. indexes   (order lookup, status, shipping date, tracking number, history) + ONE partial unique index
--                that makes a second ACTIVE shipment for the same order impossible
--   5. RLS       enabled on both tables with no policies, so the browser keys can never read or write them;
--                only the server (secret / service_role key) can
--   6. function  create_shipment(p jsonb)           -- atomic create + first history row
--   7. function  update_shipment_status(p jsonb)    -- atomic, validated status change + history row
--
-- BUSINESS RULES THIS ENFORCES (please confirm each one)
--   R1  One ACTIVE shipment per order. Your order items have no "quantity shipped" tracking, so partial
--       shipments could not be recorded safely; they are NOT supported. A new shipment is allowed once the
--       previous one is 'returned' or 'cancelled'. (Enforced by the partial unique index AND the function.)
--   R2  No shipment for a cancelled order. (Function.)
--   R3  Payment is NOT required to dispatch. No payment check exists anywhere in this SQL.
--   R4  Statuses: ready_for_dispatch, dispatched, in_transit, out_for_delivery, delivered, delayed, returned,
--       cancelled. (CHECK constraint.)
--   R5  Allowed status changes (anything else is refused; 'returned' and 'cancelled' are final):
--         ready_for_dispatch -> dispatched | cancelled
--         dispatched         -> in_transit | out_for_delivery | delivered | delayed | returned
--         in_transit         -> out_for_delivery | delivered | delayed | returned
--         out_for_delivery   -> delivered | delayed | returned
--         delayed            -> in_transit | out_for_delivery | delivered | returned
--         delivered          -> returned
--   R6  Marking 'delivered' sets actual_delivery_date (the date you give, default today; never before the
--       shipping date, never in the future). A delivered shipment must always have that date. (CHECK + function.)
--   R7  expected_delivery_date and actual_delivery_date can never be before shipping_date. (CHECK.)
--   R8  History rows are only ever inserted, never updated or deleted by these functions.
--   R9  "Delayed" on the summary card = status 'delayed' OR an expected delivery date in the past while the
--       shipment is still undelivered. That second part is computed by the app, not stored.
--   * The delivery address is copied onto the shipment when it is created (a snapshot, editable later), so a
--     later change to the customer's address does not rewrite shipping history.
--   * No courier integration and no tracking URLs: courier name and tracking number are plain text.
--   * Shipments do not change order status automatically (e.g. delivered does NOT complete the order).
--
-- NOTES
--   * Sequence values are never rolled back, so a failed create can leave a gap (SHP00004, SHP00006).
--   * Both functions are SECURITY INVOKER and callable ONLY by service_role (your server), exactly like
--     create_order_with_invoice and record_payment.
-- ============================================================================

create sequence if not exists public.shipment_number_seq as bigint start with 1 minvalue 1;

create table if not exists public.shipments (
  id                     uuid primary key default gen_random_uuid(),
  shipment_number        varchar(50)  not null unique,
  order_id               uuid         not null references public.orders(id) on delete restrict,
  courier_name           varchar(150) not null,
  tracking_number        varchar(150),
  shipping_date          date         not null,
  expected_delivery_date date,
  actual_delivery_date   date,
  status                 varchar(30)  not null default 'ready_for_dispatch',
  delivery_address       text,
  notes                  text,
  created_at             timestamptz  not null default now(),
  updated_at             timestamptz  not null default now(),
  constraint shipments_status_check check (status in
    ('ready_for_dispatch','dispatched','in_transit','out_for_delivery','delivered','delayed','returned','cancelled')),
  constraint shipments_courier_not_blank check (length(btrim(courier_name)) > 0),
  constraint shipments_expected_after_ship check (expected_delivery_date is null or expected_delivery_date >= shipping_date),
  constraint shipments_actual_after_ship check (actual_delivery_date is null or actual_delivery_date >= shipping_date),
  constraint shipments_delivered_has_date check (status <> 'delivered' or actual_delivery_date is not null)
);

create table if not exists public.shipment_status_history (
  id          uuid primary key default gen_random_uuid(),
  shipment_id uuid        not null references public.shipments(id) on delete restrict,
  from_status varchar(30),                       -- null for the first row (creation)
  to_status   varchar(30) not null,
  note        text,
  created_at  timestamptz not null default now(),
  constraint shipment_history_to_check check (to_status in
    ('ready_for_dispatch','dispatched','in_transit','out_for_delivery','delivered','delayed','returned','cancelled'))
);

-- R1: at most one ACTIVE (not returned / cancelled) shipment per order
create unique index if not exists shipments_one_active_per_order
  on public.shipments (order_id) where status not in ('returned', 'cancelled');
create index if not exists shipments_order_idx          on public.shipments (order_id);
create index if not exists shipments_status_idx         on public.shipments (status);
create index if not exists shipments_shipping_date_idx  on public.shipments (shipping_date desc);
create index if not exists shipments_tracking_idx       on public.shipments (lower(tracking_number));
create index if not exists shipment_history_ship_idx    on public.shipment_status_history (shipment_id, created_at);

-- Server-only access: RLS on, no policies, and no table privileges for the browser-facing roles.
alter table public.shipments               enable row level security;
alter table public.shipment_status_history enable row level security;
revoke all on public.shipments, public.shipment_status_history from anon, authenticated;
revoke all on sequence public.shipment_number_seq from anon, authenticated;

-- ----------------------------------------------------------------------------
-- create_shipment: atomic create (+ first history row)
--   input:  { order_id, courier_name, tracking_number?, shipping_date, expected_delivery_date?,
--             delivery_address?, notes?, initial_status? ('ready_for_dispatch' default | 'dispatched') }
-- ----------------------------------------------------------------------------
create or replace function public.create_shipment(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_order_id  uuid;
  v_order     orders%rowtype;
  v_cust      customers%rowtype;
  v_courier   text;
  v_tracking  text;
  v_ship      date;
  v_expected  date;
  v_status    text;
  v_address   text;
  v_notes     text;
  v_prefix    text := 'SHP';
  v_number    text;
  v_id        uuid;
  v_row       jsonb;
begin
  begin
    v_order_id := (p->>'order_id')::uuid;
  exception when others then
    raise exception 'SHIP_ERR:ORDER_NOT_FOUND';
  end;

  -- lock the order row: two simultaneous creates for the same order queue up here
  select * into v_order from orders where id = v_order_id for update;
  if not found then raise exception 'SHIP_ERR:ORDER_NOT_FOUND'; end if;
  if v_order.status ilike 'cancel%' then raise exception 'SHIP_ERR:ORDER_CANCELLED'; end if;

  perform 1 from shipments where order_id = v_order.id and status not in ('returned', 'cancelled');
  if found then raise exception 'SHIP_ERR:ACTIVE_EXISTS'; end if;

  v_courier  := nullif(left(btrim(coalesce(p->>'courier_name', '')), 150), '');
  if v_courier is null then raise exception 'SHIP_ERR:COURIER_REQUIRED'; end if;
  v_tracking := nullif(left(btrim(coalesce(p->>'tracking_number', '')), 150), '');
  v_notes    := nullif(left(btrim(coalesce(p->>'notes', '')), 2000), '');

  begin
    v_ship     := (p->>'shipping_date')::date;
    v_expected := nullif(p->>'expected_delivery_date', '')::date;
  exception when others then
    raise exception 'SHIP_ERR:INVALID_DATE';
  end;
  if v_ship is null then raise exception 'SHIP_ERR:INVALID_DATE'; end if;
  if v_expected is not null and v_expected < v_ship then raise exception 'SHIP_ERR:INVALID_DATE'; end if;

  v_status := coalesce(nullif(p->>'initial_status', ''), 'ready_for_dispatch');
  if v_status not in ('ready_for_dispatch', 'dispatched') then raise exception 'SHIP_ERR:INVALID_STATUS'; end if;

  -- delivery address snapshot: what the admin typed, else the customer's saved address
  select * into v_cust from customers where id = v_order.customer_id;
  v_address := nullif(left(btrim(coalesce(p->>'delivery_address', '')), 1000), '');
  if v_address is null and found then
    v_address := nullif(btrim(concat_ws(E'\n', nullif(btrim(coalesce(v_cust.address, '')), ''), nullif(btrim(coalesce(v_cust.country, '')), ''))), '');
  end if;

  v_number := v_prefix || lpad(nextval('public.shipment_number_seq')::text, 5, '0');

  insert into shipments (shipment_number, order_id, courier_name, tracking_number, shipping_date,
                         expected_delivery_date, status, delivery_address, notes)
  values (v_number, v_order.id, v_courier, v_tracking, v_ship, v_expected, v_status, v_address, v_notes)
  returning id into v_id;

  insert into shipment_status_history (shipment_id, from_status, to_status, note)
  values (v_id, null, v_status, 'Shipment created');

  select to_jsonb(s) into v_row from shipments s where s.id = v_id;
  return jsonb_build_object('shipment', v_row);
end;
$$;

-- ----------------------------------------------------------------------------
-- update_shipment_status: atomic, validated status change (+ history row)
--   input: { shipment_id, status, note?, delivered_date? }
-- ----------------------------------------------------------------------------
create or replace function public.update_shipment_status(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id        uuid;
  v_ship      shipments%rowtype;
  v_to        text;
  v_note      text;
  v_delivered date;
  v_allowed   boolean;
  v_row       jsonb;
begin
  begin
    v_id := (p->>'shipment_id')::uuid;
  exception when others then
    raise exception 'SHIP_ERR:SHIPMENT_NOT_FOUND';
  end;

  select * into v_ship from shipments where id = v_id for update;   -- serialises concurrent changes
  if not found then raise exception 'SHIP_ERR:SHIPMENT_NOT_FOUND'; end if;

  v_to := nullif(btrim(coalesce(p->>'status', '')), '');
  if v_to is null or v_to not in ('ready_for_dispatch','dispatched','in_transit','out_for_delivery','delivered','delayed','returned','cancelled') then
    raise exception 'SHIP_ERR:INVALID_STATUS';
  end if;
  if v_to = v_ship.status then raise exception 'SHIP_ERR:SAME_STATUS'; end if;

  v_allowed := case v_ship.status
    when 'ready_for_dispatch' then v_to in ('dispatched', 'cancelled')
    when 'dispatched'         then v_to in ('in_transit', 'out_for_delivery', 'delivered', 'delayed', 'returned')
    when 'in_transit'         then v_to in ('out_for_delivery', 'delivered', 'delayed', 'returned')
    when 'out_for_delivery'   then v_to in ('delivered', 'delayed', 'returned')
    when 'delayed'            then v_to in ('in_transit', 'out_for_delivery', 'delivered', 'returned')
    when 'delivered'          then v_to in ('returned')
    else false
  end;
  if not v_allowed then raise exception 'SHIP_ERR:INVALID_TRANSITION'; end if;

  v_note := nullif(left(btrim(coalesce(p->>'note', '')), 1000), '');

  if v_to = 'delivered' then
    begin
      v_delivered := coalesce(nullif(p->>'delivered_date', '')::date, current_date);
    exception when others then
      raise exception 'SHIP_ERR:INVALID_DATE';
    end;
    if v_delivered < v_ship.shipping_date or v_delivered > current_date + 1 then raise exception 'SHIP_ERR:INVALID_DATE'; end if;
    update shipments set status = v_to, actual_delivery_date = v_delivered, updated_at = now() where id = v_ship.id;
  else
    update shipments set status = v_to, updated_at = now() where id = v_ship.id;
  end if;

  insert into shipment_status_history (shipment_id, from_status, to_status, note)
  values (v_ship.id, v_ship.status, v_to, v_note);

  select to_jsonb(s) into v_row from shipments s where s.id = v_ship.id;
  return jsonb_build_object('shipment', v_row);
end;
$$;

revoke all on function public.create_shipment(jsonb)        from public, anon, authenticated;
revoke all on function public.update_shipment_status(jsonb) from public, anon, authenticated;
grant execute on function public.create_shipment(jsonb)        to service_role;
grant execute on function public.update_shipment_status(jsonb) to service_role;

notify pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- VERIFICATION QUERIES (read-only). Run after the migration.
-- ----------------------------------------------------------------------------
-- 1) Both tables exist, are empty, and have RLS on:
--      select c.relname, c.relrowsecurity as rls_enabled,
--             (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', c.relname), false, true, '')))[1]::text as row_count
--      from pg_class c join pg_namespace n on n.oid = c.relnamespace
--      where n.nspname = 'public' and c.relname in ('shipments', 'shipment_status_history');
-- 2) Columns:
--      select table_name, column_name, data_type, is_nullable, column_default
--      from information_schema.columns
--      where table_schema = 'public' and table_name in ('shipments', 'shipment_status_history')
--      order by table_name, ordinal_position;
-- 3) Constraints and indexes (expect the status check, the date checks and shipments_one_active_per_order):
--      select conrelid::regclass as tbl, conname, pg_get_constraintdef(oid) as rule
--      from pg_constraint where conrelid in ('public.shipments'::regclass, 'public.shipment_status_history'::regclass);
--      select tablename, indexname, indexdef from pg_indexes
--      where schemaname = 'public' and tablename in ('shipments', 'shipment_status_history');
-- 4) Functions exist and only service_role can run them (expect anon false, authenticated false, service_role true):
--      select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon_can_run,
--             has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_run,
--             has_function_privilege('service_role', p.oid, 'execute') as service_role_can_run
--      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--      where n.nspname = 'public' and p.proname in ('create_shipment', 'update_shipment_status');
-- 5) Nothing else changed: existing tables still have the same row counts as before.
