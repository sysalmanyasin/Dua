\set ON_ERROR_STOP on
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','J One');
insert into public.profiles(user_id, staff_id, username, role_template) values ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior');

do $t$ declare failed boolean; big text; begin
  perform pg_temp.ok(exists (select 1 from public.settings where key = 'nav_layout' and staff_visible and value = '{}'::jsonb), 'the nav_layout setting exists, is visible to staff and starts empty');

  -- a junior can read it but not change it
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  perform pg_temp.ok((select count(*) from public.settings where key = 'nav_layout') = 1, 'a junior can read the menu layout');
  failed := false; begin perform public.settings_set('nav_layout', '{"version":1,"groups":[]}'::jsonb, 'junior try'); exception when insufficient_privilege then failed := true; end;
  perform pg_temp.ok(failed, 'a junior cannot change the menu layout');
  reset role;

  -- the owner can change it, and the change is logged
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  perform public.settings_set('nav_layout', '{"version":1,"groups":[{"id":"today","name":"Today","modules":["home"]}]}'::jsonb, 'Menu layout changed');
  perform pg_temp.ok((select value ->> 'version' from public.settings where key = 'nav_layout') = '1', 'the owner can save a menu layout');
  perform pg_temp.ok(exists (select 1 from public.settings_history where key = 'nav_layout' and reason = 'Menu layout changed'), 'the change is recorded in the settings history');

  -- the guard refuses values the app could not use
  failed := false; begin perform public.settings_set('nav_layout', '[]'::jsonb, 'bad shape'); exception when invalid_parameter_value then failed := true; end;
  perform pg_temp.ok(failed, 'an array is refused');
  failed := false; begin perform public.settings_set('nav_layout', '"text"'::jsonb, 'bad shape'); exception when invalid_parameter_value then failed := true; end;
  perform pg_temp.ok(failed, 'a string is refused');
  big := repeat('x', 20001);
  failed := false; begin perform public.settings_set('nav_layout', jsonb_build_object('pad', big), 'too big'); exception when invalid_parameter_value then failed := true; end;
  perform pg_temp.ok(failed, 'a value over 20000 characters is refused');
  perform pg_temp.ok((select value ->> 'version' from public.settings where key = 'nav_layout') = '1', 'a refused change leaves the saved layout alone');
  -- other settings are not affected by the guard
  perform public.settings_set('till_float', '50000'::jsonb, 'guard does not touch other settings');
  perform pg_temp.ok((select value from public.settings where key = 'till_float') = '50000'::jsonb, 'other settings still accept any value');
  reset role;
end $t$;

-- running the migration again must keep the owner's saved layout
\ir ../migrations/0018_nav_layout.sql

do $t$ begin
  perform pg_temp.ok((select value ->> 'version' from public.settings where key = 'nav_layout') = '1', 'running the migration again keeps the saved layout');
  perform pg_temp.ok((select count(*) from pg_trigger where tgname = 'settings_nav_layout_guard' and not tgisinternal) = 1, 'the guard trigger exists once');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'public.settings_nav_layout_guard()', 'execute'), 'signed-in users cannot call the guard function directly');
end $t$;
rollback;
