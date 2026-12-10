-- 1506_gw_reports_more.sql — Candela Gateway: register four more on-demand reports (bill lookup, top bills, top products by quantity and by value).
-- The reports arrive DISABLED: the owner switches each one on in the app only after its figures match Candela. Values must match candela-gateway/reports.json (the existing unit test compares them).

insert into public.gw_report_types (query_id, title, permission, params, max_days, row_cap, schema_version, enabled) values
 ('bill_lines', 'Bill lines', 'candela.view',
  '{"invoice":{"type":"text","required":true,"min":1,"max":50}}', null, 300, 1, false),
 ('top_bills', 'Top bills by value', 'candela.view',
  '{"top":{"type":"int","required":true,"min":1,"max":100},"from":{"type":"date","required":true},"to":{"type":"date","required":true}}', 92, 100, 1, false),
 ('top_products_qty', 'Top products by quantity', 'candela.view',
  '{"top":{"type":"int","required":true,"min":1,"max":100},"from":{"type":"date","required":true},"to":{"type":"date","required":true}}', 92, 100, 1, false),
 ('top_products_value', 'Top products by value', 'candela.view',
  '{"top":{"type":"int","required":true,"min":1,"max":100},"from":{"type":"date","required":true},"to":{"type":"date","required":true}}', 92, 100, 1, false);
-- Nothing here touches Candela or SQL Server: this only adds rows to Dua's own allow-list in Supabase.
