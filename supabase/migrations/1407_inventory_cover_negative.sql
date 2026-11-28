-- 1407_inventory_cover_negative: Home shows the value of NEGATIVE stock.
-- inventory_cover_summary() only counted stock above zero, so products sitting below zero (usually a receipt not yet entered, or a
-- wrong pack size) were invisible on Home. This adds one key, 'negative': { count, value } where value is the sum of qty x price over
-- active products with qty < 0 (a negative number). Nothing else in the answer changes, so every existing reader keeps working
-- (Action Centre, Business intelligence, task rules). Grants are unchanged by create or replace.
-- NOT YET RUN against PostgreSQL: run bash supabase/tests/run.sh before applying it to the live project.

create or replace function public.inventory_cover_summary(p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.has_perm('inventory.view') then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
    'asOf', p_now,
    'window', jsonb_build_object('reorderDays', 60, 'coverDays', 30, 'notSoldDays', 60),
    'stockValue', round(coalesce(sum(case when q.qty > 0 then q.qty * q.price end), 0)::numeric, 2),
    'reorder', jsonb_build_object('count', count(*) filter (where q.is_reorder),
                                  'value', round(coalesce(sum(q.reorder_units * q.price) filter (where q.is_reorder), 0)::numeric, 2)),
    'notSold', jsonb_build_object('count', count(*) filter (where q.never or q.dead),
                                  'value', round(coalesce(sum(q.whole_qty * q.price) filter (where q.never or q.dead), 0)::numeric, 2)),
    'excess', jsonb_build_object('count', count(*) filter (where q.is_excess),
                                 'value', round(coalesce(sum(q.excess_qty * q.price) filter (where q.is_excess), 0)::numeric, 2)),
    'negative', jsonb_build_object('count', count(*) filter (where q.qty < 0),
                                   'value', round(coalesce(sum(q.qty * q.price) filter (where q.qty < 0), 0)::numeric, 2))
  ) into v
  from (
    select s.qty, s.price, s.whole_qty, s.excess_qty,
      (s.n60 > 0 and s.qty / (s.n60 / 60) < 30) as is_reorder,
      case when s.n60 > 0 then greatest(0, ceil((s.n60 / 60) * 30 - s.qty)) else 0 end as reorder_units,
      (s.pack is not null and s.whole_qty > 0 and s.sold is null and s.rec_days is not null and s.rec_days > 60) as never,
      (s.pack is not null and s.whole_qty > 0 and s.sold is not null and s.sale_days > 60 and s.rec_days is not null and s.rec_days > 60) as dead,
      (s.n90 > 0 and s.excess_qty > 0 and s.qty >= 4 and (s.age_days is null or s.age_days >= 90) and s.qty / (s.n90 / 90) >= 200) as is_excess
    from (
      select p.qty::float8 as qty, p.price::float8 as price, p.net_qty_60_days::float8 as n60, p.net_qty_90_days::float8 as n90, p.last_sale_date as sold,
        case when p.pack_valid and p.conversion_factor > 0 then p.conversion_factor::float8 end as pack,
        case when p.pack_valid and p.conversion_factor > 0 then floor(p.qty::float8 / p.conversion_factor::float8) * p.conversion_factor::float8 else 0 end as whole_qty,
        p.qty::float8 - ((p.net_qty_90_days::float8 / 90) * 100) as excess_qty,
        floor(extract(epoch from (p_now - (p.last_receive_date::timestamp at time zone 'UTC'))) / 86400) as rec_days,
        floor(extract(epoch from (p_now - (p.last_sale_date::timestamp at time zone 'UTC'))) / 86400) as sale_days,
        floor(extract(epoch from (p_now - (p.creation_date::timestamp at time zone 'UTC'))) / 86400) as age_days
      from public.inventory_products p
      where p.active
    ) s
  ) q;
  return v;
end $$;
