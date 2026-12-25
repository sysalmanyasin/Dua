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

-- the migrations can be run again on a database that already has them (the live project does)
\ir ../migrations/1803_agico_portal_status_checker.sql
\ir ../migrations/1804_agico_checker_open_claims.sql
\ir ../migrations/1805_agico_portal_status_read.sql

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','J One');
insert into public.profiles(user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior');

-- Invented data only. The key exists only inside this rolled-back test.
insert into public.agico_checker_key values (encode(sha256(convert_to('invented-test-key','UTF8')),'hex'));
insert into public.agico_claims(claim_no, claim_date) values ('209901HI000001', '2099-01-01'), ('209901HI000002', '2099-01-02');

do $t$ declare k constant text := 'invented-test-key'; n int; f text;
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  foreach f in array array['agico_checker_claims(%L)', 'agico_checker_open_claims(%L)', 'agico_checker_save(%L, ''[]'')'] loop
    perform pg_temp.fails(format('select public.' || f, 'wrong'), 'wrong key: ' || f, '42501');
    perform pg_temp.fails(format('select public.' || f, null), 'no key: ' || f, '42501');
  end loop;
  perform pg_temp.fails('select * from public.agico_portal_status', 'visitor cannot read statuses', '42501');
  perform pg_temp.fails('select * from public.agico_checker_key', 'visitor cannot read the key hash', '42501');

  perform pg_temp.ok(public.agico_checker_claims(k) = '["209901HI000002", "209901HI000001"]', 'unchecked claims, newest first');
  perform pg_temp.ok(public.agico_checker_claims(k, 1) = '["209901HI000002"]', 'the limit is used');
  n := public.agico_checker_save(k, '[{"claim_no":"209901HI000002","portal_account":1,"portal_list":"completed","portal_status":"CHEQUE GENERATED","cheque_no":"TEST-1"},
                                      {"claim_no":"209901HI999999","portal_status":"Not found"}]');
  perform pg_temp.ok(n = 1, 'a claim we do not hold is not saved');
  perform pg_temp.ok(public.agico_checker_open_claims(k) = '["209901HI000001"]', 'a generated cheque closes the claim');
  perform pg_temp.ok(public.agico_checker_claims(k) = '["209901HI000001", "209901HI000002"]', 'never checked comes first');
  reset role;

  perform pg_temp.ok((select bool_and(status = 'approved') from public.agico_claims), 'our claim status is untouched');

  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  perform pg_temp.ok((select count(*) from public.agico_portal_status) = 0, 'no agico.view, no rows');
  perform pg_temp.fails('select * from public.agico_checker_key', 'staff cannot read the key hash', '42501');
  perform pg_temp.fails(format('select public.agico_checker_claims(%L)', k), 'signed-in people cannot run the checker', '42501');
  reset role;

  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  perform pg_temp.ok((select count(*) from public.agico_portal_status) = 1, 'agico.view reads the status');
  perform pg_temp.fails($q$update public.agico_portal_status set portal_status = 'x'$q$, 'no writes from the app', '42501');
  reset role;
end $t$;
rollback;
