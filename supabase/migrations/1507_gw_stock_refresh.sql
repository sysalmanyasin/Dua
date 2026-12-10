-- 1507_gw_stock_refresh.sql — Candela Gateway: a live "Sync now" for the stock data.
--
-- Safe as merged: the new request type arrives DISABLED, and the master switch is its own setting. Nothing changes until the owner
-- switches it on in the Gateway screen. The shop computer's poller must also be the new version (it ignores a type it does not know).
--
-- What it adds: a request type 'stock_refresh' (no parameters). The poller on SERVER16 answers it by running the same full read and
-- upload as the hourly task (Invoke-GatewayCycle.ps1), and the server applies it exactly like an hourly upload. Needs inventory.sync,
-- the permission the old Sync screen already used. At most one every 5 minutes for the whole shop, because it runs the heavy product read.
-- The only change to an existing function is that rule in gw_request_create (everything else in it is as in 1503).

insert into public.gw_report_types (query_id, title, permission, params, max_days, row_cap, schema_version, enabled) values
 ('stock_refresh', 'Stock update (Sync now)', 'inventory.sync', '{}', null, 1, 1, false);

create or replace function public.gw_request_create(p_id uuid, p_query_id text, p_params jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.gw_report_types; r public.gw_requests; v_params jsonb; uid uuid := auth.uid();
begin
  select * into t from public.gw_report_types where query_id = p_query_id and enabled;
  -- unknown, switched off and "not yours" look the same
  if uid is null or t.query_id is null or not public.has_perm(t.permission) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_id is null then raise exception 'request id is missing' using errcode = '22023'; end if;
  v_params := public.gw_check_params(t.params, t.max_days, p_params);
  perform pg_advisory_xact_lock(hashtext('gw_request:' || uid::text));
  perform public.gw_requests_sweep();
  select * into r from public.gw_requests where id = p_id;
  if r.id is not null then
    if r.requested_by <> uid or r.query_id <> p_query_id or r.params <> v_params then
      raise exception 'request id already used' using errcode = '23505';
    end if;
    return jsonb_build_object('id', r.id, 'status', r.status);
  end if;
  if not (select requests_enabled from public.gw_settings) then
    raise exception 'on-demand reports are switched off' using errcode = '55000';
  end if;
  -- A stock update runs the heavy product read, so only one is allowed every 5 minutes for the whole shop (not per person).
  if p_query_id = 'stock_refresh' then
    perform pg_advisory_xact_lock(hashtext('gw_stock_refresh'));
    if exists (select 1 from public.gw_requests where query_id = 'stock_refresh' and id <> p_id
                and status in ('queued', 'running', 'done') and created_at > now() - interval '5 minutes') then
      raise exception 'a stock update was just requested' using errcode = '53400';
    end if;
  end if;
  if (select count(*) from public.gw_requests where requested_by = uid and status in ('queued', 'running')) >= 3 then
    raise exception 'please wait for your earlier reports to finish' using errcode = '53400';
  end if;
  insert into public.gw_requests (id, query_id, params, requested_by) values (p_id, p_query_id, v_params, uid);
  perform public.log_activity('gateway.report_requested', 'gw_requests', p_id::text, null,
    jsonb_build_object('query_id', p_query_id, 'params', v_params), null);
  return jsonb_build_object('id', p_id, 'status', 'queued');
end $$;

