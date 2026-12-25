-- AGICO portal status: the claims still worth checking (all except those with a cheque generated).
-- This matches what was first applied to the live project as 20261225121024 and can be run again safely.
create or replace function public.agico_checker_open_claims(p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.agico_checker_key
      where key_hash = encode(sha256(convert_to(p_key,'UTF8')),'hex')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(c.claim_no order by s.checked_at nulls first, c.claim_date desc)
    from public.agico_claims c
    left join public.agico_portal_status s on s.claim_no = c.claim_no
    where c.claim_no is not null
      and upper(coalesce(s.portal_status,'')) <> 'CHEQUE GENERATED'
  ), '[]'::jsonb);
end $$;
revoke all on function public.agico_checker_open_claims(text) from public, anon, authenticated;
grant execute on function public.agico_checker_open_claims(text) to anon, service_role;
