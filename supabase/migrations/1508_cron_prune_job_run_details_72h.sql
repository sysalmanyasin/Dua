-- 1508_cron_prune_job_run_details_72h.sql — daily cleanup of cron.job_run_details (keeps 72 hours).
-- This was applied directly to production on 9 Dec 2026 (first recorded as registry version 20261209155825, renamed to 1508). This file records it in the repo so the
-- Supabase GitHub integration can deploy later migrations (it refuses when the live registry has a version the repo lacks).
-- Re-running is safe: cron.schedule with the same name updates the existing job.
do $do$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('cron-run-details-prune-daily', '30 3 * * *', $$delete from cron.job_run_details where start_time < now() - interval '72 hours'$$);
  else
    raise notice 'pg_cron not available: cron history prune skipped';
  end if;
end
$do$;
