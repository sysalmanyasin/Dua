-- 1502_gw_shadow_compare.sql — Candela Gateway, Phase 1: shadow mode.
-- In shadow mode the gateway posts its snapshot but NOTHING in the live inventory tables is written (the Dropbox sync stays the
-- only live writer). The snapshot is compared, read-only, against what the live tables hold now, and only the comparison is saved
-- in gw_shadow_report: row counts, keys present on one side only, which fields differ and by how many rows, and a few sample values.
-- Two functions:
--   gw_compare_rows(gateway, live)  internal: compares two jsonb objects of the form { key: { field: value, ... } }
--   gw_shadow_report_body(jsonb)    the entry point: ONE unnamed jsonb parameter (the same body shape as inventory_apply_sync_body,
--                                   so PostgREST does not re-parse the 6.7 MB document; see 0307). Service role only.
-- Both are security definer with a pinned search_path; execute is revoked from public, anon, authenticated (KI-1).

create function public.gw_compare_rows(p_gateway jsonb, p_live jsonb)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with g as (select key, value from jsonb_each(coalesce(p_gateway, '{}'::jsonb))),
       l as (select key, value from jsonb_each(coalesce(p_live, '{}'::jsonb))),
       only_g as (select g.key from g where not exists (select 1 from l where l.key = g.key)),
       only_l as (select l.key from l where not exists (select 1 from g where g.key = l.key)),
       d as (
         select g.key, f.k as field, g.value -> f.k as gv, l.value -> f.k as lv
           from g
           join l on l.key = g.key
           cross join lateral jsonb_object_keys(g.value) as f(k)
          where l.value ? f.k
            and not (case when jsonb_typeof(g.value -> f.k) = 'number' and jsonb_typeof(l.value -> f.k) = 'number'
                          then abs(((g.value -> f.k) #>> '{}')::numeric - ((l.value -> f.k) #>> '{}')::numeric) <= 0.005
                          else (g.value -> f.k) = (l.value -> f.k) end)),
       by_field as (select field, count(*) as n from d group by field)
  select jsonb_build_object(
    'gateway_rows', (select count(*) from g),
    'live_rows', (select count(*) from l),
    'matched', (select count(*) from g join l on l.key = g.key),
    'only_in_gateway', (select count(*) from only_g),
    'only_in_live', (select count(*) from only_l),
    'sample_only_in_gateway', coalesce((select jsonb_agg(key) from (select key from only_g order by key limit 10) s), '[]'::jsonb),
    'sample_only_in_live', coalesce((select jsonb_agg(key) from (select key from only_l order by key limit 10) s), '[]'::jsonb),
    'rows_with_differences', (select count(distinct key) from d),
    'field_differences', coalesce((select jsonb_object_agg(field, n) from by_field), '{}'::jsonb),
    'sample_differences', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'field', field, 'gateway', gv, 'live', lv))
                                      from (select * from d order by key, field limit 10) s), '[]'::jsonb));
$$;

create function public.gw_shadow_report_body(jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_meta jsonb := coalesce($1 -> 'meta', '{}'::jsonb);
  v_device uuid;
  v_extracted timestamptz;
  v_g jsonb; v_l jsonb;
  v_products jsonb; v_pay jsonb; v_credit jsonb; v_hdr jsonb; v_lines jsonb;
  v_summary jsonb; v_headline jsonb; v_id uuid;
begin
  if jsonb_typeof($1) is distinct from 'object' then
    raise exception 'shadow body must be a JSON object' using errcode = '22023';
  end if;
  if jsonb_typeof(v_meta) is distinct from 'object' then
    raise exception 'shadow body meta must be a JSON object' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof($1 -> 'products'), '') <> 'array' or jsonb_array_length($1 -> 'products') = 0 then
    raise exception 'products array is empty or missing' using errcode = '22023';
  end if;
  begin v_device := nullif(v_meta ->> 'device_id', '')::uuid; exception when others then v_device := null; end;
  if v_device is not null and not exists (select 1 from public.gw_devices where id = v_device) then v_device := null; end if;
  begin v_extracted := nullif(v_meta ->> 'extracted_at_utc', '')::timestamptz; exception when others then v_extracted := null; end;

  -- products: one row per code (the last one in the body wins, like inventory_apply_sync), blank codes ignored; live side = active rows
  select coalesce(jsonb_object_agg(a.code, a.doc), '{}'::jsonb) into v_g from (
    select distinct on (t.code) t.code, jsonb_build_object(
      'name', t.name, 'qty', coalesce(t.qty, 0), 'price', coalesce(t.price, 0),
      'company', coalesce(t.company, 'Unassigned Manufacturer'), 'generic', coalesce(t.generic, ''),
      'supplier', coalesce(t.supplier, 'Unassigned Supplier'), 'conversion_factor', coalesce(nullif(t.conversion_factor, 0), 1),
      'creation_date', t.creation_date, 'last_receive_date', t.last_receive_date, 'last_sale_date', t.last_sale_date,
      'net_qty_today', coalesce(t.net_qty_today, 0), 'net_qty_30_days', coalesce(t.net_qty_30_days, 0),
      'net_qty_60_days', coalesce(t.net_qty_60_days, 0), 'net_qty_90_days', coalesce(t.net_qty_90_days, 0),
      'sale_value_incl_tax_today', coalesce(t.sale_value_incl_tax_today, 0), 'sale_value_incl_tax_30_days', coalesce(t.sale_value_incl_tax_30_days, 0),
      'sale_value_incl_tax_60_days', coalesce(t.sale_value_incl_tax_60_days, 0), 'sale_value_incl_tax_90_days', coalesce(t.sale_value_incl_tax_90_days, 0),
      'sale_value_excl_tax_today', coalesce(t.sale_value_excl_tax_today, 0), 'sale_value_excl_tax_30_days', coalesce(t.sale_value_excl_tax_30_days, 0),
      'sale_value_excl_tax_60_days', coalesce(t.sale_value_excl_tax_60_days, 0), 'sale_value_excl_tax_90_days', coalesce(t.sale_value_excl_tax_90_days, 0),
      'tax_percent', coalesce(t.tax_percent, 0), 'is_taxable', coalesce(t.is_taxable, false)) as doc
    from (
      select btrim(x.code) as code, x.name, x.qty, x.price, x.company, x.generic, x.supplier, x.conversion_factor,
             x.creation_date, x.last_receive_date, x.last_sale_date,
             x.net_qty_today, x.net_qty_30_days, x.net_qty_60_days, x.net_qty_90_days,
             x.sale_value_incl_tax_today, x.sale_value_incl_tax_30_days, x.sale_value_incl_tax_60_days, x.sale_value_incl_tax_90_days,
             x.sale_value_excl_tax_today, x.sale_value_excl_tax_30_days, x.sale_value_excl_tax_60_days, x.sale_value_excl_tax_90_days,
             x.tax_percent, x.is_taxable, row_number() over () as rn
        from jsonb_to_recordset($1 -> 'products') as x(
          code text, name text, qty numeric, price numeric, company text, generic text, supplier text, conversion_factor numeric,
          creation_date date, last_receive_date date, last_sale_date date,
          net_qty_today numeric, net_qty_30_days numeric, net_qty_60_days numeric, net_qty_90_days numeric,
          sale_value_incl_tax_today numeric, sale_value_incl_tax_30_days numeric, sale_value_incl_tax_60_days numeric, sale_value_incl_tax_90_days numeric,
          sale_value_excl_tax_today numeric, sale_value_excl_tax_30_days numeric, sale_value_excl_tax_60_days numeric, sale_value_excl_tax_90_days numeric,
          tax_percent numeric, is_taxable boolean)
       where btrim(coalesce(x.code, '')) <> ''
    ) t
    order by t.code, t.rn desc
  ) a;
  select coalesce(jsonb_object_agg(a.code, a.doc), '{}'::jsonb) into v_l from (
    select distinct on (p.code) p.code, jsonb_build_object(
      'name', p.name, 'qty', p.qty, 'price', p.price, 'company', p.company, 'generic', p.generic, 'supplier', p.supplier,
      'conversion_factor', p.conversion_factor, 'creation_date', p.creation_date, 'last_receive_date', p.last_receive_date,
      'last_sale_date', p.last_sale_date, 'net_qty_today', p.net_qty_today, 'net_qty_30_days', p.net_qty_30_days,
      'net_qty_60_days', p.net_qty_60_days, 'net_qty_90_days', p.net_qty_90_days,
      'sale_value_incl_tax_today', p.sale_value_incl_tax_today, 'sale_value_incl_tax_30_days', p.sale_value_incl_tax_30_days,
      'sale_value_incl_tax_60_days', p.sale_value_incl_tax_60_days, 'sale_value_incl_tax_90_days', p.sale_value_incl_tax_90_days,
      'sale_value_excl_tax_today', p.sale_value_excl_tax_today, 'sale_value_excl_tax_30_days', p.sale_value_excl_tax_30_days,
      'sale_value_excl_tax_60_days', p.sale_value_excl_tax_60_days, 'sale_value_excl_tax_90_days', p.sale_value_excl_tax_90_days,
      'tax_percent', p.tax_percent, 'is_taxable', p.is_taxable) as doc
    from public.inventory_products p
    where p.active and btrim(p.code) <> ''
    order by p.code, p.id
  ) a;
  v_products := public.gw_compare_rows(v_g, v_l);

  -- payment summary: key = day
  select coalesce(jsonb_object_agg(x.sale_day::text, jsonb_build_object('cash_sale', coalesce(x.cash_sale, 0), 'card_sale', coalesce(x.card_sale, 0),
           'credit_sale', coalesce(x.credit_sale, 0), 'total_sale', coalesce(x.total_sale, 0))), '{}'::jsonb) into v_g
    from jsonb_to_recordset(coalesce($1 -> 'payment_summary', '[]'::jsonb)) as x(sale_day date, cash_sale numeric, card_sale numeric, credit_sale numeric, total_sale numeric)
   where x.sale_day is not null;
  select coalesce(jsonb_object_agg(s.sale_day::text, jsonb_build_object('cash_sale', s.cash_sale, 'card_sale', s.card_sale,
           'credit_sale', s.credit_sale, 'total_sale', s.total_sale)), '{}'::jsonb) into v_l from public.sales_payment_summary s;
  v_pay := public.gw_compare_rows(v_g, v_l);

  -- credit by customer: key = day | customer (amounts added up on both sides, so a repeated customer cannot fake a difference)
  select coalesce(jsonb_object_agg(k.key, jsonb_build_object('credit_amount', k.amt, 'receipt_count', k.cnt)), '{}'::jsonb) into v_g from (
    select x.sale_day::text || '|' || coalesce(x.customer_name, '') as key, sum(coalesce(x.credit_amount, 0)) as amt, sum(coalesce(x.receipt_count, 0)) as cnt
      from jsonb_to_recordset(coalesce($1 -> 'credit_by_customer', '[]'::jsonb)) as x(sale_day date, customer_name text, credit_amount numeric, receipt_count numeric)
     where x.sale_day is not null group by 1) k;
  select coalesce(jsonb_object_agg(k.key, jsonb_build_object('credit_amount', k.amt, 'receipt_count', k.cnt)), '{}'::jsonb) into v_l from (
    select c.sale_day::text || '|' || c.customer_name as key, sum(c.credit_amount) as amt, sum(c.receipt_count) as cnt
      from public.sales_credit_by_customer c group by 1) k;
  v_credit := public.gw_compare_rows(v_g, v_l);

  -- STR headers: key = str_id
  select coalesce(jsonb_object_agg(x.str_id::text, jsonb_build_object('str_number', coalesce(x.str_number, ''), 'str_status', coalesce(x.str_status, ''),
           'str_date', x.str_date, 'dispatched_date', x.dispatched_date, 'dispatch_status', coalesce(x.dispatch_status, ''),
           'receive_date', x.receive_date, 'receive_status', coalesce(x.receive_status, ''), 'dispatch_shop_id', x.dispatch_shop_id,
           'receive_shop_id', x.receive_shop_id, 'direction', coalesce(x.direction, ''), 'comments', coalesce(x.comments, ''))), '{}'::jsonb) into v_g
    from jsonb_to_recordset(coalesce($1 -> 'str_headers', '[]'::jsonb)) as x(
      str_id bigint, str_number text, str_status text, str_date date, dispatched_date date, dispatch_status text, receive_date date,
      receive_status text, dispatch_shop_id integer, receive_shop_id integer, direction text, comments text)
   where x.str_id is not null;
  select coalesce(jsonb_object_agg(h.str_id::text, jsonb_build_object('str_number', h.str_number, 'str_status', h.str_status,
           'str_date', h.str_date, 'dispatched_date', h.dispatched_date, 'dispatch_status', h.dispatch_status,
           'receive_date', h.receive_date, 'receive_status', h.receive_status, 'dispatch_shop_id', h.dispatch_shop_id,
           'receive_shop_id', h.receive_shop_id, 'direction', h.direction, 'comments', h.comments)), '{}'::jsonb) into v_l from public.str_headers h;
  v_hdr := public.gw_compare_rows(v_g, v_l);

  -- STR line items: key = str_id / str_item_id
  select coalesce(jsonb_object_agg(x.str_id::text || '/' || x.str_item_id::text, jsonb_build_object('product_code', coalesce(x.product_code, ''),
           'str_qty', coalesce(x.str_qty, 0), 'dispatch_qty', x.dispatch_qty, 'receive_qty', x.receive_qty, 'net_dispatch_qty', x.net_dispatch_qty,
           'product_price', coalesce(x.product_price, 0), 'cost_price', coalesce(x.cost_price, 0))), '{}'::jsonb) into v_g
    from jsonb_to_recordset(coalesce($1 -> 'str_line_items', '[]'::jsonb)) as x(
      str_id bigint, str_item_id integer, product_code text, str_qty numeric, dispatch_qty numeric, receive_qty numeric,
      net_dispatch_qty numeric, product_price numeric, cost_price numeric)
   where x.str_id is not null and x.str_item_id is not null;
  select coalesce(jsonb_object_agg(i.str_id::text || '/' || i.str_item_id::text, jsonb_build_object('product_code', i.product_code,
           'str_qty', i.str_qty, 'dispatch_qty', i.dispatch_qty, 'receive_qty', i.receive_qty, 'net_dispatch_qty', i.net_dispatch_qty,
           'product_price', i.product_price, 'cost_price', i.cost_price)), '{}'::jsonb) into v_l from public.str_line_items i;
  v_lines := public.gw_compare_rows(v_g, v_l);

  v_summary := jsonb_build_object('products', v_products, 'payment_summary', v_pay, 'credit_by_customer', v_credit,
                                  'str_headers', v_hdr, 'str_line_items', v_lines);
  insert into public.gw_shadow_report (device_id, extracted_at, summary) values (v_device, v_extracted, v_summary) returning id into v_id;
  -- keep the latest 500 reports
  delete from public.gw_shadow_report where id in (select id from public.gw_shadow_report order by created_at desc, id offset 500);

  v_headline := jsonb_build_object(
    'products', v_products - 'sample_only_in_gateway' - 'sample_only_in_live' - 'sample_differences',
    'payment_summary', v_pay - 'sample_only_in_gateway' - 'sample_only_in_live' - 'sample_differences',
    'credit_by_customer', v_credit - 'sample_only_in_gateway' - 'sample_only_in_live' - 'sample_differences',
    'str_headers', v_hdr - 'sample_only_in_gateway' - 'sample_only_in_live' - 'sample_differences',
    'str_line_items', v_lines - 'sample_only_in_gateway' - 'sample_only_in_live' - 'sample_differences');
  return jsonb_build_object('ok', true, 'report_id', v_id, 'headline', v_headline);
end $$;

revoke all on function public.gw_compare_rows(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.gw_shadow_report_body(jsonb) from public, anon, authenticated;
grant execute on function public.gw_shadow_report_body(jsonb) to service_role;

comment on function public.gw_shadow_report_body(jsonb) is
  'Shadow-mode comparison of a gateway snapshot against the live inventory tables. Writes only gw_shadow_report. Single unnamed jsonb parameter. Service role only.';
