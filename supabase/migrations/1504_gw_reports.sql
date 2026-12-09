-- 1504_gw_reports.sql — Candela Gateway, Phase 2: register the first three reports and give the screens what they need.
-- The reports arrive DISABLED (their figures are not yet reconciled with Candela) and the master switch (1503) stays off.
-- Values must match candela-gateway/reports.json (a unit test compares them).

insert into public.gw_report_types (query_id, title, permission, params, max_days, row_cap, schema_version, enabled) values
 ('sales_range', 'Sales by date', 'candela.view',
  '{"from":{"type":"date","required":true},"to":{"type":"date","required":true}}', 366, 400, 1, false),
 ('returns_by_date', 'Returns by date', 'candela.view',
  '{"from":{"type":"date","required":true},"to":{"type":"date","required":true}}', 31, 5000, 1, false),
 ('product_ledger', 'Product ledger', 'candela.view',
  '{"code":{"type":"text","required":true,"min":1,"max":50},"from":{"type":"date","required":true},"to":{"type":"date","required":true}}', 92, 5000, 1, false);

-- What the signed-in person may ask for right now, and whether the gateway PC has been heard from.
create function public.gw_reports_list()
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'on', (select requests_enabled from public.gw_settings),
    'last_seen_at', case when exists (select 1 from public.gw_report_types t where public.has_perm(t.permission))
      then (select max(last_seen_at) from public.gw_devices where enabled and revoked_at is null) end,
    'reports', coalesce((select jsonb_agg(jsonb_build_object('query_id', t.query_id, 'title', t.title, 'params', t.params,
        'max_days', t.max_days) order by t.title)
      from public.gw_report_types t where t.enabled and public.has_perm(t.permission)), '[]'::jsonb));
$$;

-- Owner health view.
create function public.gw_overview()
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_perm('gateway.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'on', (select requests_enabled from public.gw_settings),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'enabled', enabled and revoked_at is null,
        'last_seen_at', last_seen_at) order by name) from public.gw_devices), '[]'::jsonb),
    'datasets', coalesce((select jsonb_agg(jsonb_build_object('dataset', dataset, 'last_ok_at', last_ok_at,
        'last_error_at', last_error_at, 'last_error', last_error, 'row_count', row_count, 'last_mode', last_mode) order by dataset)
      from public.gw_status), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('query_id', query_id, 'title', title, 'enabled', enabled) order by title)
      from public.gw_report_types), '[]'::jsonb),
    'last_day', coalesce((select jsonb_object_agg(status, n) from
      (select status, count(*) n from public.gw_requests where created_at > now() - interval '24 hours' group by status) s), '{}'::jsonb));
end $$;

create function public.gw_report_set_enabled(p_query_id text, p_on boolean)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old boolean;
begin
  if not public.has_perm('gateway.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  select enabled into v_old from public.gw_report_types where query_id = p_query_id for update;
  if v_old is null or p_on is null then raise exception 'unknown report' using errcode = '22023'; end if;
  update public.gw_report_types set enabled = p_on where query_id = p_query_id;
  perform public.log_activity('gateway.report_switched', 'gw_report_types', p_query_id,
    jsonb_build_object('enabled', v_old), jsonb_build_object('enabled', p_on), null);
  return p_on;
end $$;

revoke all on function public.gw_reports_list() from public, anon, authenticated;
revoke all on function public.gw_overview() from public, anon, authenticated;
revoke all on function public.gw_report_set_enabled(text, boolean) from public, anon, authenticated;
grant execute on function public.gw_reports_list() to authenticated;
grant execute on function public.gw_overview() to authenticated;
grant execute on function public.gw_report_set_enabled(text, boolean) to authenticated;
