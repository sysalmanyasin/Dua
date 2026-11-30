-- Tests for 1409_login_attempt_reserve: a sign-in attempt is counted BEFORE it is tried, so the lockout cannot be outrun.
\set ON_ERROR_STOP on
begin;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.fails(stmt text, msg text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then raise notice 'pass: % (%)', msg, sqlerrm; return; end;
  raise exception 'FAIL: % (it was allowed)', msg;
end $$;

do $t$ declare r bigint; ids bigint[] := '{}'; i int; n int;
begin
  set local role service_role;

  -- 5 reservations are allowed, the 6th is refused: reserving already counts as a failure.
  for i in 1..5 loop
    r := public.login_attempt_reserve('ali', 'iphash-a', 5, 30, 60);
    perform pg_temp.ok(r is not null, 'attempt ' || i || ' is reserved');
    ids := ids || r;
  end loop;
  perform pg_temp.ok(public.login_attempt_reserve('ali', 'iphash-a', 5, 30, 60) is null, 'the 6th attempt is refused (locked)');
  select count(*) into n from public.login_attempts where username = 'ali' and success = false;
  perform pg_temp.ok(n = 5, 'a refused (locked) call records nothing, so it cannot extend the lock');

  -- Another username from the same address is not locked by it (the address limit is higher).
  perform pg_temp.ok(public.login_attempt_reserve('bilal', 'iphash-a', 5, 30, 60) is not null, 'a different username is not locked');

  -- The address limit applies across usernames.
  for i in 1..3 loop perform public.login_attempt_reserve('user' || i, 'iphash-b', 5, 3, 60); end loop;
  perform pg_temp.ok(public.login_attempt_reserve('someone-else', 'iphash-b', 5, 3, 60) is null, 'the address limit locks a 4th attempt from one address');

  -- A successful sign-in turns its reservation into a success and clears that username's failures.
  perform public.login_attempt_succeed(ids[5], 'ali');
  select count(*) into n from public.login_attempts where username = 'ali' and success = false;
  perform pg_temp.ok(n = 0, 'success clears the username''s failures');
  select count(*) into n from public.login_attempts where id = ids[5] and success = true;
  perform pg_temp.ok(n = 1, 'the successful attempt is kept as a success');
  perform pg_temp.ok(public.login_attempt_reserve('ali', 'iphash-a', 5, 30, 60) is not null, 'after a success the username can sign in again');

  -- Old failures stop counting once the window has passed.
  update public.login_attempts set at = now() - interval '61 minutes' where username = 'user1';
  perform pg_temp.ok(public.login_attempt_reserve('user1', 'iphash-c', 1, 30, 60) is not null, 'a failure older than the window no longer locks');

  -- Retention: rows older than 2 days are pruned on a fraction of calls (400 calls make a miss practically impossible).
  insert into public.login_attempts(username, ip_hash, success, at) values ('stale', 'iphash-s', false, now() - interval '3 days');
  for i in 1..400 loop perform public.login_attempt_reserve('bulk' || i, 'iphash-bulk', 5, 100000, 60); end loop;
  select count(*) into n from public.login_attempts where username = 'stale';
  perform pg_temp.ok(n = 0, 'rows older than 2 days are pruned');

  perform pg_temp.fails($f$select public.login_attempt_reserve(null, 'x', 5, 30, 60)$f$, 'a missing username is rejected');
  perform pg_temp.fails($f$select public.login_attempt_reserve('a', 'x', 0, 30, 60)$f$, 'a zero limit is rejected');
  reset role;

  -- Nobody but the server can call them, and the table stays closed.
  set local role anon;
  perform pg_temp.fails($f$select public.login_attempt_reserve('ali', 'x', 5, 30, 60)$f$, 'anon cannot reserve an attempt');
  reset role;
  set local role authenticated;
  perform pg_temp.fails($f$select public.login_attempt_reserve('ali', 'x', 5, 30, 60)$f$, 'a signed-in user cannot reserve an attempt');
  perform pg_temp.fails($f$select public.login_attempt_succeed(1, 'ali')$f$, 'a signed-in user cannot clear failures');
  perform pg_temp.fails($f$select count(*) from public.login_attempts$f$, 'a signed-in user cannot read login_attempts');
  reset role;
end $t$;
rollback;
