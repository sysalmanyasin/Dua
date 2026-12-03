-- 0018_nav_layout: Foundation. Adds the shared menu layout (sidebar groups, sub-tab groups, Android bottom-bar slots).
-- The owner edits it on the Tools page ("Menu layout"). It is one settings row, so the existing settings_set function
-- (settings.manage, a reason, history and activity log) is the only way to change it, and every signed-in user can read it
-- (staff_visible) so every phone draws the same menu. '{}' means "use the built-in defaults".
-- The guard trigger only refuses a value the app could not use: not a JSON object, or over 20000 characters (every device
-- downloads this row). The app also validates what it reads, so a bad value could never break the menu.
-- Safe to run twice. It changes no table, function or policy that already exists.
-- Rollback:
--   drop trigger settings_nav_layout_guard on public.settings;
--   drop function public.settings_nav_layout_guard();
--   delete from public.settings where key = 'nav_layout';
insert into public.settings(key, value, staff_visible)
values ('nav_layout', '{}'::jsonb, true)
on conflict (key) do nothing;

create or replace function public.settings_nav_layout_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if jsonb_typeof(new.value) <> 'object' or length(new.value::text) > 20000 then
    raise exception 'nav_layout must be a JSON object of at most 20000 characters' using errcode = '22023';
  end if;
  return new;
end $$;

revoke all on function public.settings_nav_layout_guard() from public, anon, authenticated;

drop trigger if exists settings_nav_layout_guard on public.settings;
create trigger settings_nav_layout_guard before update of value on public.settings
  for each row when (new.key = 'nav_layout') execute function public.settings_nav_layout_guard();
