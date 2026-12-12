-- Tests for 0019_checklist_autofill (Sales door over the STR and Inventory internal reads). All figures and codes are invented.
\set ON_ERROR_STOP on
begin;
create function pg_temp.as_user(uid uuid, lvl text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', lvl, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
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

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000b1','j@t'),('00000000-0000-0000-0000-0000000000b2','f@t');
select public.bootstrap_first_admin('00000000-0000-0000-0000-0000000000a1','owner','Test Owner');
insert into public.staff(id, full_name) values ('10000000-0000-0000-0000-000000000001','No Perm'),('10000000-0000-0000-0000-000000000002','Filler');
insert into public.profiles(user_id, staff_id, username, role_template) values
  ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','noperm','junior'),
  ('00000000-0000-0000-0000-0000000000b2','10000000-0000-0000-0000-000000000002','filler','junior');
-- the filler may fill the check list and holds neither str.view nor inventory.view
insert into public.user_permissions(user_id, perm_key, effect) values ('00000000-0000-0000-0000-0000000000b2','checklist.fill','grant');

do $t$ declare
  d date := (now() at time zone 'Asia/Karachi')::date; sd date := d - 1; r jsonb;
  filler uuid := '00000000-0000-0000-0000-0000000000b2';
begin
  -- who may call it
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
  perform pg_temp.fails(format($q$select public.checklist_autofill(%L)$q$, d), 'a person without checklist.fill is refused', '42501');
  reset role;
  set local role anon;
  perform pg_temp.fails(format($q$select public.checklist_autofill(%L)$q$, d), 'anon is refused', '42501');
  reset role;
  perform pg_temp.as_user(filler);
  perform pg_temp.fails($q$select public.checklist_autofill(null)$q$, 'a null date is refused', 'bad request');
  perform pg_temp.fails(format($q$select public.checklist_autofill(%L)$q$, d + 5), 'a date far ahead is refused', 'bad request');
  reset role;
  perform pg_temp.ok((select provolatile from pg_proc where proname = 'checklist_autofill') = 's', 'the door is read-only (stable)');

  -- nothing exists yet: every source says so, no field is made up
  perform pg_temp.as_user(filler);
  r := public.checklist_autofill(d);
  reset role;
  perform pg_temp.ok(r->>'saleDate' = sd::text, 'the sale day is the check list date minus 1');
  perform pg_temp.ok(r->'sources'->'sales'->>'status' = 'missing' and (r->'sources'->'sales'->>'reason') = 'Sale report for ' || to_char(sd, 'DD Mon') || ' not entered yet', 'no sale report: status missing with a reason naming the day');
  perform pg_temp.ok(r->'sources'->'stock'->>'status' = 'missing', 'no successful stock sync: stock is missing');
  perform pg_temp.ok(r->'sources'->'receive'->>'status' = 'ok' and (r->'fields'->>'s_receive')::numeric = 0 and (r->'sources'->'receive'->>'strCount')::int = 0, 'no STRs received: 0 from 0 STRs');
  perform pg_temp.ok(not (r->'fields' ? 's_cashsale') and not (r->'fields' ? 's_closing'), 'a missing source leaves its fields out');

  -- sale report for the sale day
  insert into public.daily_sales (business_date, total) values (sd, 124700.55);
  insert into public.daily_sale_lines (business_date, method_code, amount) values
    (sd, 'cash_sale', 100000), (sd, 'bank_alfalah', 20000.40), (sd, 'cash_returns', 1500),
    (sd, 'pso', 5000.30), (sd, 'askari_bank', 2000.35), (sd, 'pso_returns', 800.50);
  -- STRs received on the sale day: 3 x 100.25 + 2 x 50 = 400.75; an outward one is ignored
  insert into public.str_headers (str_id, str_number, dispatch_status, receive_status, str_status, str_date, receive_date, direction) values
    (901, 'AF-IN', 'Dispatched', 'Received', 'Open', sd - 2, sd, 'in'),
    (902, 'AF-OUT', 'Dispatched', 'Received', 'Open', sd - 2, sd, 'out');
  insert into public.str_line_items (str_id, str_item_id, product_code, product_name, receive_qty, product_price) values
    (901, 1, 'P1', 'Syrup', 3, 100.25), (901, 2, 'P2', 'Tablet', 2, 50), (902, 1, 'P3', 'Out', 9, 999);
  -- stock: 10 x 25.5 above zero, -4 x 12.5 below; the last good sync is 5 hours old
  insert into public.inventory_products (code, name, qty, price) values ('AF-POS', 'Positive', 10, 25.50), ('AF-NEG', 'Negative', -4, 12.50);
  insert into public.inventory_sync_log (synced_at, status, item_count) values (now() - interval '5 hours', 'ok', 2), (now() - interval '10 minutes', 'failed', 0);

  perform pg_temp.as_user(filler);
  r := public.checklist_autofill(d);
  reset role;
  perform pg_temp.ok((r->'fields'->>'s_cashsale')::numeric = 118500, 'cash sale = Cash and Banks adds minus Cash Returns, whole rupees (118500.40 -> 118500)');
  perform pg_temp.ok((r->'fields'->>'s_cashreturn')::numeric = 1500, 'cash return = the Cash Returns total, positive');
  perform pg_temp.ok((r->'fields'->>'s_creditsale')::numeric = 6200, 'credit sale = Credit Clients adds minus subs, whole rupees (6200.15 -> 6200)');
  perform pg_temp.ok((r->'fields'->>'s_creditreturn')::numeric = 801, 'credit return = the Credit Clients sub total, positive, rounded (800.50 -> 801)');
  perform pg_temp.ok((r->'sources'->'sales'->>'netMatches')::boolean and (r->'sources'->'sales'->>'netDiff')::numeric = -0.55 and (r->'sources'->'sales'->>'reportTotal')::numeric = 124700.55, 'net total check: within 1 rupee of the report total');
  perform pg_temp.ok((r->'fields'->>'s_receive')::numeric = 401 and (r->'sources'->'receive'->>'strCount')::int = 1, 'stock received = incoming Received STRs of the sale day, outward ignored (400.75 -> 401)');
  perform pg_temp.ok(r->'sources'->'stock'->>'status' = 'stale' and (r->'sources'->'stock'->>'ageMinutes')::int between 299 and 301, 'a 5 hour old stock sync is stale (the failed later one does not count)');
  perform pg_temp.ok((r->'sources'->'stock'->>'reason') = 'Stock data last synced 5 hours ago', 'the stale reason says how old');
  perform pg_temp.ok((r->'fields'->>'s_closing')::numeric = 255 and (r->'fields'->>'s_negstock')::numeric = -50, 'a stale source still gives its values; negative stock stays negative');
  perform pg_temp.ok((r->'sources'->'stock'->>'negativeCount')::int = 1, 'the negative item count is carried');

  -- fresh sync: ok
  insert into public.inventory_sync_log (synced_at, status, item_count) values (now() - interval '20 minutes', 'ok', 2);
  perform pg_temp.as_user(filler);
  r := public.checklist_autofill(d);
  reset role;
  perform pg_temp.ok(r->'sources'->'stock'->>'status' = 'ok' and not (r->'sources'->'stock' ? 'reason'), 'a recent sync is ok, with no warning');

  -- a report whose parts do not add up to its total is flagged, not hidden
  update public.daily_sales set total = 130000 where business_date = sd;
  perform pg_temp.as_user(filler);
  r := public.checklist_autofill(d);
  reset role;
  perform pg_temp.ok(not (r->'sources'->'sales'->>'netMatches')::boolean and (r->'sources'->'sales'->>'netDiff')::numeric = -5300, 'a total that does not match is flagged with the difference');

  -- the filler can read nothing behind the door directly, and the door saved nothing
  perform pg_temp.as_user(filler);
  perform pg_temp.fails($q$select public.str_received_value(current_date)$q$, 'the filler cannot call the STR read directly', '42501');
  perform pg_temp.fails($q$select public.inventory_stock_totals()$q$, 'the filler cannot call the Inventory read directly', '42501');
  reset role;
  perform pg_temp.ok((select count(*) from public.checklist_days) = 0, 'the door saves nothing');

  -- one source failing never blocks the others
  alter table public.str_headers rename to str_headers_gone;
  perform pg_temp.as_user(filler);
  r := public.checklist_autofill(d);
  reset role;
  perform pg_temp.ok(r->'sources'->'receive'->>'status' = 'failed' and not (r->'fields' ? 's_receive'), 'STR failing: that source says failed and gives no value');
  perform pg_temp.ok(r->'sources'->'sales'->>'status' = 'ok' and r->'sources'->'stock'->>'status' = 'ok' and (r->'fields'->>'s_closing')::numeric = 255, 'the other sources still answer');
end $t$;
rollback;
