-- 1407_app_device_unregister_keeps_history: signing out of the Android app now works for a phone that has tracking history.
-- Found by the Phase 5 Android regression test (1499). Since 1404, mgmt_attendance_tracking_log refers to the phone with ON DELETE CASCADE,
-- but that log is append-only, so deleting such a phone fails ("is append-only"). The app ignores the failure at sign-out, so the phone's row
-- stayed on the server with its push address, widget key and attendance key still working until someone else signed in on that phone.
-- Now: a phone with no history is deleted as before; a phone with history keeps its row (the history needs it) but forgets everything
-- that works (push address, widget key, attendance keys, health report), so it receives and records nothing for that person any more.
-- Same arguments, same result, same grants (create or replace keeps them). Android only, as in 1406.
create or replace function public.app_device_unregister(p_device_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.app_devices d
     set fcm_token = null, widget_secret_hash = null, attendance_secret_hash = null, attendance_next_hashes = '{}',
         health_state = null, health_at = null, health_pending = null
   where d.id = p_device_id and d.user_id = auth.uid() and d.platform = 'android'
     and exists (select 1 from public.mgmt_attendance_tracking_log l where l.device_id = d.id);
  delete from public.app_devices d
   where d.id = p_device_id and d.user_id = auth.uid() and d.platform = 'android'
     and not exists (select 1 from public.mgmt_attendance_tracking_log l where l.device_id = d.id);
end $$;
