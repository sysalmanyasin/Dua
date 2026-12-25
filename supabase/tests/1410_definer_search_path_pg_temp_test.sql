-- Tests for 1410: SECURITY DEFINER functions can no longer be fed a caller's temp table in place of a real one.
\set ON_ERROR_STOP on
begin;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;

do $t$ declare n int; planted constant uuid := '44444444-4444-4444-8444-444444444444'; got uuid; failed boolean := false;
begin
  -- 1. Every SECURITY DEFINER function in public lists pg_temp (last) in its search_path.
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.prosecdef
     -- the portal checker functions (1803, 1804) pin an EMPTY search_path and qualify every table, as first applied to the live project
     and not (p.proname like 'agico\_checker\_%' and p.proconfig = array['search_path=""'])
     and not exists (select 1 from unnest(p.proconfig) c where c = 'search_path=public, pg_temp');
  perform pg_temp.ok(n = 0, 'every SECURITY DEFINER function in public has search_path = public, pg_temp (found ' || n || ' without)');

  -- 2. The proven attack: a user with invoice_desk.manage plants a temp table named like the real idempotency table.
  insert into auth.users(id, email) values ('11111111-1111-4111-8111-111111111111', 'poc@example.invalid');
  insert into public.staff(id, full_name) values ('22222222-2222-4222-8222-222222222222', 'PoC User');
  insert into public.profiles(user_id, staff_id, username, role_template)
    values ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', 'poc.user', 'junior');
  insert into public.user_permissions(user_id, perm_key, effect)
    values ('11111111-1111-4111-8111-111111111111', 'invoice_desk.manage', 'grant');
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
  set local role authenticated;
  create temp table invoice_desk_idempotency(idempotency_key uuid, invoice_id uuid, created_by uuid);
  insert into invoice_desk_idempotency values ('33333333-3333-4333-8333-333333333333', planted, null);
  begin
    got := public.invoice_desk_save_invoice('{}'::jsonb, '[]'::jsonb, '33333333-3333-4333-8333-333333333333');
  exception when others then failed := true; -- refusing the empty invoice is fine; it just must not trust the planted row
  end;
  reset role;
  perform pg_temp.ok(failed or got is distinct from planted, 'a planted temp table is NOT used in place of public.invoice_desk_idempotency');
end $t$;
rollback;
