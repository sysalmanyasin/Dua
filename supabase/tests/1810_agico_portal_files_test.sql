\set ON_ERROR_STOP on
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.fails(sql text, msg text, part text default null) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if part is not null and sqlerrm not like '%' || part || '%' and sqlstate <> part then raise exception 'FAIL (wrong error "%"): %', sqlerrm, msg; end if;
    raise notice 'pass (refused): %', msg; return;
  end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;

-- the migration can be run again on a database that already has it (the live project does)
\ir ../migrations/1810_agico_portal_files.sql

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','J One');
insert into public.profiles(user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior');

-- Invented data only.
insert into public.agico_claims(claim_no, claim_date) values ('209901HI000001', '2099-01-01'), ('209901HI000002', '2099-01-02');

do $t$ declare r jsonb;
  pending constant jsonb := '[{"claim_no":"209901HI000001","portal_status":"Pending bill","portal_list":"pending"}]';
  cheque constant jsonb := '[{"claim_no":"209901HI000001","portal_status":"CHEQUE GENERATED","portal_list":"completed","cheque_no":"TEST-1"},
                             {"claim_no":"209901HI999999","portal_status":"Pending bill","portal_list":"pending"}]';
begin
  perform pg_temp.ok(to_regclass('public.agico_checker_key') is null and to_regprocedure('public.agico_checker_save(text,jsonb)') is null,
    'the automated checker is gone');

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  perform pg_temp.fails('select public.agico_portal_file_save(''[]'')', 'a visitor cannot save', '42501');
  reset role;

  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  perform pg_temp.fails('select public.agico_portal_file_save(''[]'')', 'no agico.edit, no save', '42501');
  perform pg_temp.ok((select count(*) from public.agico_portal_status) = 0, 'no agico.view, no rows');
  reset role;

  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  r := public.agico_portal_file_save(pending);
  perform pg_temp.ok(r = '{"saved":1,"kept":0}', 'a claim we hold is saved');
  r := public.agico_portal_file_save(cheque);
  perform pg_temp.ok(r = '{"saved":1,"kept":0}', 'a claim we do not hold is ignored');
  r := public.agico_portal_file_save(pending);
  perform pg_temp.ok(r = '{"saved":0,"kept":1}', 'an older file cannot take a cheque away');
  perform pg_temp.fails($q$select public.agico_portal_file_save('[{"claim_no":"209901HI000001","portal_status":"x"}]')$q$, 'unknown status', '22023');
  perform pg_temp.ok((select portal_status = 'CHEQUE GENERATED' and cheque_no = 'TEST-1' from public.agico_portal_status), 'the cheque is still there');
  perform pg_temp.fails($q$update public.agico_portal_status set portal_status = 'x'$q$, 'no direct writes from the app', '42501');
  reset role;
end $t$;
rollback;
