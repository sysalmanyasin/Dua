-- 1702_win_widget_ops: the Windows widget also shows the Owner's "Latest closing summary" and the month forecast (range 1700-1749).
-- Adds to the answer of win_widget_summary (1701), changing nothing that was already in it, so a widget that is not updated yet keeps working:
--   closing_ops  the latest submitted closing: Carried CC, Total Deposits, Book Bills, Manual Returns (the same figures as the Home card;
--                read through Closing's own closing_ops_summary, 0227). null unless the person ALSO holds ops.view right now.
--   month.days_in_month, month.elapsed (the last day of the month with sales, as in the Sales dashboard), month.forecast (daily average
--   x days in month), month.need_per_day (what each remaining day must sell to reach the target) and month.left_days.
-- The widget still has no way to write anything.
create or replace function public.win_widget_summary(p_device_id uuid, p_token_hash text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d public.win_widget_devices;
  v_today date := (now() at time zone 'Asia/Karachi')::date;
  v_mstart date := date_trunc('month', (now() at time zone 'Asia/Karachi'))::date;
  ld record; v_mtd numeric; v_days int; v_target numeric; v_life numeric; v_months int;
  v_dim int := extract(day from (date_trunc('month', v_mstart::timestamp) + interval '1 month - 1 day'))::int;
  v_elapsed int; v_forecast numeric; v_left int; v_need numeric; v_ops jsonb := null; v_cl jsonb;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into d from public.win_widget_devices
   where id = p_device_id and token_hash is not null and token_hash = p_token_hash and revoked_at is null;
  if not found then return null; end if;
  if not public.app_user_has(d.user_id, 'sales.view_history') then return null; end if;
  update public.win_widget_devices set last_seen_at = now() where id = d.id;

  select business_date, total, diff, customers into ld from public.daily_sales where business_date < v_today order by business_date desc limit 1;
  select coalesce(sum(total), 0), count(*) into v_mtd, v_days from public.daily_sales where business_date >= v_mstart and business_date <= v_today;
  select coalesce(max(extract(day from business_date))::int, 0) into v_elapsed
    from public.daily_sales where business_date >= v_mstart and business_date <= v_today and total > 0;
  select target into v_target from public.sales_targets where month = v_mstart;
  select coalesce(sum(total), 0), count(*) into v_life, v_months from public.v_monthly_full where month >= date '2020-04-01' and month <= v_mstart;

  v_forecast := case when v_elapsed > 0 then v_mtd / v_elapsed * v_dim else null end;
  v_left := greatest(v_dim - v_elapsed, 0);
  v_need := case when v_target is null or v_left = 0 then null else greatest(0, (v_target - v_mtd) / v_left) end;

  if public.app_user_has(d.user_id, 'ops.view') then
    v_cl := public.closing_ops_summary();
    if coalesce((v_cl ->> 'has_closing')::boolean, false) then
      v_ops := jsonb_build_object(
        'date', v_cl -> 'business_date', 'day_no', v_cl -> 'day_no', 'kind', v_cl -> 'kind', 'seq', v_cl -> 'seq', 'mode', v_cl -> 'mode',
        'carried_cc', v_cl -> 'carried_cc', 'deposits', v_cl -> 'deposits',
        'book_bills', v_cl -> 'book_bills', 'manual_returns', v_cl -> 'manual_returns');
    end if;
  end if;

  return jsonb_build_object(
    'as_of', now(),
    'closing', case when ld.business_date is null then null
                    else jsonb_build_object('date', ld.business_date, 'total', ld.total, 'diff', ld.diff, 'customers', ld.customers) end,
    'closing_ops', v_ops,
    'lifetime', jsonb_build_object('total', v_life, 'months', v_months),
    'month', jsonb_build_object('month', v_mstart, 'total', v_mtd, 'days', v_days, 'target', v_target,
                                'days_in_month', v_dim, 'elapsed', v_elapsed, 'forecast', v_forecast,
                                'left_days', v_left, 'need_per_day', v_need));
end $$;
revoke all on function public.win_widget_summary(uuid, text) from public, anon, authenticated;
grant execute on function public.win_widget_summary(uuid, text) to service_role;
-- Rollback: re-run the function body of 1701_win_widget.sql (create or replace), nothing else changes.
