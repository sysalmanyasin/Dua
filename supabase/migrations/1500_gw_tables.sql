-- 1500_gw_tables.sql — Candela Gateway, Phase 1: device tokens, run status, shadow-mode reports.
-- (Design: docs/modules/gateway-design.md. Range 1500-1599, prefix gw_, reserved 6 Dec 2026.)
--
-- Nothing here is readable by a browser: row level security is on, nobody has a grant, and there is no policy.
-- The Edge Function `ingest-candela-snapshot` and the owner (SQL editor) use the service role / database owner.
-- The functions that use these tables are in 1501 and 1502.

-- One row per gateway installation (today: the Candela PC SERVER16). Only the SHA-256 of the token is stored.
create table public.gw_devices (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(btrim(name)) between 1 and 80),
  token_hash   text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  enabled      boolean not null default true,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at   timestamptz
);

-- One row per dataset, plus one row named 'snapshot' for the whole run. Drives "fresh / stale" in Dua later.
create table public.gw_status (
  dataset           text primary key check (length(dataset) between 1 and 80),
  last_ok_at        timestamptz,
  last_extracted_at timestamptz,
  last_error_at     timestamptz,
  last_error        text check (last_error is null or length(last_error) <= 500),
  last_duration_ms  integer,
  row_count         integer,
  schema_version    integer,
  last_mode         text check (last_mode is null or last_mode in ('shadow', 'live')),
  last_device_id    uuid references public.gw_devices(id) on delete set null,
  updated_at        timestamptz not null default now()
);

-- Shadow mode: what the gateway snapshot looked like next to the live tables (counts, differing fields, a few sample keys).
-- Never holds product rows, only counts, keys and a handful of sample values.
create table public.gw_shadow_report (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  device_id    uuid references public.gw_devices(id) on delete set null,
  extracted_at timestamptz,
  summary      jsonb not null
);
create index gw_shadow_report_at_idx on public.gw_shadow_report (created_at desc);

alter table public.gw_devices enable row level security;
alter table public.gw_status enable row level security;
alter table public.gw_shadow_report enable row level security;
revoke all on public.gw_devices, public.gw_status, public.gw_shadow_report from public, anon, authenticated;
grant all on public.gw_devices, public.gw_status, public.gw_shadow_report to service_role;

comment on table public.gw_devices is 'Candela Gateway devices. Only the SHA-256 of each token is stored. Service role only.';
comment on table public.gw_status is 'Latest gateway run per dataset (plus a whole-run row named snapshot). Service role only.';
comment on table public.gw_shadow_report is 'Shadow-mode comparison of a gateway snapshot against the live inventory tables. Counts and keys only. Service role only.';
