# Candela Sales — progress

> **State of the Gateway (11 Dec 2026):** deployed but dormant. Live read 10 Dec 2026: shadow mode, on-demand reports switched off, Dropbox is the live stock writer. Where this file says the Gateway is live, that was true 9 to 10 Dec 2026 only. See `docs/PROJECT_STATUS.md` and `docs/RUNBOOK.md`.

Last updated: 10 Dec 2026
Branch: `module/candela-sales` merged to `main`.
Status: Integrated; migration `0900` is live and registered; four owner screens and staff-safe daily total pill are present. Owner phone acceptance and ongoing hourly history-capture monitoring remain.

## Done

- Migration 0900 (permanent history tables, triggers, `candela_today_total()`, permissions) and database test `0900_candela_history_test.sql`.
- Domain helpers (paisa maths, month roll-ups, customer merge, comparisons) with unit tests.
- Read-only data layer, four owner screens, status pill.
- Status bar refresh lifecycle and shell change so staff with only today's total get the pill.
- Registry row and range in `docs/MODULES.md`.

## Tested

On 14 Nov 2026, before merging to `main`: `npm run verify` passed (lint, format, 740 unit/jsdom tests, secret scan, vendor hashes) and `bash supabase/tests/run.sh` passed on local Postgres 16 (36 Candela checks plus the whole existing suite).

## Added 9–10 Dec 2026 (Candela Gateway)

- Owner screens **Ask Candela** (`/candela-sales/ask`), **Gateway** (`/candela-sales/gateway`, `gateway.manage`) and **Gateway guide** (`/candela-sales/gateway-guide`, `gateway.manage`; Print / Save as PDF; same text in `docs/modules/gateway-guide.md`). Design, state and rules: `docs/modules/gateway-design.md`.
- Reports: sales by date, returns by date, product ledger, bill lines, top bills, top products by quantity and by value (a bill number in a list opens the bill). The live Sync now lives on the Inventory Sync screen.

## Redesign, 14 Dec 2026 (branch `redesign/candela-sales`, not merged by the builder)

- The module's screens are drawn in the Dispensary Register (`css/candela.css`, `ui/`). `domain/`, `data/api.js`, `status.js` and everything under `supabase/` are untouched.
- Paper (Reports printout, Gateway guide sheet) is fenced and pinned: `tests/fixtures/candela-paper-blocks.css`, `tests/unit/candela-look.test.js`. Page behaviour of the new look: `tests/unit/candela-redesign.test.js`.
- Checked on stub data only; the shop computer and the live database were not touched. What is still rough is listed in `docs/CHANGELOG.md`.

## Not done / pending

- Owner try-out on a real phone.

## Live apply log

- 14 Nov 2026: `0900 candela_history` applied by hand to DuaPharmaPlus (`sdsynzsflubdxnelgthh`) and registered as version `0900`. Checked: 4 payment days (11–14 Nov) and 8 customer/day rows captured on first apply; RLS on all three tables; `anon` has no grants and cannot execute `candela_today_total()`; both triggers present; no role preset carries a Candela permission.
