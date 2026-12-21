-- 1701_win_widget: the Dua Windows desktop widget (range 1700-1749, prefix win_; reserved in docs/MODULES.md §5.1).
--
-- A small window pinned to the desktop of a Windows PC shows three owner figures: the last closed day, lifetime sales and this month's
-- sales against its target. It has no web login. Instead it holds ONE random token, made when the owner pairs the PC:
--   1. The owner (settings.manage) asks for a pairing code on the Tools tab. The code works once, for 15 minutes, and only its
--      SHA-256 is stored.
--   2. The PC sends the code to the Edge Function widget-summary, which calls win_widget_redeem. The token is returned ONCE and only its
--      SHA-256 is stored. The token belongs to the person who made the code.
--   3. Every refresh calls win_widget_summary with the token's hash. The person's CURRENT rights are checked on every read: a switched-off
--      person, a removed permission, a revoked PC and a wrong token all give the same answer (null, which the function turns into 401).
-- The widget can only ever read these three figures. It cannot write, and it never holds the service-role key (the Edge Function does,
-- on the server). Revoking a PC (win_widget_revoke) cuts it off at once. Same design as the Android widget (1401), kept separate so
-- an Android change never affects the PC and the other way round.

create table public.win_widget_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,   -- whose permissions this PC reads with
  label text not null check (length(label) between 1 and 60),         -- "Counter PC"
  pair_code_hash text check (pair_code_hash is null or pair_code_hash ~ '^[0-9a-f]{64}$'),
  pair_expires_at timestamptz,
  token_hash text check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
  paired_at timestamptz,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check ((pair_code_hash is null) = (pair_expires_at is null))
);
create unique index win_widget_devices_code_uidx on public.win_widget_devices (pair_code_hash) where pair_code_hash is not null;
create unique index win_widget_devices_token_uidx on public.win_widget_devices (token_hash) where token_hash is not null;
create index win_widget_devices_user_idx on public.win_widget_devices (user_id);
alter table public.win_widget_devices enable row level security;
revoke all on public.win_widget_devices from public, anon, authenticated;
-- No policy and no grant: the owner uses the functions below, the Edge Function uses the service role.

-- ───────── owner: make a pairing code ─────────
-- Returns the code ONCE, formatted XXXX-XXXX-XXXX (48 random bits, 15 minutes, single use). At most 10 PCs, so a forgotten screen
-- cannot pile up credentials. Needs settings.manage AND the sales right the widget will read with.
create function public.win_widget_pair_create(p_label text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_label text := trim(coalesce(p_label, '')); v_code text; v_id uuid; v_exp timestamptz := now() + interval '15 minutes';
begin
  if not (public.has_perm('settings.manage') and public.has_perm('sales.view_history')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if length(v_label) < 1 or length(v_label) > 60 then raise exception 'a name of 1 to 60 characters is required' using errcode = '22023'; end if;
  delete from public.win_widget_devices where token_hash is null and pair_expires_at <= now();
  if (select count(*) from public.win_widget_devices where revoked_at is null) >= 10 then
    raise exception 'too many PCs: revoke one first' using errcode = '22023';
  end if;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.win_widget_devices (user_id, label, pair_code_hash, pair_expires_at)
  values (auth.uid(), v_label, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), v_exp)
  returning id into v_id;
  perform public.log_activity('win.widget_pair_created', 'win_widget_devices', v_id::text, null, jsonb_build_object('label', v_label), null);
  return jsonb_build_object('device_id', v_id, 'expires_at', v_exp,
                            'code', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-' || substr(v_code, 9, 4));
end $$;

-- ───────── owner: list and revoke ─────────
create function public.win_widget_list() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_perm('settings.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'label', d.label, 'paired_at', d.paired_at, 'last_seen_at', d.last_seen_at, 'expires_at', d.pair_expires_at,
      'status', case when d.revoked_at is not null then 'revoked'
                     when d.token_hash is not null then 'active'
                     when d.pair_expires_at > now() then 'waiting'
                     else 'expired' end) order by d.created_at desc)
    from public.win_widget_devices d), '[]'::jsonb);
end $$;

create function public.win_widget_revoke(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_label text;
begin
  if not public.has_perm('settings.manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.win_widget_devices
     set revoked_at = now(), token_hash = null, pair_code_hash = null, pair_expires_at = null
   where id = p_id and revoked_at is null
  returning label into v_label;
  if not found then raise exception 'unknown or already revoked' using errcode = '22023'; end if;
  perform public.log_activity('win.widget_revoked', 'win_widget_devices', p_id::text, jsonb_build_object('label', v_label), null, trim(p_reason));
end $$;

-- ───────── the PC (through the Edge Function, service role only) ─────────
-- Exchange a pairing code for the token. Null for a wrong, used, expired or revoked code, or when the person who made it no longer
-- holds the sales right.
create function public.win_widget_redeem(p_code_hash text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.win_widget_devices; v_token text;
begin
  if p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into d from public.win_widget_devices
   where pair_code_hash = p_code_hash and pair_expires_at > now() and revoked_at is null and token_hash is null
   for update;
  if not found then return null; end if;
  if not public.app_user_has(d.user_id, 'sales.view_history') then return null; end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  update public.win_widget_devices
     set token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
         pair_code_hash = null, pair_expires_at = null, paired_at = now(), last_seen_at = now()
   where id = d.id;
  return jsonb_build_object('device_id', d.id, 'token', v_token, 'label', d.label);
end $$;

-- The three figures. Same sources and same Karachi day as the web app's Cover page and Sales dashboard:
--   closing   the most recent CLOSED day (before today): total, difference, customers (daily_sales)
--   lifetime  sum of every month since April 2020 up to the current month (v_monthly_full, includes monthly-only history)
--   month     this month so far (daily_sales) and this month's target (sales_targets, null when none is set)
create function public.win_widget_summary(p_device_id uuid, p_token_hash text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d public.win_widget_devices;
  v_today date := (now() at time zone 'Asia/Karachi')::date;
  v_mstart date := date_trunc('month', (now() at time zone 'Asia/Karachi'))::date;
  ld record; v_mtd numeric; v_days int; v_target numeric; v_life numeric; v_months int;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into d from public.win_widget_devices
   where id = p_device_id and token_hash is not null and token_hash = p_token_hash and revoked_at is null;
  if not found then return null; end if;
  if not public.app_user_has(d.user_id, 'sales.view_history') then return null; end if;
  update public.win_widget_devices set last_seen_at = now() where id = d.id;

  select business_date, total, diff, customers into ld from public.daily_sales where business_date < v_today order by business_date desc limit 1;
  select coalesce(sum(total), 0), count(*) into v_mtd, v_days from public.daily_sales where business_date >= v_mstart and business_date <= v_today;
  select target into v_target from public.sales_targets where month = v_mstart;
  select coalesce(sum(total), 0), count(*) into v_life, v_months from public.v_monthly_full where month >= date '2020-04-01' and month <= v_mstart;

  return jsonb_build_object(
    'as_of', now(),
    'closing', case when ld.business_date is null then null
                    else jsonb_build_object('date', ld.business_date, 'total', ld.total, 'diff', ld.diff, 'customers', ld.customers) end,
    'lifetime', jsonb_build_object('total', v_life, 'months', v_months),
    'month', jsonb_build_object('month', v_mstart, 'total', v_mtd, 'days', v_days, 'target', v_target));
end $$;

-- ───────── exposure ─────────
revoke all on function
  public.win_widget_pair_create(text), public.win_widget_list(), public.win_widget_revoke(uuid, text),
  public.win_widget_redeem(text), public.win_widget_summary(uuid, text)
  from public, anon, authenticated;
grant execute on function public.win_widget_pair_create(text), public.win_widget_list(), public.win_widget_revoke(uuid, text) to authenticated;
grant execute on function public.win_widget_redeem(text), public.win_widget_summary(uuid, text) to service_role;
-- Rollback (nothing else depends on these): drop function public.win_widget_summary(uuid, text), public.win_widget_redeem(text),
--   public.win_widget_revoke(uuid, text), public.win_widget_list(), public.win_widget_pair_create(text); drop table public.win_widget_devices;
