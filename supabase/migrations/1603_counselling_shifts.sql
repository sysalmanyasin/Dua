-- 1603_counselling_shifts: each counselling visit is in the Morning or the Evening shift, and the reminder times follow it.
-- * counselling_appointments.shift ('morning' | 'evening'). Existing visits become 'morning'; move them with Reschedule if needed.
-- * counselling_appointment_create / _reschedule take the shift (reschedule can change the date, the shift, or both).
-- * Times (Asia/Karachi): the company's WhatsApp reminders are 4 PM the day before and 9 AM on the day, for both shifts.
--   The pharmacy-staff "mark attendance" push opens at 1:00 PM for Morning and 6:00 PM for Evening, while not checked in.
-- * The reminder codes day_of_10am and checkin_6pm are kept as stable identifiers because counselling_history is append-only and already
--   holds rows with them; the real times are the ones above. The screens show the real times.
-- * The previous 3-argument create/reschedule functions are turned into thin wrappers (create defaults to Morning, reschedule keeps the visit's
--   shift) so the app already deployed keeps working until this version of the screens is live. Drop them in a later migration.
-- * The push payload carries the shift so the wording can say Morning or Evening.

alter table public.counselling_appointments
  add column shift text not null default 'morning' check (shift in ('morning', 'evening'));
alter table public.counselling_appointments alter column shift drop default;

create function public.counselling_appointment_create(p_company uuid, p_date date, p_shift text, p_key uuid) returns uuid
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
  if p_shift is null or p_shift not in ('morning', 'evening') then raise exception 'choose the Morning or Evening shift' using errcode = '22023'; end if;
  if p_date < public.counselling_today() then raise exception 'date is in the past' using errcode = '22023'; end if;
  select active into v_active from public.counselling_companies where id = p_company for share;
  if not found then raise exception 'company not found' using errcode = 'P0002'; end if;
  if not v_active then raise exception 'company is inactive' using errcode = '22023'; end if;
  insert into public.counselling_appointments(company_id, scheduled_date, scheduled_month, shift, created_by)
  values (p_company, p_date, date_trunc('month', p_date::timestamp)::date, p_shift, auth.uid()) returning id into v_id;
  insert into public.counselling_checkins(appointment_id) values (v_id);
  perform public.counselling_log(p_company, v_id, 'appointment_created', null, null,
    jsonb_build_object('scheduled_date', p_date, 'shift', p_shift), p_key);
  return v_id;
end $$;

create function public.counselling_appointment_reschedule(p_appointment uuid, p_date date, p_shift text, p_key uuid) returns uuid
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
  if p_shift is null or p_shift not in ('morning', 'evening') then raise exception 'choose the Morning or Evening shift' using errcode = '22023'; end if;
  if p_date < public.counselling_today() then raise exception 'date is in the past' using errcode = '22023'; end if;
  select * into v_a from public.counselling_appointments where id = p_appointment for update;
  if not found then raise exception 'appointment not found' using errcode = 'P0002'; end if;
  if v_a.status <> 'upcoming' then raise exception 'only an upcoming appointment can be rescheduled' using errcode = '22023'; end if;
  if v_a.scheduled_date = p_date and v_a.shift = p_shift then raise exception 'appointment is already on that date and shift' using errcode = '22023'; end if;
  update public.counselling_appointments
     set scheduled_date = p_date, scheduled_month = date_trunc('month', p_date::timestamp)::date, shift = p_shift, updated_at = now()
   where id = v_a.id;
  -- reminders are tied to the appointment date, so the new date starts with a clean reminder state
  update public.counselling_checkins
     set reminder_status = 'none', status = case when status = 'missed' then 'pending' else status end, updated_at = now()
   where appointment_id = v_a.id;
  perform public.counselling_log(v_a.company_id, v_a.id, 'appointment_rescheduled', null, null,
    jsonb_build_object('from', v_a.scheduled_date, 'to', p_date, 'shift_from', v_a.shift, 'shift_to', p_shift), p_key);
  return v_a.id;
end $$;

create or replace function public.counselling_reminder_prepare_at(p_at timestamptz) returns jsonb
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
    select a.id as appointment_id, a.company_id, a.scheduled_date, a.shift, c.status as checkin_status, co.name as company_name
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
        v_open := (r.scheduled_date::timestamp + interval '9 hours') at time zone 'Asia/Karachi';
        v_close := (r.scheduled_date + 1)::timestamp at time zone 'Asia/Karachi';
      else
        v_open := (r.scheduled_date::timestamp + case when r.shift = 'morning' then interval '13 hours' else interval '18 hours' end) at time zone 'Asia/Karachi';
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
        -- Push to the owner, once per prepared reminder (the unique prepared row above guarantees once). Never blocks preparation.
        begin
          perform public.notify_owner(case when k.kind = 'checkin_6pm' then 'counselling.checkin_due' else 'counselling.reminder_ready' end, jsonb_build_object(
            'name', left(coalesce(nullif(trim(r.company_name), ''), 'A company'), 60),
            'reminder', k.kind,
            'shift', r.shift,
            'date', r.scheduled_date,
            'dedupe_key', case when k.kind = 'checkin_6pm' then 'counselling.checkin_due:' else 'counselling.reminder_ready:' end || r.appointment_id::text || ':' || k.kind || ':' || r.scheduled_date::text));
        exception when others then
          raise warning 'counselling reminder alert failed: %', sqlerrm;
        end;
        if k.kind = 'checkin_6pm' then
          update public.counselling_checkins set reminder_status = 'prepared', updated_at = now()
           where appointment_id = r.appointment_id and reminder_status = 'none';
        end if;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('prepared', v_prepared, 'missed', v_missed);
end $$;

revoke all on function public.counselling_appointment_create(uuid, date, text, uuid) from public, anon, authenticated;
revoke all on function public.counselling_appointment_reschedule(uuid, date, text, uuid) from public, anon, authenticated;
grant execute on function public.counselling_appointment_create(uuid, date, text, uuid) to authenticated;
grant execute on function public.counselling_appointment_reschedule(uuid, date, text, uuid) to authenticated;

create or replace function public.counselling_appointment_create(p_company uuid, p_date date, p_key uuid) returns uuid
language sql security invoker set search_path = public, pg_temp as $$
  select public.counselling_appointment_create(p_company, p_date, 'morning', p_key)
$$;
create or replace function public.counselling_appointment_reschedule(p_appointment uuid, p_date date, p_key uuid) returns uuid
language sql security invoker set search_path = public, pg_temp as $$
  select public.counselling_appointment_reschedule(p_appointment, p_date,
    coalesce((select shift from public.counselling_appointments where id = p_appointment), 'morning'), p_key)
$$;
revoke all on function public.counselling_appointment_create(uuid, date, uuid) from public, anon, authenticated;
revoke all on function public.counselling_appointment_reschedule(uuid, date, uuid) from public, anon, authenticated;
grant execute on function public.counselling_appointment_create(uuid, date, uuid) to authenticated;
grant execute on function public.counselling_appointment_reschedule(uuid, date, uuid) to authenticated;
