-- 1605: log "monthly schedule sent to a company" (Counter Counselling, CCS-10).
-- The visits that are logged are read from the appointments here, never taken from the browser.
alter table public.counselling_history drop constraint counselling_history_event_type_check;
alter table public.counselling_history add constraint counselling_history_event_type_check check (event_type in (
  'company_created', 'company_updated', 'company_activated', 'company_deactivated',
  'appointment_created', 'appointment_rescheduled', 'appointment_cancelled', 'appointment_status_changed',
  'checkin_recorded', 'checkin_missed', 'reminder_prepared', 'reminder_sent', 'schedule_shared'));

create function public.counselling_schedule_mark_shared(p_company uuid, p_month date, p_key uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_visits jsonb;
begin
  if auth.uid() is null or not public.has_perm('counter_counselling.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  if exists (select 1 from public.counselling_history where idempotency_key = p_key) then return true; end if;
  if p_month is null or p_month <> date_trunc('month', p_month::timestamp)::date then
    raise exception 'month must be the first day of a month' using errcode = '22023';
  end if;
  if not exists (select 1 from public.counselling_companies where id = p_company) then
    raise exception 'company not found' using errcode = 'P0002';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('date', scheduled_date, 'shift', shift) order by scheduled_date, id), '[]'::jsonb)
    into v_visits
    from public.counselling_appointments
   where company_id = p_company and scheduled_month = p_month and status <> 'cancelled';
  if jsonb_array_length(v_visits) = 0 then raise exception 'nothing scheduled for that month' using errcode = '22023'; end if;
  perform public.counselling_log(p_company, null, 'schedule_shared', null, null,
    jsonb_build_object('month', p_month, 'visits', v_visits, 'channel', 'whatsapp_manual'), p_key);
  return true;
end $$;

revoke all on function public.counselling_schedule_mark_shared(uuid, date, uuid) from public, anon, authenticated;
grant execute on function public.counselling_schedule_mark_shared(uuid, date, uuid) to authenticated;
