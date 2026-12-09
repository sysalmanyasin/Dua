-- 1505_gw_service_role_timeout.sql — give the Edge Functions' database role a 30 second limit instead of inheriting the 8 second one.
--
-- Why: the gateway's hourly stock update (inventory_apply_sync_body, about 5,800 rows) sometimes needs a little more than 8 seconds
-- and is cancelled ("canceling statement due to statement timeout"). Two of about fifteen live runs on 9 Dec were hit. Nothing was lost
-- (the update is atomic and the sender retries), but a retry should not be needed.
--
-- Why a role setting and not a setting on the function: a time limit set inside or on a function does not change the timer that is
-- already running for the statement that called it (checked on PostgreSQL 16: it still timed out). PostgREST applies per-role settings
-- on every request, which is how anon (3 s) and authenticated (8 s) get their limits. service_role had none, so it inherited the
-- login role's 8 s.
--
-- Effect: only requests that arrive as service_role (the Edge Functions) get up to 30 s. Browsers (anon, authenticated) keep 3 s and 8 s.
-- It is a limit, not "no limit": a stuck query is still cancelled. To undo: alter role service_role reset statement_timeout;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    alter role service_role set statement_timeout = '30s';
  end if;
end $$;
