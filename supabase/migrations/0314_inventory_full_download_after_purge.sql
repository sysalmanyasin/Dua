-- 0314: a phone can build a first copy of the products after the daily purge (found on a real phone, 13 Dec 2026).
--
-- The problem: inventory_prune() (daily) deletes tombstones older than 30 days and remembers the highest counter it removed in
-- inventory_sync_state.purged_through_stock / _sales. inventory_changes_stock / _sales answer "reset" (start over) to any
-- caller whose counter is above zero and below that point. A phone building its first copy asks page 1 from counter 0, then
-- page 2 from the last counter of page 1, and that counter is below the purge point whenever the purge point is inside the
-- oldest rows. Every first download was therefore refused after its first page of 1,000: the phone kept 1,000 products,
-- showed "Could not refresh", and showed a stock worth about 13 times too low. A phone that was already up to date was not
-- affected, so the fault only appeared for a new phone, a new sign-in (sign-out wipes the copy) or an older copy.
--
-- The fix: both functions take a third argument, p_full (default false). A caller that is building a first copy sends true
-- and the purge-point check is skipped for that caller, because a first copy never held the purged rows, so nothing can be
-- stale. Callers that do not send it (the app deployed before this migration) behave exactly as before. A copy that did
-- hold purged rows is still caught by the app's own count check (local row count must equal activeCount).
-- The grants are re-applied because the signature changes (a new function replaces the old one).

drop function if exists public.inventory_changes_stock(bigint, integer);
drop function if exists public.inventory_changes_sales(bigint, integer);

create function public.inventory_changes_stock(p_since bigint default 0, p_limit integer default 1000, p_full boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_since bigint; v_limit int; v_st public.inventory_sync_state%rowtype;
  v_rows jsonb; v_removed jsonb; v_cnt int; v_next bigint;
  c_cols constant jsonb := '["code","name","qty","price","company","generic","supplier","pack","created","received","sold","packValid"]'::jsonb;
begin
  if not public.has_perm('inventory.search') then raise exception 'not allowed' using errcode = '42501'; end if;
  v_since := greatest(coalesce(p_since, 0), 0);
  v_limit := greatest(1, least(coalesce(p_limit, 1000), 1000));
  select * into v_st from public.inventory_sync_state where id = 1;
  if v_since > v_st.seq_stock or (not coalesce(p_full, false) and v_since > 0 and v_since < v_st.purged_through_stock) then
    return jsonb_build_object('reset', true, 'cols', c_cols, 'rows', '[]'::jsonb, 'removed', '[]'::jsonb, 'next', 0,
                              'done', true, 'seq', v_st.seq_stock, 'activeCount', v_st.active_count);
  end if;
  select coalesce(jsonb_agg(jsonb_build_array(g.code, g.name, g.qty, g.price, g.company, g.generic, g.supplier, g.conversion_factor,
                                              g.creation_date, g.last_receive_date, g.last_sale_date, g.pack_valid) order by g.seq_stock) filter (where g.active), '[]'::jsonb),
         coalesce(jsonb_agg(g.code order by g.seq_stock) filter (where not g.active), '[]'::jsonb),
         count(*), coalesce(max(g.seq_stock), v_since)
    into v_rows, v_removed, v_cnt, v_next
  from (select p.* from public.inventory_products p where p.seq_stock > v_since order by p.seq_stock limit v_limit) g;
  return jsonb_build_object('reset', false, 'cols', c_cols, 'rows', v_rows, 'removed', v_removed, 'next', v_next,
                            'done', v_cnt < v_limit, 'seq', v_st.seq_stock, 'activeCount', v_st.active_count);
end $$;

create function public.inventory_changes_sales(p_since bigint default 0, p_limit integer default 1000, p_full boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_since bigint; v_limit int; v_st public.inventory_sync_state%rowtype;
  v_rows jsonb; v_removed jsonb; v_cnt int; v_next bigint;
  c_cols constant jsonb := '["code","n0","n30","n60","n90","vi0","vi30","vi60","vi90","ve0","ve30","ve60","ve90","tax","taxable"]'::jsonb;
begin
  if not public.has_perm('inventory.view') then raise exception 'not allowed' using errcode = '42501'; end if;
  v_since := greatest(coalesce(p_since, 0), 0);
  v_limit := greatest(1, least(coalesce(p_limit, 1000), 1000));
  select * into v_st from public.inventory_sync_state where id = 1;
  if v_since > v_st.seq_sales or (not coalesce(p_full, false) and v_since > 0 and v_since < v_st.purged_through_sales) then
    return jsonb_build_object('reset', true, 'cols', c_cols, 'rows', '[]'::jsonb, 'removed', '[]'::jsonb, 'next', 0,
                              'done', true, 'seq', v_st.seq_sales, 'activeCount', v_st.active_count);
  end if;
  select coalesce(jsonb_agg(jsonb_build_array(g.code, g.net_qty_today, g.net_qty_30_days, g.net_qty_60_days, g.net_qty_90_days,
                                              g.sale_value_incl_tax_today, g.sale_value_incl_tax_30_days, g.sale_value_incl_tax_60_days, g.sale_value_incl_tax_90_days,
                                              g.sale_value_excl_tax_today, g.sale_value_excl_tax_30_days, g.sale_value_excl_tax_60_days, g.sale_value_excl_tax_90_days,
                                              g.tax_percent, g.is_taxable) order by g.seq_sales) filter (where g.active), '[]'::jsonb),
         coalesce(jsonb_agg(g.code order by g.seq_sales) filter (where not g.active), '[]'::jsonb),
         count(*), coalesce(max(g.seq_sales), v_since)
    into v_rows, v_removed, v_cnt, v_next
  from (select p.* from public.inventory_products p where p.seq_sales > v_since order by p.seq_sales limit v_limit) g;
  return jsonb_build_object('reset', false, 'cols', c_cols, 'rows', v_rows, 'removed', v_removed, 'next', v_next,
                            'done', v_cnt < v_limit, 'seq', v_st.seq_sales, 'activeCount', v_st.active_count);
end $$;

revoke all on function public.inventory_changes_stock(bigint, integer, boolean), public.inventory_changes_sales(bigint, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.inventory_changes_stock(bigint, integer, boolean), public.inventory_changes_sales(bigint, integer, boolean)
  to authenticated;
