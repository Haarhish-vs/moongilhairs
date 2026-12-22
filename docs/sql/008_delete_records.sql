-- ============================================================================
-- MOONGILHAIRS - Delete customers, orders and payments            (008_delete_records.sql)
-- FOR YOUR REVIEW. NOT EXECUTED. Run it yourself in Supabase -> SQL Editor.
--
-- This SQL deletes NOTHING by itself. It only creates the functions the app calls when you press a Delete button.
-- Nothing existing is dropped, truncated or changed.
--
-- WHY FUNCTIONS: an order is spread over several tables (items, invoice, payments, shipments). Deleting them one
-- request at a time could stop half-way. Each function below runs as ONE transaction: everything is deleted or,
-- if anything fails, nothing is.
--
-- WHAT EACH DELETE REMOVES (permanently from the app):
--   delete_order     the order + its items + its invoice + that invoice's payments + its shipments and shipment history
--   delete_customer  the customer + ALL of that customer's orders (each as above)
--   delete_payment   one payment only; the invoice's paid amount, balance and status are recalculated from the
--                    remaining payments (a cancelled invoice stays cancelled)
--
-- SAFETY NET: before anything is deleted, a full copy of every row that is about to go (as JSON) is saved in the new
-- table  deleted_records.  So a mistaken delete can be recovered by an admin from the SQL Editor (see the query at the
-- bottom). The table has Row Level Security ON with no policies and no access for the browser-facing roles, so only
-- your server (secret key) can read or write it. It is never shown in the app.
--
-- NOTE ON NUMBERING: invoice and order numbers come from sequences and are never reused. After a delete the number
-- stays unused (a gap), which is normal and keeps every number unique.
-- ============================================================================

create table if not exists public.deleted_records (
  id          uuid        primary key default gen_random_uuid(),
  kind        text        not null check (kind in ('customer', 'order', 'payment')),
  label       text        not null,            -- customer name / order number / payment reference
  snapshot    jsonb       not null,            -- everything that was deleted
  deleted_at  timestamptz not null default now()
);
alter table public.deleted_records enable row level security;      -- no policies on purpose
revoke all on public.deleted_records from anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- internal helper: delete ONE order and everything under it (used by delete_order and delete_customer)
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public._delete_order_core(p_order_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_order     orders%rowtype;
  v_snapshot  jsonb;
  v_items     integer;
  v_payments  integer;
  v_shipments integer;
  v_has_inv   boolean;
begin
  select * into v_order from orders where id = p_order_id for update;
  if not found then raise exception 'DEL_ERR:ORDER_NOT_FOUND'; end if;

  perform 1 from invoices where order_id = p_order_id for update;
  v_has_inv := found;

  select count(*) into v_items     from order_items where order_id = p_order_id;
  select count(*) into v_payments  from payments    where invoice_id in (select id from invoices where order_id = p_order_id);
  select count(*) into v_shipments from shipments   where order_id = p_order_id;

  v_snapshot := jsonb_build_object(
    'order',            to_jsonb(v_order),
    'items',            coalesce((select jsonb_agg(to_jsonb(i)) from order_items i where i.order_id = p_order_id), '[]'::jsonb),
    'invoice',          (select to_jsonb(x) from invoices x where x.order_id = p_order_id),
    'payments',         coalesce((select jsonb_agg(to_jsonb(p)) from payments p where p.invoice_id in (select id from invoices where order_id = p_order_id)), '[]'::jsonb),
    'shipments',        coalesce((select jsonb_agg(to_jsonb(s)) from shipments s where s.order_id = p_order_id), '[]'::jsonb),
    'shipment_history', coalesce((select jsonb_agg(to_jsonb(h)) from shipment_status_history h where h.shipment_id in (select id from shipments where order_id = p_order_id)), '[]'::jsonb)
  );
  insert into deleted_records (kind, label, snapshot) values ('order', v_order.order_number, v_snapshot);

  delete from shipment_status_history where shipment_id in (select id from shipments where order_id = p_order_id);
  delete from shipments   where order_id = p_order_id;
  delete from payments    where invoice_id in (select id from invoices where order_id = p_order_id);
  delete from invoices    where order_id = p_order_id;
  delete from order_items where order_id = p_order_id;
  delete from orders      where id = p_order_id;

  return jsonb_build_object('order_number', v_order.order_number, 'items', v_items, 'invoice', v_has_inv, 'payments', v_payments, 'shipments', v_shipments);
end;
$$;
revoke all on function public._delete_order_core(uuid) from public, anon, authenticated;
grant execute on function public._delete_order_core(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.delete_order(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
begin
  return public._delete_order_core((p->>'order_id')::uuid);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.delete_customer(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id        uuid := (p->>'customer_id')::uuid;
  v_cust      customers%rowtype;
  v_order     uuid;
  v_orders    integer := 0;
  v_payments  integer := 0;
  v_res       jsonb;
begin
  select * into v_cust from customers where id = v_id for update;
  if not found then raise exception 'DEL_ERR:CUSTOMER_NOT_FOUND'; end if;

  insert into deleted_records (kind, label, snapshot) values ('customer', v_cust.name, jsonb_build_object('customer', to_jsonb(v_cust)));

  for v_order in select id from orders where customer_id = v_id order by created_at loop
    v_res := public._delete_order_core(v_order);
    v_orders   := v_orders + 1;
    v_payments := v_payments + (v_res->>'payments')::integer;
  end loop;

  delete from customers where id = v_id;
  return jsonb_build_object('customer', v_cust.name, 'orders', v_orders, 'payments', v_payments);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.delete_payment(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_pay     payments%rowtype;
  v_inv     invoices%rowtype;
  v_paid    numeric(14,2);
  v_balance numeric(14,2);
  v_status  text;
begin
  select * into v_pay from payments where id = (p->>'payment_id')::uuid;
  if not found then raise exception 'DEL_ERR:PAYMENT_NOT_FOUND'; end if;

  select * into v_inv from invoices where id = v_pay.invoice_id for update;   -- serialises with record_payment

  insert into deleted_records (kind, label, snapshot)
  values ('payment', 'PAY-' || upper(left(replace(v_pay.id::text, '-', ''), 8)), jsonb_build_object('payment', to_jsonb(v_pay), 'invoice_before', to_jsonb(v_inv)));

  delete from payments where id = v_pay.id;

  select coalesce(sum(amount_usd), 0) into v_paid from payments where invoice_id = v_inv.id;
  v_balance := v_inv.total_usd - v_paid;
  v_status  := case when v_inv.status = 'cancelled' then 'cancelled'
                    when v_paid <= 0 then 'unpaid'
                    when v_paid >= v_inv.total_usd then 'paid'
                    else 'partially_paid' end;

  update invoices set amount_paid_usd = v_paid, balance_due_usd = v_balance, status = v_status, updated_at = now()
   where id = v_inv.id;

  return jsonb_build_object('invoice_number', v_inv.invoice_number, 'paid', v_paid, 'balance', v_balance, 'status', v_status);
end;
$$;

-- only the server (service_role key) may call these, never the browser-facing roles
revoke all on function public.delete_order(jsonb), public.delete_customer(jsonb), public.delete_payment(jsonb) from public, anon, authenticated;
grant execute on function public.delete_order(jsonb), public.delete_customer(jsonb), public.delete_payment(jsonb) to service_role;

notify pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- VERIFICATION (read-only; run after the SQL above)
-- ----------------------------------------------------------------------------
-- select proname from pg_proc where pronamespace = 'public'::regnamespace
--  and proname in ('delete_order', 'delete_customer', 'delete_payment', '_delete_order_core') order by 1;   -- expect 4 rows
-- select relrowsecurity from pg_class where relname = 'deleted_records';                                    -- expect true
-- select count(*) from public.deleted_records;                                                              -- expect 0
--
-- RECOVERY (only if you delete something by mistake): find it, then re-insert its rows from the JSON.
-- select id, kind, label, deleted_at from public.deleted_records order by deleted_at desc limit 20;
-- select jsonb_pretty(snapshot) from public.deleted_records where id = '<the id above>';
-- (send me that JSON and I will write the exact INSERT statements to restore it)
