-- 0506 (STR): str_received_value(p_date), an INTERNAL read for Sales' Daily Check List auto-fill (docs/MODULES.md 8).
--
-- The value of stock RECEIVED into Bahria Town on one calendar day: the sum of receive_qty x product_price over STRs with
-- direction = 'in', receive_status = 'Received' and receive_date = p_date. The caller passes the receive date itself
-- (Sales' door passes the check list date minus 1). Selling price is the basis, the same as the stock figures on Home.
-- Outward transfers (direction = 'out') are left out on purpose, to match what staff count today.
--
-- Live headers win. An archived STR counts only when no live header has the same str_id, the way str_cost_by_code does,
-- so an STR that exists in both places is never counted twice. A null receive quantity counts as 0 (price is never null).
-- Returns { value, str_count, line_count }. The value is NOT rounded here; Sales rounds for the form.
--
-- Internal only, like closing_ops_summary (0227): not callable from the browser. Sales' own door function checks the
-- caller's permission and calls this one.
create or replace function public.str_received_value(p_date date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_value numeric; v_strs int; v_lines int;
begin
  if p_date is null then return jsonb_build_object('value', 0, 'str_count', 0, 'line_count', 0); end if;
  select coalesce(sum(x.qty * x.price), 0), count(distinct x.str_id), count(*)
    into v_value, v_strs, v_lines
  from (
    select h.str_id, coalesce(l.receive_qty, 0) as qty, coalesce(l.product_price, 0) as price
    from public.str_headers h
    join public.str_line_items l on l.str_id = h.str_id
    where h.direction = 'in' and h.receive_status = 'Received' and h.receive_date = p_date
    union all
    select ah.str_id, coalesce(a.receive_qty, 0), coalesce(a.product_price, 0)
    from public.str_archive_headers ah
    join public.str_archive_lines a on a.str_id = ah.str_id
    where ah.direction = 'in' and ah.receive_status = 'Received' and ah.receive_date = p_date
      and not exists (select 1 from public.str_headers h where h.str_id = ah.str_id)
  ) x;
  return jsonb_build_object('value', v_value, 'str_count', v_strs, 'line_count', v_lines);
end $$;
revoke all on function public.str_received_value(date) from public, anon, authenticated;
