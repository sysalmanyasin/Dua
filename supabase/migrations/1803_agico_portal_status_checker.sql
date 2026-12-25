-- AGICO portal status. A private checker job (repository portal-status-check) asks which claims to look up and saves what the AGICO portal says.
-- It signs in to nothing: it calls these functions with the publishable key and its own access key, of which only the SHA-256 hash is stored.
-- The hash is NOT in this repository (it is public). The owner inserts it once; see docs/RUNBOOK.md.
-- This matches what was first applied to the live project as 20261225115447 and can be run again safely.
-- The function names, parameters and results are used outside this repository: do not change them.

create table if not exists public.agico_portal_status (
  claim_no text primary key,
  portal_account smallint check (portal_account in (1,2)),
  portal_list text check (portal_list in ('completed','pending')),
  portal_status text not null,
  status_raw text,
  bill_status_raw text,
  approved_amount numeric,
  bill_amount numeric,
  paid_amount numeric,
  cheque_no text,
  bunch_no text,
  checked_at timestamptz not null default now(),
  status_changed_at timestamptz not null default now()
);
alter table public.agico_portal_status enable row level security;
revoke all on public.agico_portal_status from anon, authenticated;

create table if not exists public.agico_checker_key (key_hash text primary key);
alter table public.agico_checker_key enable row level security;
revoke all on public.agico_checker_key from anon, authenticated;

create or replace function public.agico_checker_claims(p_key text, p_limit int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.agico_checker_key
      where key_hash = encode(sha256(convert_to(p_key,'UTF8')),'hex')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(q.claim_no order by q.checked_at nulls first, q.claim_date desc)
    from (
      select c.claim_no, c.claim_date, s.checked_at
      from public.agico_claims c
      left join public.agico_portal_status s on s.claim_no = c.claim_no
      where c.claim_no is not null
      order by s.checked_at nulls first, c.claim_date desc
      limit p_limit
    ) q), '[]'::jsonb);
end $$;

create or replace function public.agico_checker_save(p_key text, p_rows jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not exists (select 1 from public.agico_checker_key
      where key_hash = encode(sha256(convert_to(p_key,'UTF8')),'hex')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.agico_portal_status as t
    (claim_no, portal_account, portal_list, portal_status, status_raw, bill_status_raw,
     approved_amount, bill_amount, paid_amount, cheque_no, bunch_no)
  select r.claim_no, r.portal_account, r.portal_list, r.portal_status, r.status_raw, r.bill_status_raw,
     r.approved_amount, r.bill_amount, r.paid_amount, r.cheque_no, r.bunch_no
  from jsonb_to_recordset(p_rows) as r(claim_no text, portal_account smallint, portal_list text,
     portal_status text, status_raw text, bill_status_raw text, approved_amount numeric,
     bill_amount numeric, paid_amount numeric, cheque_no text, bunch_no text)
  where exists (select 1 from public.agico_claims c where c.claim_no = r.claim_no)
  on conflict (claim_no) do update set
    portal_account = excluded.portal_account, portal_list = excluded.portal_list,
    status_changed_at = case when t.portal_status is distinct from excluded.portal_status
      then now() else t.status_changed_at end,
    portal_status = excluded.portal_status, status_raw = excluded.status_raw,
    bill_status_raw = excluded.bill_status_raw, approved_amount = excluded.approved_amount,
    bill_amount = excluded.bill_amount, paid_amount = excluded.paid_amount,
    cheque_no = excluded.cheque_no, bunch_no = excluded.bunch_no, checked_at = now();
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.agico_checker_claims(text,int) from public, anon, authenticated;
revoke all on function public.agico_checker_save(text,jsonb) from public, anon, authenticated;
grant execute on function public.agico_checker_claims(text,int) to anon, service_role;
grant execute on function public.agico_checker_save(text,jsonb) to anon, service_role;
