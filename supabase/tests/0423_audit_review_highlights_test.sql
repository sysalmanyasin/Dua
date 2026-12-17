-- Tests for 0423_audit_review_highlights. Invented people and products only.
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
 ('00000000-0000-0000-0000-0000000000d2', 'dep2@t'), ('00000000-0000-0000-0000-0000000000c1', 'c1@t'),
 ('00000000-0000-0000-0000-0000000000c2', 'c2@t'), ('00000000-0000-0000-0000-0000000000c3', 'c3@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1', 'owner', 'Test Owner');
insert into public.staff (id, full_name) values
 ('10000000-0000-0000-0000-0000000000d1', 'Dep One'), ('10000000-0000-0000-0000-0000000000d2', 'Dep Two'),
 ('10000000-0000-0000-0000-0000000000c1', 'Count One'), ('10000000-0000-0000-0000-0000000000c2', 'Count Two'),
 ('10000000-0000-0000-0000-0000000000c3', 'Count Gone');
insert into public.profiles (user_id, staff_id, username, role_template, disabled_at) values
 ('00000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-0000000000d1', 'dep1', 'senior', null),
 ('00000000-0000-0000-0000-0000000000d2', '10000000-0000-0000-0000-0000000000d2', 'dep2', 'senior', null),
 ('00000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000c1', 'count1', 'junior', null),
 ('00000000-0000-0000-0000-0000000000c2', '10000000-0000-0000-0000-0000000000c2', 'count2', 'junior', null),
 ('00000000-0000-0000-0000-0000000000c3', '10000000-0000-0000-0000-0000000000c3', 'count3', 'junior', now());
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select public.set_user_permission('00000000-0000-0000-0000-0000000000c1', 'audit.count', 'grant', 'test');
select public.set_user_permission('00000000-0000-0000-0000-0000000000c1', 'audit.individual', 'grant', 'test');
select public.set_user_permission('00000000-0000-0000-0000-0000000000c2', 'audit.count', 'grant', 'test');
select public.set_user_permission('00000000-0000-0000-0000-0000000000d1', 'audit.templates', 'grant', 'test');
select public.set_user_permission('00000000-0000-0000-0000-0000000000d2', 'audit.individual', 'grant', 'test');
select public.set_user_permission('00000000-0000-0000-0000-0000000000d2', 'audit.count', 'grant', 'test');
reset role;


create or replace function public.inventory_products_for_scope(p_scope jsonb)
returns table (code text, name text, company text, qty numeric, price numeric) language sql as $$
  select v.code, v.name, v.company, v.qty, v.price from (values
    ('A1', 'Alpha one', 'Acme', 10::numeric, 100.50::numeric), ('A2', 'Alpha two', 'Acme', 5::numeric, 20::numeric),
    ('B1', 'Beta one', 'Beta', 8::numeric, 55::numeric), ('C1', 'Cura one', 'Cura', 40::numeric, 3::numeric)
  ) v (code, name, company, qty, price) where (p_scope -> 'codes') ? v.code $$;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select public.set_user_permission('00000000-0000-0000-0000-0000000000c2', 'audit.individual', 'grant', 'test');
reset role;

-- d1 and d2 are reviewers and members of no audit; c1 and c2 count
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select public.set_user_permission('00000000-0000-0000-0000-0000000000d1', 'audit.review', 'grant', 'test');
select public.set_user_permission('00000000-0000-0000-0000-0000000000d2', 'audit.review', 'grant', 'test');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
insert into ids select 'r1', (public.audit_individual_start('83000000-0000-0000-0000-000000000001', array['A1', 'B1']) ->> 'round_id')::uuid;
insert into ids select 'a1', (select assignment_id from public.audit_my_assignments() where round_id = (select v from ids where k = 'r1'));
insert into ids select 'i1', (select round_item_id from public.audit_my_items((select v from ids where k = 'a1')) where code = 'A1');
insert into ids select 'i2', (select round_item_id from public.audit_my_items((select v from ids where k = 'a1')) where code = 'B1');
select public.audit_count_batch((select v from ids where k = 'a1'), jsonb_build_array(
  jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'i1'), 'qty', 12),
  jsonb_build_object('event_id', gen_random_uuid(), 'item', (select v from ids where k = 'i2'), 'qty', 3)));
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.ok((select count(*) from public.audit_pending_reviews()) = 0, 'a round still being counted is not offered');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select public.audit_submit((select v from ids where k = 'a1'), null);
select pg_temp.refused('select * from public.audit_pending_reviews()', 'not_allowed', 'no list without audit.review');
select pg_temp.refused('select public.audit_review_mark(''' || (select v from ids where k = 'r1') || ''')', 'not_allowed', 'no marking without audit.review');
select pg_temp.refused('select public.audit_highlight_set(''' || (select v from ids where k = 'i1') || ''', true)', 'not_allowed', 'no highlighting without audit.review');
select pg_temp.refused('select * from public.audit_highlights_active()', 'not_allowed', 'no highlights without audit.review');
select pg_temp.fails('insert into public.audit_highlights values (gen_random_uuid(), gen_random_uuid())', 'no direct write to highlights');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.ok((select count(*) from public.audit_pending_reviews() where round_id = (select v from ids where k = 'r1')) = 1,
  'a submitted, self-compiled round is offered to a reviewer');
select pg_temp.ok((public.audit_compile_overview((select v from ids where k = 'r1')) -> 'compilation') is not null,
  'a reviewer who is not a member can open it');
select pg_temp.ok((select count(*) from public.audit_compiled_rows) = 2, 'and can read its rows');
select pg_temp.fails('insert into public.audit_round_reviews values (''' || (select v from ids where k = 'r1') || ''', auth.uid())', 'no direct write to reviews');
select public.audit_highlight_set((select v from ids where k = 'i1'), true);
select public.audit_highlight_set((select v from ids where k = 'i2'), true);
select public.audit_highlight_set((select v from ids where k = 'i2'), true);
select public.audit_review_mark((select v from ids where k = 'r1'));
select public.audit_review_mark((select v from ids where k = 'r1'));
select pg_temp.ok((select count(*) from public.audit_pending_reviews()) = 0, 'marked as reviewed: gone for that reviewer');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.ok((select count(*) from public.audit_pending_reviews()) = 1, 'another reviewer still sees it');
select pg_temp.ok((select count(*) from public.audit_round_reviews) = 0, 'and cannot read the other reviewer''s mark');
select pg_temp.ok((select count(*) from public.audit_highlights_active()) = 2, 'highlights are shared');
select pg_temp.ok((select array_agg(code order by abs(variance_value) desc) from public.audit_highlights_active())
  = (select array_agg(code) from public.audit_highlights_active()), 'largest amount first');
select public.audit_highlight_set((select v from ids where k = 'i1'), false);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.ok((select array_agg(code) from public.audit_highlights_active()) = array['B1'], 'another reviewer removed it for everyone');
reset role;

-- recompiling by hand does not bring the round back
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select public.audit_compile_round((select v from ids where k = 'r1'));
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d1');
select pg_temp.ok((select count(*) from public.audit_pending_reviews()) = 0, 'recompiled: still gone for the reviewer who marked it');
reset role;

-- a force-submitted round also compiles itself (0420), so it is offered
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
insert into ids select 'r2', (public.audit_individual_start('83000000-0000-0000-0000-000000000002', array['C1']) ->> 'round_id')::uuid;
insert into ids select 'a2', (select assignment_id from public.audit_my_assignments() where round_id = (select v from ids where k = 'r2'));
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select public.audit_force_submit((select v from ids where k = 'a2'), 'match', 'left early');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.ok((select count(*) from public.audit_pending_reviews() where round_id = (select v from ids where k = 'r2')) = 1,
  'a force-submitted round that compiled itself is offered');
reset role;
-- make r2 look compiled by hand, later than its submission
alter table public.audit_submissions disable trigger audit_submissions_append_only;
update public.audit_submissions set submitted_at = submitted_at - interval '1 hour' where round_id = (select v from ids where k = 'r2');
alter table public.audit_submissions enable trigger audit_submissions_append_only;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000d2');
select pg_temp.ok((select count(*) from public.audit_pending_reviews() where round_id = (select v from ids where k = 'r2')) = 0,
  'a round only compiled by hand is not offered');
reset role;

-- deleting a round takes its marks and highlights with it
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select public.audit_round_delete((select v from ids where k = 'r1'), 'test delete');
reset role;
select pg_temp.ok((select count(*) from public.audit_highlights) = 0 and (select count(*) from public.audit_round_reviews) = 0,
  'deleting the round removes its highlights and marks');
rollback;
