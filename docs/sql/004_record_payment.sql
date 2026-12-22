-- ============================================================================
-- PROPOSED MIGRATION 004 — atomic payment recording  (NOT EXECUTED — awaiting your approval)
--
-- Why this is needed
--   Recording a payment means (a) checking the invoice, (b) inserting a payments row and (c) updating the
--   invoice's amount_paid / balance_due / status. The app talks to the database through PostgREST, which runs
--   ONE statement per request. Done from the app, two simultaneous payments could both read the same balance
--   and together overpay the invoice, or a crash between steps could leave the invoice and its payments
--   disagreeing. One database function runs everything in ONE transaction and takes a ROW LOCK on the invoice,
--   so concurrent payments for the same invoice are processed one after another, each seeing the latest balance.
--
-- What it creates (no table, column or constraint is altered; no existing row is touched)
--   * function public.record_payment(p jsonb), callable ONLY by the server (service_role).
--
-- What the function does, in order (all or nothing)
--   1. locks the invoice row                              (SELECT ... FOR UPDATE)
--   2. refuses if the invoice does not exist              -> PAY_ERR:INVOICE_NOT_FOUND
--   3. refuses if the invoice is cancelled                -> PAY_ERR:INVOICE_CANCELLED
--   4. validates the amount (> 0, at most 2 decimals)     -> PAY_ERR:INVALID_AMOUNT
--   5. recomputes "paid so far" as SUM(payments) for the invoice — the payments table is the source of truth,
--      so a payment is never double counted and the invoice column is never trusted blindly
--   6. refuses an amount above the latest balance         -> PAY_ERR:EXCEEDS_BALANCE
--   7. refuses an identical payment saved in the last 20 seconds (double click / retry)  -> PAY_ERR:DUPLICATE
--   8. inserts the payment
--   9. updates the invoice: amount_paid_usd = SUM(payments), balance_due_usd = total - paid,
--      status = 'unpaid' | 'partially_paid' | 'paid', updated_at = now()
--      (invoice totals, subtotal, shipping, dates, number and order link are NOT changed)
--  10. returns the new payment and the updated invoice as JSON
--
-- Notes
--   * Invoice statuses written are 'unpaid', 'partially_paid', 'paid' (same as create_order_with_invoice).
--     Please confirm they pass your invoices status check constraint — see verification query 1 at the bottom.
--   * Payment methods are free text (payments.payment_method is varchar(50) with no enum); the app offers
--     Cash, Bank Transfer, UPI and Other. No constraint is added.
--   * Payments are never updated or deleted by this function. There is no edit / refund / delete here.
--   * If an old invoice's stored amount_paid disagrees with its payments, the next payment brings it back in
--     line with SUM(payments). That is the only existing value this function may correct.
-- ============================================================================

create or replace function public.record_payment(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_invoice_id  uuid;
  v_inv         invoices%rowtype;
  v_amount      numeric(14,2);
  v_raw_amount  numeric;
  v_date        date;
  v_method      text;
  v_ref         text;
  v_notes       text;
  v_paid        numeric(14,2);
  v_balance     numeric(14,2);
  v_status      text;
  v_payment     jsonb;
  v_invoice     jsonb;
  v_payment_id  uuid;
begin
  begin
    v_invoice_id := (p->>'invoice_id')::uuid;
  exception when others then
    raise exception 'PAY_ERR:INVOICE_NOT_FOUND';
  end;

  -- 1. lock the invoice: concurrent payments for this invoice queue up here
  select * into v_inv from invoices where id = v_invoice_id for update;
  if not found then raise exception 'PAY_ERR:INVOICE_NOT_FOUND'; end if;

  -- 2. cancelled invoices accept no payments
  if v_inv.status ilike 'cancel%' then raise exception 'PAY_ERR:INVOICE_CANCELLED'; end if;

  -- 3. validate the input
  begin
    v_raw_amount := nullif(p->>'amount_usd', '')::numeric;
  exception when others then
    raise exception 'PAY_ERR:INVALID_AMOUNT';
  end;
  if v_raw_amount is null or v_raw_amount <= 0 or v_raw_amount <> round(v_raw_amount, 2) or v_raw_amount > 999999.99 then
    raise exception 'PAY_ERR:INVALID_AMOUNT';
  end if;
  v_amount := v_raw_amount;

  begin
    v_date := coalesce(nullif(p->>'payment_date', '')::date, current_date);
  exception when others then
    raise exception 'PAY_ERR:INVALID_DATE';
  end;
  if v_date > current_date + 1 then raise exception 'PAY_ERR:INVALID_DATE'; end if;

  v_method := nullif(left(trim(coalesce(p->>'payment_method', '')), 50), '');
  v_ref    := nullif(left(trim(coalesce(p->>'transaction_reference', '')), 150), '');
  v_notes  := nullif(left(trim(coalesce(p->>'notes', '')), 1000), '');

  -- 4. latest paid / balance, computed from the payments themselves
  select coalesce(sum(amount_usd), 0) into v_paid from payments where invoice_id = v_inv.id;
  v_balance := v_inv.total_usd - v_paid;
  if v_amount > v_balance then raise exception 'PAY_ERR:EXCEEDS_BALANCE'; end if;

  -- 5. identical payment in the last 20 seconds = double submission
  perform 1 from payments
   where invoice_id = v_inv.id
     and amount_usd = v_amount
     and payment_date = v_date
     and coalesce(payment_method, '') = coalesce(v_method, '')
     and coalesce(transaction_reference, '') = coalesce(v_ref, '')
     and created_at > now() - interval '20 seconds';
  if found then raise exception 'PAY_ERR:DUPLICATE'; end if;

  -- 6. insert the payment
  insert into payments (invoice_id, amount_usd, payment_date, payment_method, transaction_reference, notes)
  values (v_inv.id, v_amount, v_date, v_method, v_ref, v_notes)
  returning id into v_payment_id;

  -- 7. update the invoice from the recalculated figures
  v_paid    := v_paid + v_amount;
  v_balance := v_inv.total_usd - v_paid;
  v_status  := case when v_paid <= 0 then 'unpaid' when v_paid >= v_inv.total_usd then 'paid' else 'partially_paid' end;

  update invoices
     set amount_paid_usd = v_paid,
         balance_due_usd = v_balance,
         status          = v_status,
         updated_at      = now()
   where id = v_inv.id;

  select to_jsonb(pm) into v_payment from payments pm where pm.id = v_payment_id;
  select to_jsonb(i)  into v_invoice from invoices i  where i.id = v_inv.id;
  return jsonb_build_object('payment', v_payment, 'invoice', v_invoice);
end;
$$;

-- Only the server (service_role key) may call it; never the browser-facing roles.
revoke all on function public.record_payment(jsonb) from public, anon, authenticated;
grant execute on function public.record_payment(jsonb) to service_role;

notify pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- VERIFICATION QUERIES (read-only). Run query 1 BEFORE approving; query 2 after running the migration.
-- ----------------------------------------------------------------------------
-- 1) Constraints and triggers on invoices/payments — confirm 'partially_paid' and 'paid' are allowed statuses
--    and that no trigger will fight the update:
--      select conrelid::regclass as tbl, conname, pg_get_constraintdef(oid) as rule
--      from pg_constraint
--      where conrelid in ('public.invoices'::regclass, 'public.payments'::regclass) and contype in ('c', 'u')
--      union all
--      select tgrelid::regclass, tgname, pg_get_triggerdef(oid)
--      from pg_trigger
--      where tgrelid in ('public.invoices'::regclass, 'public.payments'::regclass) and not tgisinternal;
--
-- 2) After running, the function exists and only service_role can execute it:
--      select p.proname, p.prosecdef as security_definer,
--             has_function_privilege('anon', p.oid, 'execute')         as anon_can_run,
--             has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_run,
--             has_function_privilege('service_role', p.oid, 'execute')  as service_role_can_run
--      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--      where n.nspname = 'public' and p.proname = 'record_payment';
--    Expected: security_definer = false, anon false, authenticated false, service_role true.
