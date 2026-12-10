-- 1501_gw_functions.sql — Candela Gateway, Phase 1: the functions the ingest Edge Function and the owner call.
-- Every function here is SECURITY DEFINER with a pinned search_path and is executable by the service role only
-- (execute revoked from public, anon, authenticated in this same migration; see KI-1).
-- The owner registers a device from the Supabase SQL editor (the database owner may always execute):
--     select public.gw_register_device('SERVER16', '<64 hex characters: the SHA-256 of the token>');
-- The token itself is generated on the gateway PC, never sent to Supabase, never written in chat; only its hash is stored.

-- Register a device. Returns its id.
create function public.gw_register_device(p_name text, p_token_hash text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if p_name is null or length(btrim(p_name)) not between 1 and 80 then
    raise exception 'invalid device name' using errcode = '22023';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'token hash must be 64 lowercase hex characters' using errcode = '22023';
  end if;
  insert into public.gw_devices (name, token_hash) values (btrim(p_name), p_token_hash) returning id into v_id;
  return v_id;
end $$;

-- Revoke a device at once. Returns true if a device was revoked now, false if it was unknown or already revoked.
create function public.gw_revoke_device(p_id uuid)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n integer;
begin
  update public.gw_devices set enabled = false, revoked_at = now() where id = p_id and revoked_at is null;
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;

-- The Edge Function asks: whose token is this? Returns the device id, or null for an unknown, disabled or revoked token
-- (all three look the same to the caller). Records that the device was seen.
create function public.gw_auth_device(p_token_hash text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  update public.gw_devices set last_seen_at = now()
   where token_hash = p_token_hash and enabled and revoked_at is null
  returning id into v_id;
  return v_id;
end $$;

-- Write the outcome of one ingest. p_row_counts is the snapshot's row_counts object (dataset name -> number).
-- A failure keeps last_ok_at of every dataset; only the 'snapshot' row records the error.
create function public.gw_record_run(
  p_device uuid, p_mode text, p_ok boolean, p_error text, p_duration_ms integer,
  p_row_counts jsonb, p_schema integer, p_extracted_at timestamptz)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_total integer := 0; r record;
begin
  if p_mode is null or p_mode not in ('shadow', 'live') then
    raise exception 'mode must be shadow or live' using errcode = '22023';
  end if;
  if p_ok then
    if jsonb_typeof(p_row_counts) = 'object' then
      for r in select key, value from jsonb_each(p_row_counts) where jsonb_typeof(value) = 'number' and key <> 'snapshot' loop
        insert into public.gw_status as s (dataset, last_ok_at, last_extracted_at, row_count, schema_version, last_mode, last_device_id, updated_at)
        values (left(r.key, 80), now(), p_extracted_at, least((r.value #>> '{}')::numeric, 2147483647)::integer, p_schema, p_mode, p_device, now())
        on conflict (dataset) do update set last_ok_at = now(), last_extracted_at = excluded.last_extracted_at,
          row_count = excluded.row_count, schema_version = excluded.schema_version, last_mode = excluded.last_mode,
          last_device_id = excluded.last_device_id, updated_at = now();
        v_total := v_total + least((r.value #>> '{}')::numeric, 1000000000)::integer;
      end loop;
    end if;
    insert into public.gw_status as s (dataset, last_ok_at, last_extracted_at, last_duration_ms, row_count, schema_version, last_mode, last_device_id, updated_at)
    values ('snapshot', now(), p_extracted_at, p_duration_ms, v_total, p_schema, p_mode, p_device, now())
    on conflict (dataset) do update set last_ok_at = now(), last_extracted_at = excluded.last_extracted_at,
      last_duration_ms = excluded.last_duration_ms, row_count = excluded.row_count, schema_version = excluded.schema_version,
      last_mode = excluded.last_mode, last_device_id = excluded.last_device_id, last_error = null, last_error_at = null, updated_at = now();
  else
    insert into public.gw_status as s (dataset, last_error_at, last_error, last_duration_ms, last_mode, last_device_id, updated_at)
    values ('snapshot', now(), left(coalesce(p_error, 'failed'), 500), p_duration_ms, p_mode, p_device, now())
    on conflict (dataset) do update set last_error_at = now(), last_error = excluded.last_error,
      last_duration_ms = excluded.last_duration_ms, last_mode = excluded.last_mode, last_device_id = excluded.last_device_id, updated_at = now();
  end if;
end $$;

revoke all on function public.gw_register_device(text, text) from public, anon, authenticated;
revoke all on function public.gw_revoke_device(uuid) from public, anon, authenticated;
revoke all on function public.gw_auth_device(text) from public, anon, authenticated;
revoke all on function public.gw_record_run(uuid, text, boolean, text, integer, jsonb, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.gw_register_device(text, text) to service_role;
grant execute on function public.gw_revoke_device(uuid) to service_role;
grant execute on function public.gw_auth_device(text) to service_role;
grant execute on function public.gw_record_run(uuid, text, boolean, text, integer, jsonb, integer, timestamptz) to service_role;
