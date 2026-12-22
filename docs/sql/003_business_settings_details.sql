-- =====================================================================================
-- 003  Business contact details for the invoice PDF   (NOT EXECUTED — needs your approval)
-- =====================================================================================
-- WHY
--   The invoice PDF prints the business address, phone, email and website from the
--   `business_settings` table. In your database those four columns are currently EMPTY, so
--   the PDF shows only the business name. The values below are copied from the invoice
--   sample you supplied (INV00066). They are NOT guessed — but please check every line.
--
-- WHAT IT CHANGES
--   One row (the existing business_settings row). Each column is only filled in if it is
--   currently NULL or empty (coalesce / nullif), so anything you have already set is kept.
--   Nothing else is touched: no invoices, orders, payments, prices or other tables.
--
-- CHECK BEFORE RUNNING
--   * The email below comes from your sample invoice. It differs from your admin login email
--     (moongilhair@gmail.com). Change it if the sample was wrong.
--   * The phone number is the one you gave for WhatsApp.
--
-- HOW TO RUN: Supabase -> SQL Editor -> New query -> paste -> Run.
-- =====================================================================================

update public.business_settings
set
  address = coalesce(nullif(trim(address), ''), E'13/15A Directors Colony,\n4th Gate, kodambakkam, chennai-24\nIndia'),
  phone   = coalesce(nullif(trim(phone),   ''), '+917871428829'),
  email   = coalesce(nullif(trim(email),   ''), 'vigneshruthi05@gmail.com'),
  website = coalesce(nullif(trim(website), ''), 'www.moongilhairs.com'),
  updated_at = now();

-- VERIFY (read-only): one row, with the four fields filled in.
select business_name, address, phone, email, website, invoice_terms, default_currency
from public.business_settings;
