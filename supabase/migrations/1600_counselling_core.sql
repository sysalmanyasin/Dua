-- Counter Counselling Scheduler: tables, row-level security and the transactional write API.
-- Assigned range: 1600-1650 (docs/MODULES.md section 5.1). All scheduling uses the Asia/Karachi calendar day.
--
-- Four tables:
--   counselling_companies     the companies that attend, with the representative and WhatsApp number
--   counselling_appointments  one row per scheduled counselling visit
--   counselling_checkins      one row per appointment: pending / checked_in / missed, plus the check-in reminder status
--   counselling_history       append-only timeline of every company and appointment event. It is also the idempotency
--                             ledger (a repeated key returns the first result) and the reminder ledger (one prepared and one
--                             sent row per appointment, reminder kind and appointment date, enforced by a unique index).
-- No summary counters are stored; reports are computed from these rows.

insert into public.permissions (key, description) values
  ('counter_counselling.view', 'See Counter Counselling companies, appointments, check-ins and history'),
  ('counter_counselling.manage', 'Manage Counter Counselling companies, appointments, check-ins and reminders');

-- ---------------------------------------------------------------- tables
create table public.counselling_companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200),
  representative_name text not null check (length(trim(representative_name)) between 1 and 200),
  -- digits only, country code included, no plus sign (the wa.me format), e.g. 923001234567
  whatsapp_number text not null check (whatsapp_number ~ '^[1-9][0-9]{7,14}$'),
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.counselling_companies enable row level security;
create unique index counselling_companies_name_idx on public.counselling_companies (lower(trim(name)));

create table public.counselling_appointments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.counselling_companies(id) on delete restrict,
  scheduled_date date not null,
  scheduled_month date not null,
  status text not null default 'upcoming' check (status in ('upcoming', 'completed', 'cancelled')),
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint counselling_appointments_month_check
    check (scheduled_month = date_trunc('month', scheduled_date::timestamp)::date)
);
alter table public.counselling_appointments enable row level security;
create index counselling_appointments_company_idx on public.counselling_appointments (company_id, scheduled_date);
create index counselling_appointments_date_idx on public.counselling_appointments (scheduled_date) where status = 'upcoming';
create index counselling_appointments_month_idx on public.counselling_appointments (scheduled_month);
-- A company has at most one live (not cancelled) appointment on a given day.
create unique index counselling_appointments_live_day_idx
  on public.counselling_appointments (company_id, scheduled_date) where status <> 'cancelled';

create table public.counselling_checkins (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.counselling_appointments(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'checked_in', 'missed')),
  checked_in_at timestamptz,
  reminder_status text not null default 'none' check (reminder_status in ('none', 'prepared', 'sent')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint counselling_checkins_time_check check ((status = 'checked_in') = (checked_in_at is not null))
);
alter table public.counselling_checkins enable row level security;

create table public.counselling_history (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.counselling_companies(id) on delete restrict,
  appointment_id uuid references public.counselling_appointments(id) on delete restrict,
  event_type text not null check (event_type in (
    'company_created', 'company_updated', 'company_activated', 'company_deactivated',
    'appointment_created', 'appointment_rescheduled', 'appointment_cancelled', 'appointment_status_changed',
    'checkin_recorded', 'checkin_missed', 'reminder_prepared', 'reminder_sent')),
  reminder_kind text check (reminder_kind in ('prev_day_4pm', 'day_of_10am', 'checkin_6pm')),
  reminder_for_date date,
  detail jsonb not null default '{}'::jsonb,
  idempotency_key uuid,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint counselling_history_reminder_check
    check (event_type not in ('reminder_prepared', 'reminder_sent') or (reminder_kind is not null and reminder_for_date is not null))
);
alter table public.counselling_history enable row level security;
create index counselling_history_company_idx on public.counselling_history (company_id, created_at desc);
create index counselling_history_appointment_idx on public.counselling_history (appointment_id, created_at);
create unique index counselling_history_key_idx on public.counselling_history (idempotency_key) where idempotency_key is not null;
-- One prepared and one sent record per appointment, reminder kind and appointment date: repeated runs cannot duplicate them.
create unique index counselling_history_reminder_once_idx
  on public.counselling_history (appointment_id, reminder_kind, reminder_for_date, event_type)
  where event_type in ('reminder_prepared', 'reminder_sent');

-- History is append-only: no update, no delete, whoever asks.
create function public.counselling_history_append_only() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'counselling_history is append-only' using errcode = '42501';
end $$;
create trigger counselling_history_no_change before update or delete on public.counselling_history
  for each row execute function public.counselling_history_append_only();
create trigger counselling_history_no_truncate before truncate on public.counselling_history
  for each statement execute function public.counselling_history_append_only();

-- ---------------------------------------------------------------- read access (writes only through the functions below)
create policy counselling_companies_read on public.counselling_companies for select to authenticated
  using (public.has_perm('counter_counselling.view') or public.has_perm('counter_counselling.manage'));
create policy counselling_appointments_read on public.counselling_appointments for select to authenticated
  using (public.has_perm('counter_counselling.view') or public.has_perm('counter_counselling.manage'));
create policy counselling_checkins_read on public.counselling_checkins for select to authenticated
  using (public.has_perm('counter_counselling.view') or public.has_perm('counter_counselling.manage'));
create policy counselling_history_read on public.counselling_history for select to authenticated
  using (public.has_perm('counter_counselling.view') or public.has_perm('counter_counselling.manage'));
grant select on public.counselling_companies, public.counselling_appointments,
  public.counselling_checkins, public.counselling_history to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.counselling_companies,
  public.counselling_appointments, public.counselling_checkins, public.counselling_history from anon, authenticated;
revoke all on public.counselling_companies, public.counselling_appointments,
  public.counselling_checkins, public.counselling_history from anon;

-- ---------------------------------------------------------------- internal helpers (not callable by client roles)
create function public.counselling_today(p_at timestamptz default now()) returns date
language sql immutable set search_path = public, pg_temp as $$
  select (p_at at time zone 'Asia/Karachi')::date
$$;

create function public.counselling_log(p_company uuid, p_appointment uuid, p_event text, p_kind text, p_for date,
  p_detail jsonb, p_key uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  insert into public.counselling_history(company_id, appointment_id, event_type, reminder_kind, reminder_for_date, detail,
    idempotency_key, created_by)
  values (p_company, p_appointment, p_event, p_kind, p_for, coalesce(p_detail, '{}'::jsonb), p_key, auth.uid())
  returning id into v_id;
  perform public.log_activity('counselling.' || p_event, 'counselling_history', v_id::text, null,
    jsonb_build_object('company_id', p_company, 'appointment_id', p_appointment), null);
  return v_id;
end $$;

-- ---------------------------------------------------------------- write API
create function public.counselling_company_save(p_company jsonb, p_key uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid; v_old public.counselling_companies; v_name text; v_rep text; v_phone text; v_active boolean;
  v_changed boolean; v_first boolean := true;
begin
  if auth.uid() is null or not public.has_perm('counter_counselling.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  select company_id into v_id from public.counselling_history where idempotency_key = p_key;
  if v_id is not null then return v_id; end if;

  v_name := trim(coalesce(p_company->>'name', ''));
  v_rep := trim(coalesce(p_company->>'representative_name', ''));
  v_phone := regexp_replace(coalesce(p_company->>'whatsapp_number', ''), '[^0-9]', '', 'g');
  v_active := coalesce((p_company->>'active')::boolean, true);
  if length(v_name) not between 1 and 200 then raise exception 'company name is required' using errcode = '22023'; end if;
  if length(v_rep) not between 1 and 200 then raise exception 'representative name is required' using errcode = '22023'; end if;
  if v_phone !~ '^[1-9][0-9]{7,14}$' then
    raise exception 'WhatsApp number must be digits with the country code' using errcode = '22023';
  end if;

  if nullif(p_company->>'id', '') is null then
    insert into public.counselling_companies(name, representative_name, whatsapp_number, active, created_by)
    values (v_name, v_rep, v_phone, v_active, auth.uid()) returning id into v_id;
    perform public.counselling_log(v_id, null, 'company_created', null, null,
      jsonb_build_object('name', v_name, 'active', v_active), p_key);
    return v_id;
  end if;

  select * into v_old from public.counselling_companies where id = (p_company->>'id')::uuid for update;
  if not found then raise exception 'company not found' using errcode = 'P0002'; end if;
  v_id := v_old.id;
  v_changed := v_old.name <> v_name or v_old.representative_name <> v_rep or v_old.whatsapp_number <> v_phone;
  update public.counselling_companies
     set name = v_name, representative_name = v_rep, whatsapp_number = v_phone, active = v_active, updated_at = now()
   where id = v_id;
  if v_changed then
    perform public.counselling_log(v_id, null, 'company_updated', null, null,
      jsonb_build_object('name_before', v_old.name, 'name_after', v_name), case when v_first then p_key end);
    v_first := false;
  end if;
  if v_old.active is distinct from v_active then
    perform public.counselling_log(v_id, null, case when v_active then 'company_activated' else 'company_deactivated' end,
      null, null, '{}'::jsonb, case when v_first then p_key end);
    v_first := false;
  end if;
  if v_first then
    -- nothing changed: still record the key so a retry of this exact request is answered the same way
    perform public.counselling_log(v_id, null, 'company_updated', null, null, jsonb_build_object('unchanged', true), p_key);
  end if;
  return v_id;
end $$;

create function public.counselling_appointment_create(p_company uuid, p_date date, p_key uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_active boolean;
begin
  if auth.uid() is null or not public.has_perm('counter_counselling.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  select appointment_id into v_id from public.counselling_history where idempotency_key = p_key;
  if v_id is not null then return v_id; end if;
  if p_date is null then raise exception 'date is required' using errcode = '22023'; end if;
  if p_date < public.counselling_today() then raise exception 'date is in the past' using errcode = '22023'; end if;
  select active into v_active from public.counselling_companies where id = p_company for share;
  if not found then raise exception 'company not found' using errcode = 'P0002'; end if;
  if not v_active then raise exception 'company is inactive' using errcode = '22023'; end if;
  insert into public.counselling_appointments(company_id, scheduled_date, scheduled_month, created_by)
  values (p_company, p_date, date_trunc('month', p_date::timestamp)::date, auth.uid()) returning id into v_id;
  insert into public.counselling_checkins(appointment_id) values (v_id);
  perform public.counselling_log(p_company, v_id, 'appointment_created', null, null,
    jsonb_build_object('scheduled_date', p_date), p_key);
  return v_id;
end $$;

create function public.counselling_appointment_reschedule(p_appointment uuid, p_date date, p_key uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_a public.counselling_appointments;
begin
  if auth.uid() is null or not public.has_perm('counter_counselling.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  select appointment_id into v_id from public.counselling_history where idempotency_key = p_key;
  if v_id is not null then return v_id; end if;
  if p_date is null then raise exception 'date is required' using errcode = '22023'; end if;
  if p_date < public.counselling_today() then raise exception 'date is in the past' using errcode = '22023'; end if;
  select * into v_a from public.counselling_appointments where id = p_appointment for update;
  if not found then raise exception 'appointment not found' using errcode = 'P0002'; end if;
  if v_a.status <> 'upcoming' then raise exception 'only an upcoming appointment can be rescheduled' using errcode = '22023'; end if;
  if v_a.scheduled_date = p_date then raise exception 'appointment is already on that date' using errcode = '22023'; end if;
  update public.counselling_appointments
     set scheduled_date = p_date, scheduled_month = date_trunc('month', p_date::timestamp)::date, updated_at = now()
   where id = v_a.id;
  -- reminders are tied to the appointment date, so the new date starts with a clean reminder state
  update public.counselling_checkins
     set reminder_status = 'none', status = case when status = 'missed' then 'pending' else status end, updated_at = now()
   where appointment_id = v_a.id;
  perform public.counselling_log(v_a.company_id, v_a.id, 'appointment_rescheduled', null, null,
    jsonb_build_object('from', v_a.scheduled_date, 'to', p_date), p_key);
  return v_a.id;
end $$;

create function public.counselling_appointment_cancel(p_appointment uuid, p_reason text, p_key uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_a public.counselling_appointments;
begin
  if auth.uid() is null or not public.has_perm('counter_counselling.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  select appointment_id into v_id from public.counselling_history where idempotency_key = p_key;
  if v_id is not null then return v_id; end if;
  select * into v_a from public.counselling_appointments where id = p_appointment for update;
  if not found then raise exception 'appointment not found' using errcode = 'P0002'; end if;
  if v_a.status <> 'upcoming' then raise exception 'only an upcoming appointment can be cancelled' using errcode = '22023'; end if;
  update public.counselling_appointments set status = 'cancelled', updated_at = now() where id = v_a.id;
  perform public.counselling_log(v_a.company_id, v_a.id, 'appointment_cancelled', null, null,
    jsonb_build_object('scheduled_date', v_a.scheduled_date, 'reason', left(coalesce(p_reason, ''), 300)), p_key);
  return v_a.id;
end $$;

-- Records the check-in at the server's clock. Allowed from the appointment day onward (a missed day can still be recorded late).
create function public.counselling_checkin_record(p_appointment uuid, p_key uuid) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_a public.counselling_appointments; v_c public.counselling_checkins; v_at timestamptz;
begin
  if auth.uid() is null or not public.has_perm('counter_counselling.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  select * into v_a from public.counselling_appointments where id = p_appointment for update;
  if not found then raise exception 'appointment not found' using errcode = 'P0002'; end if;
  select * into v_c from public.counselling_checkins where appointment_id = v_a.id for update;
  if v_c.status = 'checked_in' then return v_c.checked_in_at; end if; -- already recorded: same answer, no second history row
  if v_a.status <> 'upcoming' then raise exception 'only an upcoming appointment can be checked in' using errcode = '22023'; end if;
  if v_a.scheduled_date > public.counselling_today() then
    raise exception 'check-in opens on the appointment day' using errcode = '22023';
  end if;
  v_at := now();
  update public.counselling_checkins set status = 'checked_in', checked_in_at = v_at, updated_at = now() where id = v_c.id;
  update public.counselling_appointments set status = 'completed', updated_at = now() where id = v_a.id;
  perform public.counselling_log(v_a.company_id, v_a.id, 'checkin_recorded', null, null,
    jsonb_build_object('checked_in_at', v_at, 'was', v_c.status), p_key);
  perform public.counselling_log(v_a.company_id, v_a.id, 'appointment_status_changed', null, null,
    jsonb_build_object('from', 'upcoming', 'to', 'completed'), null);
  return v_at;
end $$;

-- Prepares reminder records and marks yesterday-and-older unattended appointments as missed.
-- _at takes the clock as a parameter so the boundaries can be tested; it is callable by no client role.
-- Windows (Asia/Karachi): prev_day_4pm [D-1 16:00, D 00:00), day_of_10am [D 10:00, D+1 00:00), checkin_6pm [D 18:00, D+1 00:00).
-- checkin_6pm is prepared only while the check-in is not recorded. Safe to run any number of times.
create function public.counselling_reminder_prepare_at(p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record; k record; v_today date := public.counselling_today(p_at); v_prepared int := 0; v_missed int := 0; v_n int;
  v_open timestamptz; v_close timestamptz;
begin
  for r in
    select a.id as appointment_id, a.company_id, a.scheduled_date, c.id as checkin_id, c.status as checkin_status
      from public.counselling_appointments a
      join public.counselling_checkins c on c.appointment_id = a.id
     where a.status = 'upcoming' and c.status = 'pending' and a.scheduled_date < v_today
     for update of c
  loop
    update public.counselling_checkins set status = 'missed', updated_at = now() where id = r.checkin_id;
    perform public.counselling_log(r.company_id, r.appointment_id, 'checkin_missed', null, null,
      jsonb_build_object('scheduled_date', r.scheduled_date), null);
    v_missed := v_missed + 1;
  end loop;

  for r in
    select a.id as appointment_id, a.company_id, a.scheduled_date, c.status as checkin_status
      from public.counselling_appointments a
      join public.counselling_checkins c on c.appointment_id = a.id
      join public.counselling_companies co on co.id = a.company_id
     where a.status = 'upcoming' and co.active and a.scheduled_date between v_today and v_today + 1
  loop
    for k in select * from (values ('prev_day_4pm'), ('day_of_10am'), ('checkin_6pm')) as t(kind) loop
      if k.kind = 'prev_day_4pm' then
        v_open := ((r.scheduled_date - 1)::timestamp + interval '16 hours') at time zone 'Asia/Karachi';
        v_close := r.scheduled_date::timestamp at time zone 'Asia/Karachi';
      elsif k.kind = 'day_of_10am' then
        v_open := (r.scheduled_date::timestamp + interval '10 hours') at time zone 'Asia/Karachi';
        v_close := (r.scheduled_date + 1)::timestamp at time zone 'Asia/Karachi';
      else
        v_open := (r.scheduled_date::timestamp + interval '18 hours') at time zone 'Asia/Karachi';
        v_close := (r.scheduled_date + 1)::timestamp at time zone 'Asia/Karachi';
      end if;
      continue when p_at < v_open or p_at >= v_close;
      continue when k.kind = 'checkin_6pm' and r.checkin_status = 'checked_in';
      insert into public.counselling_history(company_id, appointment_id, event_type, reminder_kind, reminder_for_date, detail, created_by)
      values (r.company_id, r.appointment_id, 'reminder_prepared', k.kind, r.scheduled_date,
        jsonb_build_object('prepared_at', p_at), auth.uid())
      on conflict do nothing;
      get diagnostics v_n = row_count;
      if v_n > 0 then
        v_prepared := v_prepared + 1;
        if k.kind = 'checkin_6pm' then
          update public.counselling_checkins set reminder_status = 'prepared', updated_at = now()
           where appointment_id = r.appointment_id and reminder_status = 'none';
        end if;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('prepared', v_prepared, 'missed', v_missed);
end $$;

create function public.counselling_reminder_prepare() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.has_perm('counter_counselling.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return public.counselling_reminder_prepare_at(now());
end $$;

-- The person opened WhatsApp and pressed Send: log it once. A second call for the same reminder changes nothing.
create function public.counselling_reminder_mark_sent(p_appointment uuid, p_kind text, p_key uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_a public.counselling_appointments; v_c public.counselling_checkins; v_n int;
begin
  if auth.uid() is null or not public.has_perm('counter_counselling.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  if p_kind not in ('prev_day_4pm', 'day_of_10am', 'checkin_6pm') then
    raise exception 'unknown reminder' using errcode = '22023';
  end if;
  if exists (select 1 from public.counselling_history where idempotency_key = p_key) then return true; end if;
  select * into v_a from public.counselling_appointments where id = p_appointment for update;
  if not found then raise exception 'appointment not found' using errcode = 'P0002'; end if;
  select * into v_c from public.counselling_checkins where appointment_id = v_a.id for update;
  if v_a.status <> 'upcoming' then raise exception 'appointment is not upcoming' using errcode = '22023'; end if;
  if p_kind = 'checkin_6pm' and v_c.status = 'checked_in' then
    raise exception 'already checked in' using errcode = '22023';
  end if;
  if not exists (select 1 from public.counselling_history
                  where appointment_id = v_a.id and reminder_kind = p_kind and reminder_for_date = v_a.scheduled_date
                    and event_type = 'reminder_prepared') then
    raise exception 'reminder was not prepared' using errcode = '22023';
  end if;
  insert into public.counselling_history(company_id, appointment_id, event_type, reminder_kind, reminder_for_date, detail,
    idempotency_key, created_by)
  values (v_a.company_id, v_a.id, 'reminder_sent', p_kind, v_a.scheduled_date, jsonb_build_object('channel', 'whatsapp_manual'),
    p_key, auth.uid())
  on conflict do nothing;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    if p_kind = 'checkin_6pm' then
      update public.counselling_checkins set reminder_status = 'sent', updated_at = now() where id = v_c.id;
    end if;
    perform public.log_activity('counselling.reminder_sent', 'counselling_appointments', v_a.id::text, null,
      jsonb_build_object('kind', p_kind), null);
  end if;
  return v_n > 0;
end $$;

-- ---------------------------------------------------------------- grants
revoke all on function public.counselling_today(timestamptz) from public, anon, authenticated;
revoke all on function public.counselling_log(uuid, uuid, text, text, date, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.counselling_reminder_prepare_at(timestamptz) from public, anon, authenticated;
revoke all on function public.counselling_history_append_only() from public, anon, authenticated;
revoke all on function public.counselling_company_save(jsonb, uuid) from public, anon, authenticated;
revoke all on function public.counselling_appointment_create(uuid, date, uuid) from public, anon, authenticated;
revoke all on function public.counselling_appointment_reschedule(uuid, date, uuid) from public, anon, authenticated;
revoke all on function public.counselling_appointment_cancel(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.counselling_checkin_record(uuid, uuid) from public, anon, authenticated;
revoke all on function public.counselling_reminder_prepare() from public, anon, authenticated;
revoke all on function public.counselling_reminder_mark_sent(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.counselling_company_save(jsonb, uuid) to authenticated;
grant execute on function public.counselling_appointment_create(uuid, date, uuid) to authenticated;
grant execute on function public.counselling_appointment_reschedule(uuid, date, uuid) to authenticated;
grant execute on function public.counselling_appointment_cancel(uuid, text, uuid) to authenticated;
grant execute on function public.counselling_checkin_record(uuid, uuid) to authenticated;
grant execute on function public.counselling_reminder_prepare() to authenticated;
grant execute on function public.counselling_reminder_mark_sent(uuid, text, uuid) to authenticated;
