\set ON_ERROR_STOP on
begin;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
-- Invented data only.
insert into public.agico_claims (claim_no, claim_date) values ('209901HI000001', '2026-10-01');
insert into public.agico_emails (message_id, sender, sent_at, kind, status) values ('m1', 'info@agico.com.pk', now(), 'unknown', 'review');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","aal":"aal2","role":"authenticated"}', true);
set local role authenticated;
select public.agico_mark_reviewed(array(select id from public.agico_claims), array['m1']);
reset role;
do $t$ begin
  if (select checked_at from public.agico_claims) is null or (select status from public.agico_emails) <> 'ignored' then
    raise exception 'FAIL: not marked';
  end if;
  update public.agico_claims set amount = 5;
  if (select checked_at from public.agico_claims) is not null then raise exception 'FAIL: changed claim stays checked'; end if;
  raise notice 'pass: mark all reviewed';
end $t$;
rollback;
