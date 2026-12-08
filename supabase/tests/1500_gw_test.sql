-- Tests for 1500-1502: Candela Gateway tables, device-token functions and the shadow-mode comparison.
\set ON_ERROR_STOP on
begin;
create function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'pass: %', msg; end $$;

-- 1. Closed to browsers: RLS on, no grant for anon or authenticated, no policy, functions callable by the service role only.
do $t$ declare t text; f text; n int;
begin
  foreach t in array array['gw_devices', 'gw_status', 'gw_shadow_report'] loop
    perform pg_temp.ok((select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t || ' has row level security');
    perform pg_temp.ok(not has_table_privilege('anon', 'public.' || t, 'select, insert, update, delete'), t || ': anon has no table privilege');
    perform pg_temp.ok(not has_table_privilege('authenticated', 'public.' || t, 'select, insert, update, delete'), t || ': authenticated has no table privilege');
    select count(*) into n from pg_policies where schemaname = 'public' and tablename = t;
    perform pg_temp.ok(n = 0, t || ' has no policy (closed to browsers)');
  end loop;
  foreach f in array array['gw_register_device(text,text)', 'gw_revoke_device(uuid)', 'gw_auth_device(text)',
      'gw_record_run(uuid,text,boolean,text,integer,jsonb,integer,timestamptz)', 'gw_shadow_report_body(jsonb)', 'gw_compare_rows(jsonb,jsonb)'] loop
    perform pg_temp.ok(not has_function_privilege('anon', 'public.' || f, 'execute'), f || ': anon cannot execute');
    perform pg_temp.ok(not has_function_privilege('authenticated', 'public.' || f, 'execute'), f || ': authenticated cannot execute');
    perform pg_temp.ok(not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                                    where p.oid = ('public.' || f)::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE'), f || ': PUBLIC cannot execute');
  end loop;
  foreach f in array array['gw_register_device(text,text)', 'gw_revoke_device(uuid)', 'gw_auth_device(text)',
      'gw_record_run(uuid,text,boolean,text,integer,jsonb,integer,timestamptz)', 'gw_shadow_report_body(jsonb)'] loop
    perform pg_temp.ok(has_function_privilege('service_role', 'public.' || f, 'execute'), f || ': service role can execute');
  end loop;
end $t$;

-- 2. Register, authenticate, revoke.
do $t$ declare
  h1 constant text := repeat('a', 64); h2 constant text := repeat('b', 64);
  d1 uuid; d2 uuid; got uuid; seen timestamptz; failed boolean;
begin
  d1 := public.gw_register_device('  SERVER16  ', h1);
  perform pg_temp.ok((select name from public.gw_devices where id = d1) = 'SERVER16', 'register trims the name and returns the id');
  perform pg_temp.ok((select enabled and revoked_at is null and last_seen_at is null from public.gw_devices where id = d1), 'a new device is enabled and not yet seen');

  failed := false; begin perform public.gw_register_device('x', 'not-a-hash'); exception when others then failed := true; end;
  perform pg_temp.ok(failed, 'a token hash that is not 64 lowercase hex characters is refused');
  failed := false; begin perform public.gw_register_device('x', upper(h2)); exception when others then failed := true; end;
  perform pg_temp.ok(failed, 'an upper-case hash is refused');
  failed := false; begin perform public.gw_register_device('   ', h2); exception when others then failed := true; end;
  perform pg_temp.ok(failed, 'a blank device name is refused');
  failed := false; begin perform public.gw_register_device('again', h1); exception when others then failed := true; end;
  perform pg_temp.ok(failed, 'the same token hash cannot be registered twice');

  got := public.gw_auth_device(h1);
  perform pg_temp.ok(got = d1, 'the right token is recognised');
  select last_seen_at into seen from public.gw_devices where id = d1;
  perform pg_temp.ok(seen is not null, 'a recognised token records last_seen_at');
  perform pg_temp.ok(public.gw_auth_device(h2) is null, 'an unknown token is not recognised');
  perform pg_temp.ok(public.gw_auth_device('short') is null, 'a malformed token hash is not recognised');
  perform pg_temp.ok(public.gw_auth_device(null) is null, 'a null token hash is not recognised');

  update public.gw_devices set enabled = false where id = d1;
  perform pg_temp.ok(public.gw_auth_device(h1) is null, 'a disabled device is not recognised');
  update public.gw_devices set enabled = true where id = d1;
  perform pg_temp.ok(public.gw_auth_device(h1) = d1, 'a re-enabled device is recognised again');

  perform pg_temp.ok(public.gw_revoke_device(d1) is true, 'revoke returns true the first time');
  perform pg_temp.ok(public.gw_auth_device(h1) is null, 'a revoked device is not recognised');
  perform pg_temp.ok(public.gw_revoke_device(d1) is false, 'revoking twice returns false');
  perform pg_temp.ok(public.gw_revoke_device(gen_random_uuid()) is false, 'revoking an unknown device returns false');
  d2 := public.gw_register_device('second', h2);
  perform pg_temp.ok(public.gw_auth_device(h2) = d2 and public.gw_auth_device(h1) is null, 'a second device works while the first stays revoked');
end $t$;

-- 3. The service role can call the functions; a signed-in browser user cannot.
do $t$ declare failed boolean := false; got uuid;
begin
  set local role service_role;
  got := public.gw_auth_device(repeat('c', 64));
  reset role;
  perform pg_temp.ok(got is null, 'the service role can call gw_auth_device');
  set local role authenticated;
  begin perform public.gw_auth_device(repeat('c', 64)); exception when insufficient_privilege then failed := true; end;
  reset role;
  perform pg_temp.ok(failed, 'a signed-in user is refused by gw_auth_device (permission denied)');
  failed := false;
  set local role anon;
  begin perform public.gw_shadow_report_body('{}'::jsonb); exception when insufficient_privilege then failed := true; end;
  reset role;
  perform pg_temp.ok(failed, 'the visitor role is refused by gw_shadow_report_body (permission denied)');
end $t$;

-- 4. Run status.
do $t$ declare d uuid := public.gw_register_device('status-dev', repeat('d', 64)); failed boolean := false; ok1 timestamptz;
begin
  perform public.gw_record_run(d, 'shadow', true, null, 1200, '{"products": 5886, "strLast7Days": 186, "snapshot": 999}'::jsonb, 1, '2026-12-07T08:45:00Z');
  perform pg_temp.ok((select row_count from public.gw_status where dataset = 'products') = 5886, 'per-dataset row counts are recorded');
  perform pg_temp.ok((select count(*) from public.gw_status where dataset = 'snapshot') = 1 and (select row_count from public.gw_status where dataset = 'snapshot') = 6072,
                     'the snapshot row sums the dataset counts and ignores a dataset named snapshot');
  perform pg_temp.ok((select last_mode from public.gw_status where dataset = 'snapshot') = 'shadow', 'the mode is recorded');
  select last_ok_at into ok1 from public.gw_status where dataset = 'snapshot';
  perform public.gw_record_run(d, 'live', false, repeat('x', 900), 50, null, 1, null);
  perform pg_temp.ok((select last_ok_at from public.gw_status where dataset = 'snapshot') = ok1, 'a failure keeps the last good time');
  perform pg_temp.ok((select length(last_error) from public.gw_status where dataset = 'snapshot') = 500, 'a long error text is cut to 500 characters');
  perform pg_temp.ok((select row_count from public.gw_status where dataset = 'products') = 5886, 'a failure does not touch dataset rows');
  perform public.gw_record_run(d, 'live', true, null, 900, '{"products": 5800}'::jsonb, 1, null);
  perform pg_temp.ok((select last_error is null and last_error_at is null from public.gw_status where dataset = 'snapshot'), 'a later success clears the error');
  begin perform public.gw_record_run(d, 'maybe', true, null, 1, null, 1, null); exception when others then failed := true; end;
  perform pg_temp.ok(failed, 'an unknown mode is refused');
  perform public.gw_record_run(d, 'shadow', true, null, 10, '{"products": 3000000000}'::jsonb, 1, null);
  perform pg_temp.ok((select row_count from public.gw_status where dataset = 'products') = 2147483647, 'an absurd row count is capped, not an overflow error');
end $t$;

-- 5. The comparison helper.
do $t$ declare r jsonb;
begin
  r := public.gw_compare_rows('{"a":{"n":1.000,"s":"x","d":null,"only":1},"b":{"n":5},"g":{"n":1}}'::jsonb,
                              '{"a":{"n":1.004,"s":"x","d":null},"b":{"n":5.01},"l":{"n":1}}'::jsonb);
  perform pg_temp.ok((r ->> 'gateway_rows')::int = 3 and (r ->> 'live_rows')::int = 3 and (r ->> 'matched')::int = 2, 'compare counts rows and matches');
  perform pg_temp.ok((r ->> 'only_in_gateway')::int = 1 and r -> 'sample_only_in_gateway' = '["g"]'::jsonb, 'compare lists a key only in the gateway');
  perform pg_temp.ok((r ->> 'only_in_live')::int = 1 and r -> 'sample_only_in_live' = '["l"]'::jsonb, 'compare lists a key only in the live data');
  perform pg_temp.ok(r -> 'field_differences' = '{"n": 1}'::jsonb, 'a 0.004 difference is ignored, a 0.01 difference is reported, a field missing on one side is ignored, null equals null');
  perform pg_temp.ok((r ->> 'rows_with_differences')::int = 1 and r -> 'sample_differences' -> 0 ->> 'key' = 'b', 'compare reports the row that differs');
  r := public.gw_compare_rows(null, null);
  perform pg_temp.ok((r ->> 'gateway_rows')::int = 0 and (r ->> 'matched')::int = 0, 'compare accepts empty input');
end $t$;

-- 6. Shadow mode compares and writes nothing live.
do $t$ declare
  d uuid := public.gw_register_device('shadow-dev', repeat('e', 64));
  r jsonb; failed boolean; live_before int; log_before int; pay_before int; n int;
begin
  insert into public.inventory_products (code, name, qty, price, company, net_qty_30_days) values
    ('P1', 'Syrup', 10, 55.5, 'Acme', 3), ('P2', 'Tablet', 4, 12, 'Acme', 0), ('P3', 'Only live', 1, 1, 'Acme', 0);
  insert into public.inventory_products (code, name, qty, active) values ('P4', 'Removed', 7, false);
  insert into public.sales_payment_summary (sale_day, cash_sale, card_sale, credit_sale, total_sale) values ('2026-12-07', 100, 20, 5, 125);
  select count(*) into live_before from public.inventory_products;
  select count(*) into log_before from public.inventory_sync_log;
  select count(*) into pay_before from public.sales_payment_summary;

  r := public.gw_shadow_report_body(jsonb_build_object(
    'meta', jsonb_build_object('device_id', d, 'extracted_at_utc', '2026-12-07T08:45:00Z'),
    'products', jsonb_build_array(
      jsonb_build_object('code', 'P1', 'name', 'Syrup', 'qty', 11, 'price', 55.5, 'company', 'Acme', 'net_qty_30_days', 3),
      jsonb_build_object('code', 'P2', 'name', 'Tablet', 'qty', 4, 'price', 12, 'company', 'Acme'),
      jsonb_build_object('code', 'P2', 'name', 'Tablet', 'qty', 4, 'price', 12, 'company', 'Acme'),
      jsonb_build_object('code', 'P4', 'name', 'Removed', 'qty', 7),
      jsonb_build_object('code', '  ', 'name', 'Blank code')),
    'payment_summary', '[{"sale_day":"2026-12-07","cash_sale":100,"card_sale":25,"credit_sale":5,"total_sale":130}]'::jsonb));
  perform pg_temp.ok((r ->> 'ok')::boolean and r ->> 'report_id' is not null, 'shadow returns ok and a report id');
  perform pg_temp.ok((r #>> '{headline,products,gateway_rows}')::int = 3, 'duplicate codes count once and blank codes are ignored (3 rows)');
  perform pg_temp.ok((r #>> '{headline,products,live_rows}')::int = 3, 'the live side counts active products only (P1, P2, P3)');
  perform pg_temp.ok((r #>> '{headline,products,only_in_gateway}')::int = 1 and (r #>> '{headline,products,only_in_live}')::int = 1, 'P4 (inactive live) is only in the gateway; P3 is only in live');
  perform pg_temp.ok(r #> '{headline,products,field_differences}' = '{"qty": 1}'::jsonb, 'only P1 quantity differs');
  perform pg_temp.ok(r #> '{headline,payment_summary,field_differences}' = '{"card_sale": 1, "total_sale": 1}'::jsonb, 'payment card and total differ');
  perform pg_temp.ok(r #> '{headline,products}' ? 'sample_differences' = false, 'the answer to the caller carries no samples');
  perform pg_temp.ok((select summary #>> '{products,sample_differences,0,key}' from public.gw_shadow_report where id = (r ->> 'report_id')::uuid) = 'P1', 'the saved report carries the samples');
  perform pg_temp.ok((select device_id = d and extracted_at = '2026-12-07T08:45:00Z'::timestamptz from public.gw_shadow_report where id = (r ->> 'report_id')::uuid), 'the report records the device and extraction time');

  perform pg_temp.ok((select count(*) from public.inventory_products) = live_before, 'shadow wrote nothing to inventory_products');
  perform pg_temp.ok((select count(*) from public.inventory_sync_log) = log_before, 'shadow wrote nothing to inventory_sync_log');
  perform pg_temp.ok((select count(*) from public.sales_payment_summary) = pay_before and (select card_sale from public.sales_payment_summary) = 20, 'shadow changed no payment row');
  perform pg_temp.ok((select qty from public.inventory_products where code = 'P1') = 10, 'shadow left the live quantity as it was');

  r := public.gw_shadow_report_body(jsonb_build_object('meta', jsonb_build_object('device_id', gen_random_uuid(), 'extracted_at_utc', 'garbage'),
         'products', jsonb_build_array(jsonb_build_object('code', 'P1', 'name', 'Syrup'))));
  perform pg_temp.ok((select device_id is null and extracted_at is null from public.gw_shadow_report where id = (r ->> 'report_id')::uuid), 'an unknown device id or unreadable time is stored as null, not an error');

  failed := false; begin perform public.gw_shadow_report_body('[]'::jsonb); exception when others then failed := true; end;
  perform pg_temp.ok(failed, 'a body that is not an object is refused');
  failed := false; begin perform public.gw_shadow_report_body('{"products": []}'::jsonb); exception when others then failed := true; end;
  perform pg_temp.ok(failed, 'an empty products array is refused');
  failed := false; begin perform public.gw_shadow_report_body('{"meta": 5, "products": [{"code":"a","name":"b"}]}'::jsonb); exception when others then failed := true; end;
  perform pg_temp.ok(failed, 'a meta that is not an object is refused');

  -- only the latest 500 reports are kept
  insert into public.gw_shadow_report (created_at, summary) select now() - (g || ' minutes')::interval, '{}'::jsonb from generate_series(1, 520) g;
  perform public.gw_shadow_report_body('{"products": [{"code":"a","name":"b"}]}'::jsonb);
  select count(*) into n from public.gw_shadow_report;
  perform pg_temp.ok(n = 500, 'old shadow reports are pruned to 500 (found ' || n || ')');
end $t$;
rollback;
