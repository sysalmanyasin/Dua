-- 1408_attendance_arrival_alert: the owner gets a push when someone arrives at work (automatic Android, iPhone, or a manual check-in).
-- Until now an ordinary arrival was visible on the Attendance page only; only problems alerted (refused attempts, tracking off, a missing
-- check-out). One AFTER INSERT trigger on mgmt_attendance covers every way a check-in is recorded, because all of them write that table.
--   * Only a recorded arrival: kind 'in' and status 'accepted'. Leaving, refused attempts and ignored repeats (which write no row) stay quiet.
--   * The alert is public.notify_owner('attendance.checked_in', ...). WHO receives it is app_push_rules (default: everyone who holds
--     notifications.view, i.e. the owner), so no rule is added here. The payload carries the staff name and the time as Pakistan clock
--     time ("09:02"), plus the business date. dedupe_key is the attendance row id, so one arrival is one alert.
--   * It can never block or fail the attendance insert: the whole body is inside an exception block that only logs a warning.
-- The text of the push is built in supabase/functions/_shared/ntfy.ts. It names a person, which every older attendance alert avoided
-- because alerts used to go through a public ntfy server. Delivery is now private Firebase push, so this is an OWNER EXCEPTION like the
-- closing figures and the audit round (owner decision, see docs/ANDROID_ARCHITECTURE.md §4c).
-- Trigger function: not callable by any client, and not an mgmt_ function (so the exposure guard 0199 is unaffected).
create function public.attendance_arrival_alert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  begin
    if new.kind = 'in' and new.status = 'accepted' then
      select full_name into v_name from public.staff where id = new.staff_id;
      perform public.notify_owner('attendance.checked_in', jsonb_build_object(
        'name', left(coalesce(nullif(trim(v_name), ''), 'Someone'), 60),
        'time', to_char(new.at at time zone 'Asia/Karachi', 'HH24:MI'),
        'date', new.business_date,
        'dedupe_key', 'attendance.checked_in:' || new.id::text));
    end if;
  exception when others then
    raise warning 'attendance_arrival_alert failed: %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function public.attendance_arrival_alert() from public, anon, authenticated;

create trigger mgmt_attendance_arrival_alert after insert on public.mgmt_attendance
  for each row execute function public.attendance_arrival_alert();
