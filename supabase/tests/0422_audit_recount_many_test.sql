-- Tests for 0422_audit_recount_many: the differences of several Individual rounds recounted together in one new numbered round.
-- Invented people and products only.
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
select public.set_user_permission('00000000-0000-0000-0000-0000000000c4', 'audit.count', 'deny', 'test');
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
create temp table res (k text primary key, j jsonb);
grant all on ids, res to authenticated;

-- ── setup ──
-- r1 (c1): A1 counted 9 (system 10: differs), B1 not counted (differs)
-- r2 (c2): A1 counted 7 (differs again, compiled LATER than r1), A2 counted 5 (matches)
-- r3 (c1): C1 counted 40 (matches): nothing differs
-- r4 (c3): B1 still being counted (not compiled)
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids select 'r1', (public.audit_individual_start('83000000-0000-0000-0000-000000000001', array['A1', 'B1']) ->> 'round_id')::uuid;
insert into ids select 'a1', (select assignment_id from public.audit_my_assignments() where round_id = (select v from ids where k = 'r1'));
insert into ids select 'i1a', (select round_item_id from public.audit_my_items((select v from ids where k = 'a1')) where code = 'A1');
select public.audit_count_batch((select v from ids where k = 'a1'),
  jsonb_build_array(jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'i1a'), 'qty', 9)));
select public.audit_submit((select v from ids where k = 'a1'), null);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
insert into ids select 'r2', (public.audit_individual_start('83000000-0000-0000-0000-000000000002', array['A1', 'A2']) ->> 'round_id')::uuid;
insert into ids select 'a2', (select assignment_id from public.audit_my_assignments() where round_id = (select v from ids where k = 'r2'));
insert into ids select 'i2a', (select round_item_id from public.audit_my_items((select v from ids where k = 'a2')) where code = 'A1');
insert into ids select 'i2b', (select round_item_id from public.audit_my_items((select v from ids where k = 'a2')) where code = 'A2');
select public.audit_count_batch((select v from ids where k = 'a2'), jsonb_build_array(
  jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'i2a'), 'qty', 7),
  jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'i2b'), 'qty', 5)));
select public.audit_submit((select v from ids where k = 'a2'), null);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids select 'r3', (public.audit_individual_start('83000000-0000-0000-0000-000000000003', array['C1']) ->> 'round_id')::uuid;
insert into ids select 'a3', (select assignment_id from public.audit_my_assignments() where round_id = (select v from ids where k = 'r3'));
insert into ids select 'i3c', (select round_item_id from public.audit_my_items((select v from ids where k = 'a3')) where code = 'C1');
select public.audit_count_batch((select v from ids where k = 'a3'),
  jsonb_build_array(jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'i3c'), 'qty', 40)));
select public.audit_submit((select v from ids where k = 'a3'), null);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3');
insert into ids select 'r4', (public.audit_individual_start('83000000-0000-0000-0000-000000000004', array['B1']) ->> 'round_id')::uuid;
reset role;
select pg_temp.ok((select array_agg(round_number order by round_number) from public.audit_rounds) = array[1, 2, 3, 4], 'set-up: rounds 1 to 4');
select pg_temp.ok((select variance_count from public.audit_compilations where round_id = (select v from ids where k = 'r3')) = 0, 'set-up: round 3 has no difference');
-- The whole file runs in ONE transaction, so every compile got the same now(). In real use the rounds are compiled in different
-- transactions, hours apart. Give round 1 an earlier compile time so "compiled most recently" is decided by time, not by a random id.
alter table public.audit_compilations disable trigger audit_compilations_append_only;
update public.audit_compilations set compiled_at = compiled_at - interval '1 hour' where round_id = (select v from ids where k = 'r1');
alter table public.audit_compilations enable trigger audit_compilations_append_only;

-- ───────── refusals ─────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.refused(format($q$select public.audit_round_recount_many(gen_random_uuid(), %L, %L)$q$,
  array[(select v from ids where k = 'r1'), (select v from ids where k = 'r2')], '00000000-0000-0000-0000-0000000000c3'), 'not_allowed',
  'a counter cannot give a recount');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.refused(format($q$select public.audit_round_recount_many(null, %L, %L)$q$,
  array[(select v from ids where k = 'r1')], '00000000-0000-0000-0000-0000000000c2'), 'key_required', 'a key is needed');
select pg_temp.refused(format($q$select public.audit_round_recount_many(gen_random_uuid(), '{}', %L)$q$, '00000000-0000-0000-0000-0000000000c2'),
  'invalid_rounds', 'no rounds chosen is refused');
select pg_temp.refused(format($q$select public.audit_round_recount_many(gen_random_uuid(), %L, %L)$q$,
  array[(select v from ids where k = 'r1')], '00000000-0000-0000-0000-0000000000c4'), 'auditor_unavailable', 'a person who may not count cannot be given one');
select pg_temp.refused(format($q$select public.audit_round_recount_many(gen_random_uuid(), %L, %L)$q$,
  array[(select v from ids where k = 'r1')], '00000000-0000-0000-0000-0000000000c3'), 'assignee_busy', 'a person with an Individual Audit open is busy');
select pg_temp.refused(format($q$select public.audit_round_recount_many(gen_random_uuid(), %L, %L)$q$,
  array[(select v from ids where k = 'r1'), (select v from ids where k = 'r4')], '00000000-0000-0000-0000-0000000000c2'), 'round_not_compiled',
  'a round still being counted cannot be included');
select pg_temp.refused(format($q$select public.audit_round_recount_many(gen_random_uuid(), %L, %L)$q$,
  array[(select v from ids where k = 'r1'), gen_random_uuid()], '00000000-0000-0000-0000-0000000000c2'), 'round_not_found', 'an unknown round is refused');
select pg_temp.refused(format($q$select public.audit_round_recount_many(gen_random_uuid(), %L, %L)$q$,
  array[(select v from ids where k = 'r3')], '00000000-0000-0000-0000-0000000000c2'), 'no_items', 'rounds with no difference leave nothing to count');
reset role;
select pg_temp.ok((select count(*) from public.audit_rounds) = 4, 'no refusal left a round behind');

-- ───────── the recount of rounds 1 and 2 together, given to c1 (who has nothing open) ─────────
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
insert into res select 'm1', public.audit_round_recount_many('83000000-0000-0000-0000-0000000000f1',
  array[(select v from ids where k = 'r1'), (select v from ids where k = 'r2')], '00000000-0000-0000-0000-0000000000c1');
insert into res select 'm1again', public.audit_round_recount_many('83000000-0000-0000-0000-0000000000f1',
  array[(select v from ids where k = 'r1'), (select v from ids where k = 'r2')], '00000000-0000-0000-0000-0000000000c1');
reset role;

select pg_temp.ok((select (j ->> 'round_number')::int from res where k = 'm1') = 5, 'it is a plain numbered round: the next number, 5');
select pg_temp.ok((select round_suffix from public.audit_rounds where id = (select (j ->> 'round_id')::uuid from res where k = 'm1')) is null, 'it has no letter');
select pg_temp.ok((select base_round_id from public.audit_rounds where id = (select (j ->> 'round_id')::uuid from res where k = 'm1')) is null, 'and no single base round');
select pg_temp.ok((select (j ->> 'items')::int from res where k = 'm1') = 2 and (select (j ->> 'merged')::int from res where k = 'm1') = 1,
  'A1 differs in both rounds and is counted once; with B1 that is 2 items, 1 merged');
select pg_temp.ok((select (j ->> 'sources')::int from res where k = 'm1') = 2, 'it reports the two source rounds');
select pg_temp.ok((select (j ->> 'replay')::boolean from res where k = 'm1again'), 'the same key again is a replay');
select pg_temp.ok((select count(*) from public.audit_rounds) = 5, 'and made no second round');
select pg_temp.ok((select state from public.audit_rounds where id = (select (j ->> 'round_id')::uuid from res where k = 'm1')) = 'counting', 'the new round is open for counting');
select pg_temp.ok((select next_mode from public.audit_rounds where id = (select (j ->> 'round_id')::uuid from res where k = 'm1')) = 'differences', 'its mode is differences');
select pg_temp.ok((select source_item_id from public.audit_round_items where round_id = (select (j ->> 'round_id')::uuid from res where k = 'm1') and code = 'A1')
  = (select v from ids where k = 'i2a'), 'A1 comes from round 2, the round compiled most recently');
select pg_temp.ok((select prev_counted from public.audit_round_items where round_id = (select (j ->> 'round_id')::uuid from res where k = 'm1') and code = 'A1') = 7
  and (select prev_variance from public.audit_round_items where round_id = (select (j ->> 'round_id')::uuid from res where k = 'm1') and code = 'A1') = -3,
  'its earlier count and difference are round 2''s');
select pg_temp.ok((select prev_variance from public.audit_round_items where round_id = (select (j ->> 'round_id')::uuid from res where k = 'm1') and code = 'B1') is null,
  'B1 was not counted in round 1, so it carries no earlier difference');
select pg_temp.ok(not exists (select 1 from public.audit_round_items where round_id = (select (j ->> 'round_id')::uuid from res where k = 'm1') and code in ('A2', 'C1')),
  'items that matched are not in it');
select pg_temp.ok(exists (select 1 from public.audit_assignments a where a.round_id = (select (j ->> 'round_id')::uuid from res where k = 'm1')
  and a.auditor_id = '00000000-0000-0000-0000-0000000000c1' and a.method = 'individual-self-pick' and a.template_name = 'Recount of rounds 1, 2'),
  'it is given to the chosen person and named after its source rounds');
select pg_temp.ok(exists (select 1 from public.ntf_messages where user_id = '00000000-0000-0000-0000-0000000000c1' and kind = 'audit.recount'), 'the person is told');
select pg_temp.ok((select state from public.audit_rounds where id = (select v from ids where k = 'r1')) = 'compiled'
  and (select state from public.audit_rounds where id = (select v from ids where k = 'r2')) = 'compiled', 'the source rounds are unchanged');
select pg_temp.ok((select (new_value ->> 'merged')::int from public.activity_log where action = 'audit.round_recount_many') = 1, 'the recount is logged with the number merged');

-- the person counts it: it compiles itself like any Individual round
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.refused($q$select public.audit_individual_start('83000000-0000-0000-0000-0000000000f9', array['A1'])$q$, 'self_pick_open',
  'they cannot start their own while the recount is open');
insert into ids select 'am', (select assignment_id from public.audit_my_assignments() where round_id = (select (j ->> 'round_id')::uuid from res where k = 'm1'));
insert into ids select 'ma1', (select round_item_id from public.audit_my_items((select v from ids where k = 'am')) where code = 'A1');
insert into ids select 'mb1', (select round_item_id from public.audit_my_items((select v from ids where k = 'am')) where code = 'B1');
select public.audit_count_batch((select v from ids where k = 'am'), jsonb_build_array(
  jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'ma1'), 'qty', 10),
  jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'mb1'), 'qty', 8)));
select public.audit_submit((select v from ids where k = 'am'), null);
reset role;
select pg_temp.ok((select state from public.audit_rounds where id = (select (j ->> 'round_id')::uuid from res where k = 'm1')) = 'compiled', 'it compiles itself on submit');
select pg_temp.ok((select variance_count from public.audit_compilations where round_id = (select (j ->> 'round_id')::uuid from res where k = 'm1')) = 0, 'and the recount found no difference');

-- a combined round can itself be one of the sources of the next
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
insert into res select 'm2', public.audit_round_recount_many(gen_random_uuid(), array[(select v from ids where k = 'r1')], '00000000-0000-0000-0000-0000000000c2');
reset role;
select pg_temp.ok((select (j ->> 'round_number')::int from res where k = 'm2') = 6 and (select (j ->> 'items')::int from res where k = 'm2') = 2,
  'one round alone also works: a new numbered round 6 with its 2 differences');

rollback;
