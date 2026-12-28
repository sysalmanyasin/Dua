-- 1607_counselling_mark_missed: staff can mark today's visit as missed without waiting for the date to pass.
-- * counselling_checkin_mark_missed(appointment, key): from the appointment day onward, needs counter_counselling.manage. The
--   appointment stays upcoming (as with the automatic marking), so a mistake can be undone the same day with a check-in.
-- * No further reminder or staff alert is prepared for a visit marked missed. counselling_reminder_prepare_at is otherwise 1603's.

create function public.counselling_checkin_mark_missed(p_appointment uuid, p_key uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_a public.counselling_appointments; v_c public.counselling_checkins;
begin
  if auth.uid() is null or not public.has_perm('counter_counselling.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  select * into v_a from public.counselling_appointments where id = p_appointment for update;
  if not found then raise exception 'appointment not found' using errcode = 'P0002'; end if;
  select * into v_c from public.counselling_checkins where appointment_id = v_a.id for update;
  if v_c.status = 'missed' then return false; end if; -- already missed: no second history row
  if v_c.status = 'checked_in' then raise exception 'the company has already checked in' using errcode = '22023'; end if;
  if v_a.status <> 'upcoming' then raise exception 'only an upcoming appointment can be marked missed' using errcode = '22023'; end if;
  if v_a.scheduled_date > public.counselling_today() then
    raise exception 'a visit can be marked missed from the appointment day' using errcode = '22023';
  end if;
  update public.counselling_checkins set status = 'missed', updated_at = now() where id = v_c.id;
  perform public.counselling_log(v_a.company_id, v_a.id, 'checkin_missed', null, null,
    jsonb_build_object('scheduled_date', v_a.scheduled_date, 'marked_by_staff', true), p_key);
  return true;
end $$;

revoke all on function public.counselling_checkin_mark_missed(uuid, uuid) from public, anon, authenticated;
grant execute on function public.counselling_checkin_mark_missed(uuid, uuid) to authenticated;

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
      continue when r.checkin_status = 'missed';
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
