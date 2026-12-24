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

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t'),('00000000-0000-0000-0000-0000000000b2','j2@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','J One'),('10000000-0000-0000-0000-000000000002','J Two');
insert into public.profiles(user_id, staff_id, username, role_template) values
 ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','junior1','junior'),
 ('00000000-0000-0000-0000-0000000000b2','10000000-0000-0000-0000-000000000002','junior2','junior');

-- Invented data only.
create function pg_temp.mail(id text, at text, kind text, x jsonb, sender text default 'info@agico.com.pk') returns uuid language sql as $$
  select public.agico_ingest_email(jsonb_build_object('message_id', id, 'sender', sender, 'subject', 's', 'sent_at', at, 'kind', kind, 'extracted', x))
$$;

do $t$ declare c public.agico_claims; n int;
  more jsonb := '{"claimNo":"209901HI000001","previous":100000,"added":25000,"total":125000}';
  first jsonb := '{"claimNo":"209901HI000001","total":100000,"folio":"000001","employee":"TEST A"}';
begin
  -- the enhancement arrives first, then the approval, then the enhancement again
  perform pg_temp.mail('m2', '2026-10-02T06:00:00Z', 'enhancement', more);
  select * into c from public.agico_claims;
  perform pg_temp.ok(c.warnings = array['original_approval_missing'], 'missing approval is flagged');
  perform pg_temp.mail('m1', '2026-09-30T20:00:00Z', 'approval', first);
  perform pg_temp.mail('m2', '2026-10-02T06:00:00Z', 'enhancement', more);
  select * into c from public.agico_claims;
  perform pg_temp.ok((select count(*) from public.agico_claims) = 1, 'one claim per claim number');
  perform pg_temp.ok(c.amount = 1250 and c.claim_date = '2026-10-01' and c.warnings = '{}', 'amount, Karachi date, warnings cleared');
  perform pg_temp.ok(c.employee_cnic is null and c.patient_cnic is null, 'missing CNICs stay empty');

  perform pg_temp.mail('m3', '2026-10-03T06:00:00Z', 'failed', '{}');
  perform pg_temp.mail('m3', '2026-10-03T06:00:00Z', 'failed', '{}');
  perform pg_temp.ok((select status = 'failed' and attempts = 2 from public.agico_emails where message_id = 'm3'), 'a failure is kept and can be retried');
  perform pg_temp.fails($q$select pg_temp.mail('m4', now()::text, 'approval', '{}', 'x@agico.com.pk.example.com')$q$, 'look-alike sender', 'not AGICO');

  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  select count(*) into n from public.agico_claims;
  perform pg_temp.ok(n = 0, 'no permission, no rows');
  perform pg_temp.fails(format($q$select public.agico_claim_correct(%L, '{"status":"paid"}', 'x')$q$, c.id), 'no permission to correct', '42501');
  perform pg_temp.fails($q$select public.agico_ingest_email('{}')$q$, 'browser cannot ingest', '42501');
  reset role;

  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
  perform pg_temp.fails($q$update public.agico_claims set amount = 1$q$, 'no direct writes', '42501');
  perform pg_temp.fails(format($q$select public.agico_claim_correct(%L, '{"claim_no":"209901HI000009"}', 'x')$q$, c.id), 'claim number is fixed');
  perform public.agico_claim_correct(c.id, '{"employee_name":"FIXED"}', 'typing error');
  reset role;
  perform pg_temp.mail('m5', '2026-10-04T06:00:00Z', 'gop', '{"claimNo":"209901HI000001","employee":"TEST A","total":125000}');
  perform pg_temp.ok((select employee_name = 'FIXED' from public.agico_claims), 'a correction survives later e-mails');
  perform pg_temp.ok((select count(*) from public.agico_revisions where reason = 'typing error') = 1, 'correction is in the history');
end $t$;

do $t$ begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  perform pg_temp.fails('select * from public.agico_claims', 'anon reads nothing', '42501');
end $t$;
rollback;
