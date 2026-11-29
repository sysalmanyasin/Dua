begin;
do $$
begin
  if public.invoice_desk_amount_words(0) <> 'Zero Pakistani Rupees Only' then raise exception 'zero words mismatch'; end if;
  raise notice 'pass: zero amount words';

  -- Whole rupees only since migration 1005 (owner decision 29 Nov 2026): the paisa wording was removed; paisa are refused (see 1005 test).
  if public.invoice_desk_amount_words(12) <> 'Twelve Pakistani Rupees Only' then raise exception 'whole rupee words mismatch'; end if;
  raise notice 'pass: whole rupee words';

  if public.invoice_desk_amount_words(12345678) <> 'One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Pakistani Rupees Only' then raise exception 'crore/lakh/thousand words mismatch'; end if;
  raise notice 'pass: crore, lakh and thousand grouping';

  if public.invoice_desk_amount_words(999999999) <> 'Ninety Nine Crore Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine Pakistani Rupees Only' then raise exception 'upper bound words mismatch'; end if;
  raise notice 'pass: maximum supported amount words';
end $$;
rollback;
