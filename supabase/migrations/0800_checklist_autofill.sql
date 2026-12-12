-- 0800 (Sales and Daily Check List range): checklist_autofill(p_date), the browser-facing door for the Daily Check List item 24 (Stocks Report) auto-fill.
--
-- A check list dated D uses the sale report of D minus 1 (the "sale day"). Needs checklist.fill, like checklist_save_day. It reads
-- Sales' own tables for the sale day and asks the two providers for the rest through their internal functions
-- (docs/MODULES.md 8): str_received_value (STR, 0506) and inventory_stock_totals (Inventory, 0313). The people who fill the list
-- need neither str.view nor inventory.view; this door adds no new exposure because staff type these same numbers today.
-- Read-only: it saves nothing (the form still saves through checklist_save_day), so no idempotency key is needed.
--
-- Returns { date, saleDate, asOf, fields, sources }.
--   fields   form field keys with whole-rupee numbers, only for sources that gave a usable value:
--            s_cashsale / s_cashreturn / s_creditsale / s_creditreturn (sale report), s_receive (STR), s_closing / s_negstock (stock).
--   sources  one entry per source, each with a status: 'ok', 'missing' (nothing to show yet), 'stale' (stock sync older than
--            3 hours; values still given) or 'failed' (that source could not be read). A failing source never blocks the others.
-- Rules (plan, section 2):
--   cash side   = methods in sections Cash and Banks: sign add minus sign sub (the Cash Returns line is the sub). s_cashreturn is
--                 the sub total, as a positive number.
--   credit side = section Credit Clients: sign add minus sign sub. s_creditreturn is the sub total, as a positive number.
--   Every figure is rounded to a whole rupee. The negative stock value stays a negative number, as on Home (decision D2).
--   The closing stock is the live value stamped with its sync time (decision D1, option A), not a true end-of-day figure.
--   sources.sales also carries reportTotal, netDiff (rounded cash + credit minus the report grand total) and netMatches (within 1).
create or replace function public.checklist_autofill(p_date date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  today date := (now() at time zone 'Asia/Karachi')::date;
  v_sale date; v_fields jsonb := '{}'::jsonb; v_src jsonb := '{}'::jsonb;
  hdr public.daily_sales;
  c_add numeric; c_sub numeric; k_add numeric; k_sub numeric; v_cash numeric; v_credit numeric; v_diff numeric;
  r jsonb; v_synced timestamptz; v_age int;
begin
  if not public.has_perm('checklist.fill') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_date is null or p_date > today + 1 or p_date < date '2000-01-02' then raise exception 'bad request'; end if;
  v_sale := p_date - 1;

  -- sale report of the sale day (Sales' own tables)
  select * into hdr from public.daily_sales where business_date = v_sale;
  if not found then
    v_src := v_src || jsonb_build_object('sales', jsonb_build_object('status', 'missing',
      'reason', 'Sale report for ' || to_char(v_sale, 'DD Mon') || ' not entered yet'));
  else
    select coalesce(sum(l.amount) filter (where m.section in ('Cash', 'Banks') and m.sign = 'add'), 0),
           coalesce(sum(l.amount) filter (where m.section in ('Cash', 'Banks') and m.sign = 'sub'), 0),
           coalesce(sum(l.amount) filter (where m.section = 'Credit Clients' and m.sign = 'add'), 0),
           coalesce(sum(l.amount) filter (where m.section = 'Credit Clients' and m.sign = 'sub'), 0)
      into c_add, c_sub, k_add, k_sub
    from public.daily_sale_lines l join public.payment_methods m on m.code = l.method_code
    where l.business_date = v_sale;
    v_cash := round(c_add - c_sub, 0); v_credit := round(k_add - k_sub, 0);
    v_diff := v_cash + v_credit - hdr.total;
    v_fields := v_fields || jsonb_build_object('s_cashsale', v_cash, 's_cashreturn', round(c_sub, 0),
                                               's_creditsale', v_credit, 's_creditreturn', round(k_sub, 0));
    v_src := v_src || jsonb_build_object('sales', jsonb_build_object('status', 'ok', 'reportTotal', hdr.total,
      'netDiff', v_diff, 'netMatches', abs(v_diff) <= 1, 'updatedAt', hdr.updated_at));
  end if;

  -- stock received on the sale day (STR, internal)
  begin
    r := public.str_received_value(v_sale);
    v_fields := v_fields || jsonb_build_object('s_receive', round((r->>'value')::numeric, 0));
    v_src := v_src || jsonb_build_object('receive', jsonb_build_object('status', 'ok', 'strCount', (r->>'str_count')::int));
  exception when others then
    v_src := v_src || jsonb_build_object('receive', jsonb_build_object('status', 'failed',
      'reason', 'Stock received could not be read from STR'));
  end;

  -- closing and negative stock now (Inventory, internal)
  begin
    r := public.inventory_stock_totals();
    v_synced := (r->>'syncedAt')::timestamptz;
    if v_synced is null then
      v_src := v_src || jsonb_build_object('stock', jsonb_build_object('status', 'missing', 'reason', 'No successful stock sync yet'));
    else
      v_age := floor(extract(epoch from (now() - v_synced)) / 60);
      v_fields := v_fields || jsonb_build_object('s_closing', round((r->>'stockValue')::numeric, 0),
                                                 's_negstock', round((r->>'negativeValue')::numeric, 0));
      v_src := v_src || jsonb_build_object('stock', jsonb_strip_nulls(jsonb_build_object(
        'status', case when v_age > 180 then 'stale' else 'ok' end, 'syncedAt', v_synced, 'ageMinutes', v_age,
        'negativeCount', (r->>'negativeCount')::int,
        'reason', case when v_age > 180 then 'Stock data last synced ' || (v_age / 60) || ' hours ago' end)));
    end if;
  exception when others then
    v_src := v_src || jsonb_build_object('stock', jsonb_build_object('status', 'failed',
      'reason', 'Stock figures could not be read from Inventory'));
  end;

  return jsonb_build_object('date', p_date, 'saleDate', v_sale, 'asOf', now(), 'fields', v_fields, 'sources', v_src);
end $$;
revoke all on function public.checklist_autofill(date) from public, anon, authenticated;
grant execute on function public.checklist_autofill(date) to authenticated;
