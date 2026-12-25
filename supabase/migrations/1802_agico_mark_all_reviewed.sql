-- AGICO Review: one press closes the held e-mails and marks the claims as checked.
alter table public.agico_claims add column checked_at timestamptz, add column checked_by uuid references auth.users(id);
create index agico_claims_checked_by_idx on public.agico_claims (checked_by);

-- A checked claim comes back if its warnings or amount change later.
create function public.agico_claim_uncheck() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.warnings is distinct from old.warnings or new.amount is distinct from old.amount then
    new.checked_at := null;
    new.checked_by := null;
  end if;
  return new;
end $$;
revoke all on function public.agico_claim_uncheck() from public, anon, authenticated;
create trigger agico_claim_uncheck before update on public.agico_claims
  for each row execute function public.agico_claim_uncheck();

-- Only the items the person was shown are marked.
create function public.agico_mark_reviewed(p_claims uuid[], p_emails text[]) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  n_claims int;
begin
  if not public.has_perm('agico.edit') then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.agico_claims set checked_at = now(), checked_by = auth.uid()
    where id = any (p_claims) and checked_at is null;
  get diagnostics n_claims = row_count;
  perform public.agico_email_reviewed(m) from unnest(p_emails) m;
  perform public.log_activity('agico.marked_reviewed', 'agico_claims', null, null,
    jsonb_build_object('claims', n_claims), null);
end $$;
revoke all on function public.agico_mark_reviewed(uuid[], text[]) from public, anon, authenticated;
grant execute on function public.agico_mark_reviewed(uuid[], text[]) to authenticated;
