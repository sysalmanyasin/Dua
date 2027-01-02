-- Tests for 0424: an Individual round cannot be compiled before its count is submitted. Invented people and products only.
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.refused(sql text, want text, msg text) returns void language plpgsql as $$
declare h text;
begin
  begin execute sql; exception when others then
    get stacked diagnostics h = pg_exception_hint;
    if h is distinct from want then raise exception 'FAIL (code "%", wanted "%", message "%"): %', h, want, sqlerrm, msg; end if;
    raise notice 'pass (refused with %): %', want, msg; return;
  end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;
create function pg_temp.fails(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'pass (refused): %', msg; return; end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;

insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1', 'owner@t'), ('00000000-0000-0000-0000-0000000000d1', 'dep1@t'),
 ('00000000-0000-0000-0000-0000000000c1', 'c1@t'), ('00000000-0000-0000-0000-0000000000c2', 'c2@t'),
 ('00000000-0000-0000-0000-0000000000c3', 'c3@t'), ('00000000-0000-0000-0000-0000000000c4', 'c4@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1', 'owner', 'Test Owner');
insert into public.staff (id, full_name) values
 ('10000000-0000-0000-0000-0000000000d1', 'Dep One'), ('10000000-0000-0000-0000-0000000000c1', 'Count One'),
 ('10000000-0000-0000-0000-0000000000c2', 'Count Two'), ('10000000-0000-0000-0000-0000000000c3', 'Count Three'),
 ('10000000-0000-0000-0000-0000000000c4', 'Cannot Count');
insert into public.profiles (user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-0000000000d1', 'dep1', 'senior'),
 ('00000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000c1', 'count1', 'junior'),
 ('00000000-0000-0000-0000-0000000000c2', '10000000-0000-0000-0000-0000000000c2', 'count2', 'junior'),
 ('00000000-0000-0000-0000-0000000000c3', '10000000-0000-0000-0000-0000000000c3', 'count3', 'junior'),
 ('00000000-0000-0000-0000-0000000000c4', '10000000-0000-0000-0000-0000000000c4', 'count4', 'junior');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select public.set_user_permission(u, p, 'grant', 'test')
  from (values ('00000000-0000-0000-0000-0000000000c1'::uuid), ('00000000-0000-0000-0000-0000000000c2'), ('00000000-0000-0000-0000-0000000000c3')) c (u),
       (values ('audit.count'), ('audit.individual')) k (p);
select public.set_user_permission('00000000-0000-0000-0000-0000000000c4', 'audit.count', 'deny', 'test'); -- the junior preset counts; this person is denied
select public.set_user_permission('00000000-0000-0000-0000-0000000000d1', p, 'grant', 'test')
  from (values ('audit.assign'), ('audit.compile'), ('audit.manage')) k (p);
reset role;

create or replace function public.inventory_products_for_scope(p_scope jsonb)
returns table (code text, name text, company text, qty numeric, price numeric) language sql as $$
  select v.code, v.name, v.company, v.qty, v.price from (values
    ('A1', 'Alpha one', 'Acme', 10::numeric, 100.50::numeric), ('A2', 'Alpha two', 'Acme', 5::numeric, 20::numeric),
    ('B1', 'Beta one', 'Beta', 8::numeric, 55::numeric), ('C1', 'Cura one', 'Cura', 40::numeric, 3::numeric)
  ) v (code, name, company, qty, price) where (p_scope -> 'codes') ? v.code $$;
create temp table ids (k text primary key, v uuid);
create temp table arr (k text primary key, v uuid[]);
create temp table res (k text primary key, j jsonb);
grant all on ids, arr, res to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids select 'r', (public.audit_individual_start('84000000-0000-0000-0000-000000000001', array['A1', 'B1']) ->> 'round_id')::uuid;
insert into ids select 'a', (select assignment_id from public.audit_my_assignments() where round_id = (select v from ids where k = 'r'));
insert into ids select 'i', (select round_item_id from public.audit_my_items((select v from ids where k = 'a')) where code = 'A1');
select public.audit_count_batch((select v from ids where k = 'a'),
  jsonb_build_array(jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'i'), 'qty', 9)));
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.refused(format($q$select public.audit_compile_round(%L)$q$, (select v from ids where k = 'r')),
  'individual_not_submitted', 'an unsubmitted Individual round cannot be compiled');
select pg_temp.refused(format($q$select public.audit_compile_round(%L, true)$q$, (select v from ids where k = 'r')),
  'individual_not_submitted', 'nor with "allow missing"');
reset role;
select pg_temp.ok((select state from public.audit_rounds where id = (select v from ids where k = 'r')) = 'counting', 'it stays open for counting');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select public.audit_submit((select v from ids where k = 'a'), null);
reset role;
select pg_temp.ok((select state from public.audit_rounds where id = (select v from ids where k = 'r')) = 'compiled', 'submit still compiles by itself');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.ok((public.audit_compile_round((select v from ids where k = 'r')) ->> 'revision')::int = 2, 'a submitted one can be compiled again');
reset role;
rollback;
