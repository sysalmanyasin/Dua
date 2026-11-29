-- Tests for migration 1005: Invoice Desk amounts are whole rupees only (owner decision 29 Nov 2026, closes KI-2).
\set ON_ERROR_STOP on
begin;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;
create function pg_temp.fails(sql text, msg text, part text default null) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if part is not null and sqlerrm not like '%' || part || '%' and sqlstate <> part then raise exception 'FAIL (wrong error "%"): %', sqlerrm, msg; end if;
    raise notice 'pass (refused): %', msg; return;
  end;
  raise exception 'FAIL (was allowed): %', msg;
end $$;

do $t$ begin
  -- the words never carry a paisa clause
  perform pg_temp.ok(public.invoice_desk_amount_words(150) = 'One Hundred Fifty Pakistani Rupees Only', 'a whole amount has no paisa clause');
  perform pg_temp.ok(public.invoice_desk_amount_words(301.00) = 'Three Hundred One Pakistani Rupees Only', 'a numeric with .00 is a whole amount');
  perform pg_temp.ok(public.invoice_desk_amount_words(0) = 'Zero Pakistani Rupees Only', 'zero');
  perform pg_temp.ok(public.invoice_desk_amount_words(0.00) = 'Zero Pakistani Rupees Only', 'zero with decimals');
  perform pg_temp.ok(public.invoice_desk_amount_words(999999999) = 'Ninety Nine Crore Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine Pakistani Rupees Only', 'the largest allowed amount');
  perform pg_temp.ok(public.invoice_desk_amount_words(1000) not like '% %  %' and public.invoice_desk_amount_words(1000) !~ '^\s|\s\s', 'no stray or leading space');
  -- paisa are refused (KI-2: a sub-rupee amount used to give " Pakistani Rupees And Fifty Paisa Only")
  perform pg_temp.fails('select public.invoice_desk_amount_words(0.50)', 'a sub-rupee amount is refused', 'whole number of rupees');
  perform pg_temp.fails('select public.invoice_desk_amount_words(0.01)', 'one paisa is refused', 'whole number of rupees');
  perform pg_temp.fails('select public.invoice_desk_amount_words(1234.50)', 'rupees and paisa are refused', 'whole number of rupees');
  perform pg_temp.fails('select public.invoice_desk_amount_words(1.005)', 'a third decimal is refused, not rounded', 'whole number of rupees');
  perform pg_temp.fails('select public.invoice_desk_amount_words(999999999.99)', 'the old largest amount with paisa is refused (above the new maximum of 999999999)', 'out of range');
  perform pg_temp.fails('select public.invoice_desk_amount_words(999999998.99)', 'paisa just under the maximum are refused', 'whole number of rupees');
  -- the range checks still come first and still say so
  perform pg_temp.fails('select public.invoice_desk_amount_words(-1)', 'negative is refused', 'out of range');
  perform pg_temp.fails('select public.invoice_desk_amount_words(1000000000)', '100 crore or more is refused', 'out of range');
  perform pg_temp.ok(public.invoice_desk_amount_words(null) is null, 'null in, null out (strict)');
  -- function properties and the 1004 grants survive CREATE OR REPLACE
  perform pg_temp.ok((select provolatile = 'i' and proisstrict from pg_proc where proname = 'invoice_desk_amount_words'), 'still immutable and strict');
  perform pg_temp.ok((select proconfig::text like '%search_path=public%' from pg_proc where proname = 'invoice_desk_amount_words'), 'search_path still pinned');
  perform pg_temp.ok(not has_function_privilege('anon', 'public.invoice_desk_amount_words(numeric)', 'execute'), 'the visitor role still cannot execute it');
  perform pg_temp.ok(has_function_privilege('authenticated', 'public.invoice_desk_amount_words(numeric)', 'execute'), 'signed-in people still can (the guard trigger needs it)');
end $t$;
rollback;
