-- 0313 (Inventory): inventory_stock_totals(), an INTERNAL read for Sales' Daily Check List auto-fill (docs/MODULES.md 8).
--
-- The two stock figures Home already shows, plus when the stock data was last refreshed, in one answer:
--   stockValue     sum of qty x price over ACTIVE products with qty above zero, at selling price
--   negativeValue  sum of qty x price over ACTIVE products with qty below zero (a negative number)
--   negativeCount  how many active products are below zero
--   syncedAt       time of the latest successful sync (inventory_sync_log, status 'ok'), or null when there is none
-- The formulas are the same as inventory_cover_summary() (0311), including its float8 arithmetic and rounding to 2 decimals, so
-- the check list and Home can never disagree by a rounding step. A test compares the two on the same data.
-- Inventory keeps only the latest stock (OD-3), so this is "now", not a past day; syncedAt says how fresh "now" is.
--
-- Internal only, like closing_ops_summary (0227): not callable from the browser. Sales' own door function checks the caller's
-- permission and calls this one.
create or replace function public.inventory_stock_totals() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb; v_synced timestamptz;
begin
  select max(l.synced_at) into v_synced from public.inventory_sync_log l where l.status = 'ok';
  select jsonb_build_object(
    'stockValue', round(coalesce(sum(case when q.qty > 0 then q.qty * q.price end), 0)::numeric, 2),
    'negativeValue', round(coalesce(sum(q.qty * q.price) filter (where q.qty < 0), 0)::numeric, 2),
    'negativeCount', count(*) filter (where q.qty < 0),
    'syncedAt', v_synced
  ) into v
  from (select p.qty::float8 as qty, p.price::float8 as price from public.inventory_products p where p.active) q;
  return v;
end $$;
revoke all on function public.inventory_stock_totals() from public, anon, authenticated;
