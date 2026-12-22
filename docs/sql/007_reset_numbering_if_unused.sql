-- ============================================================================
-- OPTIONAL - FOR YOUR REVIEW. NOT EXECUTED. Run it yourself in Supabase -> SQL Editor.
--
-- WHY: during testing of Feature 05 ("npm run verify:orders") the real create_order_with_invoice() function was
-- called several times. Each call takes the next number from invoice_number_seq / order_number_seq, and sequences are
-- never rolled back. The test orders/invoices were deleted, but the counters moved on. So your first REAL invoice
-- would not be INV00067. This puts the counters back, but ONLY while there are no invoices and no orders at all;
-- if either table has any row the statement does nothing, so it can never cause a duplicate number.
--
-- Step 1 (read-only): see where the counters are now.
--   select sequencename, last_value from pg_sequences
--    where schemaname = 'public' and sequencename in ('invoice_number_seq', 'order_number_seq');
--   select (select count(*) from public.invoices) as invoices, (select count(*) from public.orders) as orders;
--
-- Step 2: reset (guarded).
-- ============================================================================
do $$
begin
  if (select count(*) from public.invoices) = 0 and (select count(*) from public.orders) = 0 then
    perform setval('public.invoice_number_seq', 67, false);   -- next invoice = <prefix>00067
    perform setval('public.order_number_seq',   1,  false);   -- next order   = ORD00001
    raise notice 'Numbering reset: next invoice is 00067, next order is ORD00001.';
  else
    raise notice 'Nothing changed: invoices or orders already exist.';
  end if;
end $$;
