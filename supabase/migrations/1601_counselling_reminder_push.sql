-- 1601_counselling_reminder_push: the owner gets a push when a counselling reminder becomes due, and a schedule prepares them.
-- 1) counselling_reminder_prepare_at now calls public.notify_owner('counselling.reminder_ready', ...) once for each reminder it newly
--    prepares: 4 PM the day before, 10 AM on the day, and 6 PM on the day only while the company has not checked in. The payload carries
--    the company name, the reminder kind and the appointment date. Naming a company is an OWNER EXCEPTION (requested 17 Dec 2026), like
--    the arrival alert in 1408: delivery is private Firebase push. The wording is built in supabase/functions/_shared/ntfy.ts.
-- 2) A pg_cron job runs every 5 minutes (Asia/Karachi windows are decided inside the function), so reminders are prepared and pushed on
--    time even when nobody has the app open. It does nothing where pg_cron is not available (CI, a restored test project), and
--    re-running this migration just updates the same job.
-- Who receives the push is app_push_rules (default: everyone holding notifications.view, i.e. the owner).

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
    select a.id as appointment_id, a.company_id, a.scheduled_date, c.status as checkin_status, co.name as company_name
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
        -- Push to the owner, once per prepared reminder (the unique prepared row above guarantees once). Never blocks preparation.
        begin
          perform public.notify_owner('counselling.reminder_ready', jsonb_build_object(
            'name', left(coalesce(nullif(trim(r.company_name), ''), 'A company'), 60),
            'reminder', k.kind,
            'date', r.scheduled_date,
            'dedupe_key', 'counselling.reminder_ready:' || r.appointment_id::text || ':' || k.kind || ':' || r.scheduled_date::text));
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

do $cron$
begin
  begin
    if exists (select 1 from pg_available_extensions where name = 'pg_cron') then create extension if not exists pg_cron; end if;
  exception when others then
    raise notice 'could not enable pg_cron here: %', sqlerrm;
  end;
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron not available: counselling reminder schedule skipped';
    return;
  end if;
  perform cron.schedule('counselling-reminders', '*/5 * * * *', $job$select public.counselling_reminder_prepare_at(now())$job$);
end
$cron$;
