-- 1806_schedule_claim_check_dispatch.sql — starts the "Claim check" GitHub workflow daily at 4:00 pm Pakistan time.
-- Applied directly to production on 27 Dec 2026. Needs the Vault secret github_actions_token
-- (fine-grained token for this repo with Actions: read and write). Re-running is safe.
create schema if not exists private;

create or replace function private.trigger_claim_check()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  token text;
  request_id bigint;
begin
  select decrypted_secret into token
  from vault.decrypted_secrets
  where name = 'github_actions_token';

  if token is null then
    raise exception 'Vault secret github_actions_token is missing';
  end if;

  select net.http_post(
    url := 'https://api.github.com/repos/sysalmanyasin/Dua/actions/workflows/claim-check.yml/dispatches',
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('claims', 'open')),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || token,
      'Accept', 'application/vnd.github+json',
      'Content-Type', 'application/json',
      'User-Agent', 'supabase-cron'
    )
  ) into request_id;

  return request_id;
end;
$$;

revoke all on function private.trigger_claim_check() from public, anon, authenticated;

do $do$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    -- 11:00 UTC = 4:00 pm Pakistan time
    perform cron.schedule('claim-check-4pm-pkt', '0 11 * * *', 'select private.trigger_claim_check();');
  else
    raise notice 'pg_cron not available: claim check schedule skipped';
  end if;
end
$do$;
