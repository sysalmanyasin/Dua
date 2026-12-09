-- 1503_gw_requests.sql — Candela Gateway, Phase 2: the on-demand report queue. (Design: docs/modules/gateway-design.md, section 4.)
--
-- Safe as merged: the master switch is OFF and the list of report types is EMPTY, so no request can be made.
-- Browsers get no table access at all; they use the gw_request_* functions below, which check has_perm and validate every parameter
-- here in the database (so calling a function directly cannot skip a check). The app never sends SQL: only a query_id and values.
-- The gateway side (claim, submit) is service role only, called by an Edge Function after gw_auth_device.

insert into public.permissions (key, description) values
 ('gateway.manage', 'Switch Candela on-demand reports on or off and see gateway health (no role has it by default)');

create table public.gw_settings (
  id               boolean primary key default true check (id),   -- one row only
  requests_enabled boolean not null default false,
  updated_at       timestamptz not null default now(),
  updated_by       uuid
);
insert into public.gw_settings default values;

-- The allow-list. A row is added by a reviewed migration together with its hash-locked .sql file.
-- params: {"name": {"type": "date"|"int"|"text", "required": bool, "min": n, "max": n}}  (min/max: value for int, length for text)
create table public.gw_report_types (
  query_id       text primary key check (query_id ~ '^[a-z][a-z0-9_]{2,59}$'),
  title          text not null check (length(btrim(title)) between 1 and 80),
  permission     text not null references public.permissions(key),
  params         jsonb not null default '{}' check (jsonb_typeof(params) = 'object'),
  max_days       integer check (max_days between 1 and 366),   -- longest from..to window, both days included
  row_cap        integer not null check (row_cap between 1 and 5000),
  schema_version integer not null default 1,
  enabled        boolean not null default false
);

create table public.gw_requests (
  id           uuid primary key,                      -- made by the app: sending the same request twice stores it once
  query_id     text not null references public.gw_report_types(query_id),
  params       jsonb not null,
  requested_by uuid not null,
  status       text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'expired')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '2 minutes',
  lease_until  timestamptz,
  claimed_by   uuid references public.gw_devices(id) on delete set null,
  finished_at  timestamptz,
  extracted_at timestamptz,
  row_count    integer,
  result       jsonb,
  error        text check (error is null or length(error) <= 500)
);
create index gw_requests_open_idx on public.gw_requests (created_at) where status in ('queued', 'running');
create index gw_requests_user_idx on public.gw_requests (requested_by, created_at desc);

alter table public.gw_settings enable row level security;
alter table public.gw_report_types enable row level security;
alter table public.gw_requests enable row level security;
revoke all on public.gw_settings, public.gw_report_types, public.gw_requests from public, anon, authenticated;
grant all on public.gw_settings, public.gw_report_types, public.gw_requests to service_role;

-- Returns the parameters if every one is allowed, present when required, of the right type and in range; raises otherwise.
create function public.gw_check_params(p_spec jsonb, p_max_days integer, p_params jsonb)
returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare r record; v jsonb; t text; d date; d_from date; d_to date; n numeric;
  today date := (now() at time zone 'Asia/Karachi')::date;
begin
  if p_params is null or jsonb_typeof(p_params) <> 'object' then
    raise exception 'parameters must be an object' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_params) k where not p_spec ? k) then
    raise exception 'unknown parameter' using errcode = '22023';
  end if;
  for r in select key, value from jsonb_each(p_spec) loop
    v := p_params -> r.key;
    if v is null then
      if coalesce((r.value ->> 'required')::boolean, false) then
        raise exception 'missing parameter %', r.key using errcode = '22023';
      end if;
      continue;
    end if;
    t := p_params ->> r.key;
    case r.value ->> 'type'
      when 'date' then
        if jsonb_typeof(v) <> 'string' or t !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then
          raise exception '% must be a date like 2026-12-31', r.key using errcode = '22023';
        end if;
        begin d := t::date; exception when others then
          raise exception '% is not a real date', r.key using errcode = '22023';
        end;
        if d > today then raise exception '% is in the future', r.key using errcode = '22023'; end if;
        if r.key = 'from' then d_from := d; elsif r.key = 'to' then d_to := d; end if;
      when 'int' then
        if jsonb_typeof(v) <> 'number' then raise exception '% must be a number', r.key using errcode = '22023'; end if;
        n := t::numeric;
        if n <> trunc(n) or n < coalesce((r.value ->> 'min')::numeric, 0) or n > coalesce((r.value ->> 'max')::numeric, 2147483647) then
          raise exception '% is out of range', r.key using errcode = '22023';
        end if;
      when 'text' then
        if jsonb_typeof(v) <> 'string' or t ~ '[[:cntrl:]]'
           or length(btrim(t)) < coalesce((r.value ->> 'min')::int, 1) or length(t) > coalesce((r.value ->> 'max')::int, 60) then
          raise exception '% is not valid text', r.key using errcode = '22023';
        end if;
      else
        raise exception 'report type is set up wrongly' using errcode = '22023';
    end case;
  end loop;
  if p_max_days is not null and (d_from is null or d_to is null) then
    raise exception 'both a start and an end date are required' using errcode = '22023';
  end if;
  if d_from is not null and d_to is not null then
    if d_to < d_from then raise exception 'the end date is before the start date' using errcode = '22023'; end if;
    if p_max_days is not null and d_to - d_from + 1 > p_max_days then
      raise exception 'the date range is longer than % days', p_max_days using errcode = '22023';
    end if;
  end if;
  return p_params;
end $$;

-- Housekeeping, called before a request is made or claimed. A request that waited too long is expired and never run later.
-- A request whose gateway stopped answering is failed, not queued again, so nothing runs twice. Results are removed after one day;
-- the request id is remembered for 30 days, so an old request sent again is not run again.
create function public.gw_requests_sweep()
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.gw_requests set status = 'expired', finished_at = now()
   where status = 'queued' and expires_at <= now();
  update public.gw_requests set status = 'failed', finished_at = now(), error = 'The gateway did not answer in time.'
   where status = 'running' and lease_until <= now();
  update public.gw_requests set result = null where result is not null and created_at <= now() - interval '24 hours';
  delete from public.gw_requests where created_at < now() - interval '30 days';
end $$;

create function public.gw_request_create(p_id uuid, p_query_id text, p_params jsonb)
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
  if (select count(*) from public.gw_requests where requested_by = uid and status in ('queued', 'running')) >= 3 then
    raise exception 'please wait for your earlier reports to finish' using errcode = '53400';
  end if;
  insert into public.gw_requests (id, query_id, params, requested_by) values (p_id, p_query_id, v_params, uid);
  perform public.log_activity('gateway.report_requested', 'gw_requests', p_id::text, null,
    jsonb_build_object('query_id', p_query_id, 'params', v_params), null);
  return jsonb_build_object('id', p_id, 'status', 'queued');
end $$;

-- Own requests only, and only while the permission is still held.
create function public.gw_request_get(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.gw_requests; v_perm text; v_status text;
begin
  select * into r from public.gw_requests where id = p_id and requested_by = auth.uid();
  select permission into v_perm from public.gw_report_types where query_id = r.query_id;
  if r.id is null or not public.has_perm(v_perm) then raise exception 'not allowed' using errcode = '42501'; end if;
  v_status := case when r.status = 'queued' and r.expires_at <= now() then 'expired'
                   when r.status = 'running' and r.lease_until <= now() then 'failed'
                   else r.status end;
  return jsonb_build_object('id', r.id, 'query_id', r.query_id, 'params', r.params, 'status', v_status,
    'created_at', r.created_at, 'extracted_at', r.extracted_at, 'row_count', r.row_count,
    'result', case when r.created_at > now() - interval '24 hours' then r.result end,
    'error', case when v_status = 'failed' then coalesce(r.error, 'The gateway did not answer in time.') end);
end $$;

create function public.gw_requests_set_enabled(p_on boolean)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old boolean;
begin
  if not public.has_perm('gateway.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_on is null then raise exception 'on or off is required' using errcode = '22023'; end if;
  select requests_enabled into v_old from public.gw_settings for update;
  update public.gw_settings set requests_enabled = p_on, updated_at = now(), updated_by = auth.uid() where id;
  perform public.log_activity('gateway.requests_switched', 'gw_settings', 'requests',
    jsonb_build_object('enabled', v_old), jsonb_build_object('enabled', p_on), null);
  return p_on;
end $$;

-- Gateway: take the oldest waiting request, or null. One report runs at a time (the gateway never has two report queries open).
create function public.gw_request_claim(p_device uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.gw_requests; t public.gw_report_types;
begin
  if not exists (select 1 from public.gw_devices where id = p_device and enabled and revoked_at is null) then return null; end if;
  perform pg_advisory_xact_lock(hashtext('gw_request_claim'));
  perform public.gw_requests_sweep();
  if not (select requests_enabled from public.gw_settings) then return null; end if;
  if exists (select 1 from public.gw_requests where status = 'running') then return null; end if;
  select q.* into r from public.gw_requests q
    join public.gw_report_types y on y.query_id = q.query_id and y.enabled
   where q.status = 'queued' order by q.created_at, q.id limit 1 for update of q skip locked;
  if r.id is null then return null; end if;
  select * into t from public.gw_report_types where query_id = r.query_id;
  update public.gw_requests set status = 'running', claimed_by = p_device, lease_until = now() + interval '90 seconds' where id = r.id;
  return jsonb_build_object('id', r.id, 'query_id', r.query_id, 'params', r.params, 'row_cap', t.row_cap, 'schema_version', t.schema_version);
end $$;

-- Gateway: hand back a result or an error. Accepted once, from the device that claimed it, while its lease lasts.
create function public.gw_request_submit(p_device uuid, p_id uuid, p_result jsonb, p_extracted_at timestamptz, p_error text)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.gw_requests; v_cap integer; v_error text := p_error;
begin
  if not exists (select 1 from public.gw_devices where id = p_device and enabled and revoked_at is null) then return false; end if;
  select * into r from public.gw_requests
   where id = p_id and claimed_by = p_device and status = 'running' and lease_until > now() for update;
  if r.id is null then return false; end if;
  select row_cap into v_cap from public.gw_report_types where query_id = r.query_id;
  if v_error is null then
    if p_result is null or jsonb_typeof(p_result) <> 'array' or p_extracted_at is null then
      v_error := 'The gateway sent an unreadable result.';
    elsif jsonb_array_length(p_result) > v_cap or octet_length(p_result::text) > 4 * 1024 * 1024 then
      v_error := 'The result is too large. Choose a shorter period.';
    end if;
  end if;
  if v_error is null then
    update public.gw_requests set status = 'done', result = p_result, row_count = jsonb_array_length(p_result),
      extracted_at = p_extracted_at, finished_at = now() where id = r.id;
  else
    update public.gw_requests set status = 'failed', error = left(v_error, 500), finished_at = now() where id = r.id;
  end if;
  return true;
end $$;

revoke all on function public.gw_check_params(jsonb, integer, jsonb) from public, anon, authenticated;
revoke all on function public.gw_requests_sweep() from public, anon, authenticated;
revoke all on function public.gw_request_create(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.gw_request_get(uuid) from public, anon, authenticated;
revoke all on function public.gw_requests_set_enabled(boolean) from public, anon, authenticated;
revoke all on function public.gw_request_claim(uuid) from public, anon, authenticated;
revoke all on function public.gw_request_submit(uuid, uuid, jsonb, timestamptz, text) from public, anon, authenticated;
grant execute on function public.gw_request_create(uuid, text, jsonb) to authenticated;
grant execute on function public.gw_request_get(uuid) to authenticated;
grant execute on function public.gw_requests_set_enabled(boolean) to authenticated;
grant execute on function public.gw_request_claim(uuid) to service_role;
grant execute on function public.gw_request_submit(uuid, uuid, jsonb, timestamptz, text) to service_role;

comment on table public.gw_requests is 'On-demand Candela report queue. No browser grant: use gw_request_create / gw_request_get. Results are removed after a day, rows after 30 days.';
comment on table public.gw_report_types is 'Allow-list of on-demand reports. Rows are added only by reviewed migrations.';
comment on table public.gw_settings is 'Master switch for on-demand reports (off until the owner turns it on).';

-- Hourly housekeeping, so results are removed even when nobody asks for a report and the gateway is off.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('gw-requests-sweep', '40 * * * *', 'select public.gw_requests_sweep()');
  end if;
end $$;
