-- 1409: atomic sign-in attempt reservation (security audit, finding 1).
--
-- Before: staff-login counted the recent failures, called Supabase Auth, and only then recorded the failure. A burst of parallel
-- requests all passed the count before any failure was saved, so the 5-attempt lockout could be outrun.
-- Now: the attempt is RESERVED first, inside one short transaction that holds per-username and per-IP advisory locks. The reservation
-- is stored as a failure and counts immediately; a successful sign-in turns it into a success and clears the username's failures.
-- Only the service role (the staff-login Edge Function) can call these. The login_attempts table stays service-role only.

create index if not exists login_attempts_at on public.login_attempts (at);

create or replace function public.login_attempt_reserve(
  p_username text, p_ip_hash text, p_max_user int, p_max_ip int, p_window_min int
) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user int;
  v_ip int;
  v_id bigint;
begin
  if p_username is null or p_ip_hash is null or p_max_user < 1 or p_max_ip < 1 or p_window_min < 1 then
    raise exception 'bad arguments' using errcode = '22023';
  end if;

  -- Always the same order (username, then IP) so two sign-ins can never wait on each other in a circle.
  perform pg_advisory_xact_lock(hashtextextended('login:user:' || p_username, 0));
  perform pg_advisory_xact_lock(hashtextextended('login:ip:' || p_ip_hash, 0));

  select count(*) into v_user from public.login_attempts
   where username = p_username and success = false and at >= now() - make_interval(mins => p_window_min);
  select count(*) into v_ip from public.login_attempts
   where ip_hash = p_ip_hash and success = false and at >= now() - make_interval(mins => p_window_min);

  if v_user >= p_max_user or v_ip >= p_max_ip then
    return null; -- locked: nothing is recorded, so a locked caller cannot extend the lock
  end if;

  insert into public.login_attempts (username, ip_hash, success) values (p_username, p_ip_hash, false) returning id into v_id;

  -- Retention: rows older than 2 days are of no use (the window is 1 hour). Pruned in small batches on a fraction of calls.
  if random() < 0.05 then
    delete from public.login_attempts
     where id in (select id from public.login_attempts where at < now() - interval '2 days' limit 500);
  end if;
  return v_id;
end $$;

create or replace function public.login_attempt_succeed(p_id bigint, p_username text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.login_attempts set success = true where id = p_id and username = p_username;
  delete from public.login_attempts where username = p_username and success = false;
end $$;

revoke all on function public.login_attempt_reserve(text, text, int, int, int) from public, anon, authenticated;
revoke all on function public.login_attempt_succeed(bigint, text) from public, anon, authenticated;
grant execute on function public.login_attempt_reserve(text, text, int, int, int) to service_role;
grant execute on function public.login_attempt_succeed(bigint, text) to service_role;
