-- ebill_report writes an activity log row, but 0641 declared it STABLE. The API runs a STABLE function in a read-only
-- transaction, so every report and export failed with "cannot execute INSERT in a read-only transaction".
alter function public.ebill_report(date, date, text, text, text, int) volatile;
