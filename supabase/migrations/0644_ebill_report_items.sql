-- The report also returns every item on the listed invoices, so exports can show product-wise detail.
create or replace function public.ebill_report(p_from date, p_to date, p_text text default null, p_status text default null, p_mode text default null, p_max int default 5000) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_max int := least(greatest(coalesce(p_max, 5000), 1), 5000); v_days jsonb; v_rows jsonb; v_total int; v_totals jsonb; v_lines jsonb;
begin
  if not (public.has_perm('ebill.export') or public.has_perm('ebill.manage')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'choose a date range of up to 400 days' using errcode = '22023'; end if;

  select count(*) into v_total from public.ebill_rows(p_from, p_to, p_text, p_status, p_mode);

  select coalesce(jsonb_agg(jsonb_build_object('date', d.business_date, 'count', d.n, 'gross', d.gross, 'discounts', d.disc, 'net', d.net, 'refunded', d.refunded,
           'net_after_refunds', d.net - d.refunded, 'by_mode', d.by_mode) order by d.business_date), '[]'::jsonb) into v_days
    from (select r.business_date, count(*) as n, sum(r.gross_total) as gross, sum(r.discounts) as disc, sum(r.net_total) as net, sum(r.refunded_amount) as refunded,
                 (select coalesce(jsonb_object_agg(m.payment_mode, m.s), '{}'::jsonb) from
                    (select r2.payment_mode, sum(r2.net_total - r2.refunded_amount) as s
                       from public.ebill_rows(p_from, p_to, p_text, p_status, p_mode) r2 where r2.business_date = r.business_date group by r2.payment_mode) m) as by_mode
            from public.ebill_rows(p_from, p_to, p_text, p_status, p_mode) r group by r.business_date) d;

  select jsonb_build_object('count', count(*), 'gross', coalesce(sum(gross_total), 0), 'discounts', coalesce(sum(discounts), 0), 'net', coalesce(sum(net_total), 0),
           'refunded', coalesce(sum(refunded_amount), 0), 'net_after_refunds', coalesce(sum(net_total - refunded_amount), 0)) into v_totals
    from public.ebill_rows(p_from, p_to, p_text, p_status, p_mode);

  select coalesce(jsonb_agg(to_jsonb(x) order by x.client_created_at, x.invoice_no), '[]'::jsonb) into v_rows
    from (select * from public.ebill_rows(p_from, p_to, p_text, p_status, p_mode) order by client_created_at, invoice_no limit v_max) x;

  -- the items of exactly the invoices listed above, so visibility, filters and the cap are the same
  select coalesce(jsonb_agg(jsonb_build_object('invoice_no', x.invoice_no, 'business_date', x.business_date, 'line_no', l.line_no, 'code', l.code,
           'name', l.name, 'generic', l.generic, 'unit', l.unit, 'pack', l.pack, 'qty', l.qty, 'rate', l.rate, 'discount_mode', l.discount_mode,
           'discount_value', l.discount_value, 'discount_amount', l.discount_amount, 'line_total', l.line_total, 'refunded_qty', (s ->> 'refunded')::numeric)
           order by x.client_created_at, x.invoice_no, l.line_no), '[]'::jsonb) into v_lines
    from (select * from public.ebill_rows(p_from, p_to, p_text, p_status, p_mode) order by client_created_at, invoice_no limit v_max) x
    join public.ebill_invoice_lines l on l.invoice_id = x.invoice_id
    join lateral jsonb_array_elements(public.ebill_refund_state(x.invoice_id) -> 'lines') s on (s ->> 'line_no')::int = l.line_no;

  perform public.log_activity('ebill.report_run', 'ebill_invoices', null, null, jsonb_build_object('from', p_from, 'to', p_to, 'invoices', v_total), null);
  return jsonb_build_object('days', v_days, 'rows', v_rows, 'lines', v_lines, 'totals', v_totals, 'total_invoices', v_total, 'truncated', v_total > v_max);
end $$;
