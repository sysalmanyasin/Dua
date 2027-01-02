-- 1810_agico_portal_files.sql — AGICO portal status now comes from the claim files a person downloads and uploads.
-- The automated portal check is retired: its daily schedule, its keyed visitor functions and its key are removed.
-- Saved statuses stay. Re-running is safe.

do $do$
begin
  -- nested: cron.job may not be named at all where pg_cron is not installed
  if to_regclass('cron.job') is not null then
    if exists (select 1 from cron.job where jobname = 'claim-check-4pm-pkt') then
      perform cron.unschedule('claim-check-4pm-pkt');
    end if;
  end if;
end
$do$;

drop function if exists private.trigger_claim_check();
drop function if exists public.agico_checker_claims(text, int);
drop function if exists public.agico_checker_open_claims(text);
drop function if exists public.agico_checker_save(text, jsonb);
drop table if exists public.agico_checker_key;

-- One row per claim number we hold. A file never moves a claim backwards in the ways an older or single-account file would:
-- a cheque stays, "Pending bill" does not replace anything further on, and "CLEARED FOR PAYMENT" (the files cannot say it)
-- is not replaced by "UNDER PROCESS".
create or replace function public.agico_portal_file_save(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare saved int; offered int;
begin
  if not public.has_perm('agico.edit') then
    raise exception 'You may not update AGICO claims.' using errcode = '42501';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as r(portal_status text)
      where r.portal_status is null
        or r.portal_status not in ('Pending bill', 'UNDER PROCESS', 'REJECTED', 'CHEQUE GENERATED')) then
    raise exception 'Unknown portal status.' using errcode = '22023';
  end if;

  select count(*) into offered from jsonb_to_recordset(p_rows) as r(claim_no text)
  where exists (select 1 from public.agico_claims c where c.claim_no = r.claim_no);

  insert into public.agico_portal_status as t
    (claim_no, portal_list, portal_status, status_raw, bill_status_raw,
     approved_amount, bill_amount, paid_amount, cheque_no, bunch_no)
  select r.claim_no, r.portal_list, r.portal_status, r.status_raw, r.bill_status_raw,
     r.approved_amount, r.bill_amount, r.paid_amount, r.cheque_no, r.bunch_no
  from jsonb_to_recordset(p_rows) as r(claim_no text, portal_list text, portal_status text, status_raw text,
     bill_status_raw text, approved_amount numeric, bill_amount numeric, paid_amount numeric, cheque_no text, bunch_no text)
  where exists (select 1 from public.agico_claims c where c.claim_no = r.claim_no)
  on conflict (claim_no) do update set
    portal_list = excluded.portal_list,
    status_changed_at = case when t.portal_status is distinct from excluded.portal_status
      then now() else t.status_changed_at end,
    portal_status = excluded.portal_status, status_raw = excluded.status_raw,
    bill_status_raw = excluded.bill_status_raw, approved_amount = excluded.approved_amount,
    bill_amount = excluded.bill_amount, paid_amount = excluded.paid_amount,
    cheque_no = excluded.cheque_no, bunch_no = excluded.bunch_no, checked_at = now()
  where not (t.portal_status = 'CHEQUE GENERATED' and excluded.portal_status <> 'CHEQUE GENERATED')
    and not (excluded.portal_status = 'Pending bill'
             and t.portal_status in ('UNDER PROCESS', 'CLEARED FOR PAYMENT', 'REJECTED'))
    and not (t.portal_status = 'CLEARED FOR PAYMENT' and excluded.portal_status = 'UNDER PROCESS');
  get diagnostics saved = row_count;
  return jsonb_build_object('saved', saved, 'kept', offered - saved);
end $$;
revoke all on function public.agico_portal_file_save(jsonb) from public, anon, authenticated;
grant execute on function public.agico_portal_file_save(jsonb) to authenticated;
