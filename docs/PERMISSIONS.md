# Permissions reference

Current reference for the 84 permission keys (`agico.*`, added 24 Dec 2026, are live since migration 1800, but no screen uses them yet). **Source of the key list and descriptions:** the live `permissions` and `role_permissions` tables, read-only on 10 Dec 2026 (project `DuaPharmaPlus`); every key also appears in the repository migrations and no permission key used by the code is missing from it (checked 11 Dec 2026). **Where used** is derived by searching the source on `main` (11 Dec 2026): the `js/` areas whose code mentions the key, the Edge Functions that mention it, and the number of migration files whose SQL calls `has_perm('key')`. A mention is not proof of enforcement; an empty "database" count means no migration calls `has_perm` with that exact literal (the key may be checked another way, for example inside a role or policy expression). The database is the real gate: a page that hides a button does not protect the data (`docs/SECURITY_MODEL.md`).

How roles work: the starting templates are **Junior** and **Senior**. Only the seven keys marked below are carried by those two roles; every other key is a personal grant by the owner, and an admin (the owner, with MFA level 2) holds every permission. A deny wins over a grant. Since migration `1205` the database refuses to grant `tasks.manage`, `ops.view` or `notifications.view` to staff.

Test: `tests/unit/docs-consistency.test.js` checks that every key here exists in the migrations and that every key a module manifest or `can(...)` call in `js/` uses is listed here.

| Key | Role templates | What it allows | App code (`js/` area) | Edge Functions | `has_perm` in migrations |
|---|---|---|---|---|---|
| `activity.view` | personal grant or admin | View activity log | none | none | 1 |
| `attendance.check_in` | personal grant or admin | Check in and out at the pharmacy (own record only; location is checked by the server) | core, manager | none | 5 |
| `attendance.manage` | personal grant or admin | Set the attendance places, the GPS accuracy limit and whether the app is required (owner) | manager | none | 4 |
| `attendance.view_all` | personal grant or admin | See every person's attendance records, including refused attempts (owner) | manager | none | 6 |
| `audit.assign` | personal grant or admin | Assign, move and revoke audit assignments | audit | none | 4 |
| `audit.barcode_admin` | personal grant or admin | Resolve barcode conflicts, disable or reassign a barcode | audit | none | 1 |
| `audit.barcode_register` | personal grant or admin | Register and verify barcodes, report conflicts | audit | none | 1 |
| `audit.barcode_scan` | personal grant or admin | Scan barcodes while counting | audit | none | 1 |
| `audit.compile` | personal grant or admin | Compile audit rounds and generate the next round | audit | none | 5 |
| `audit.count` | **junior,senior** | Count assigned audit items | audit | none | 0 |
| `audit.expiry_log` | personal grant or admin | Log near-expiry stock | audit | none | 1 |
| `audit.expiry_manage` | personal grant or admin | Manage racks, rack assignment and locked expiry entries | audit | none | 1 |
| `audit.finalize` | personal grant or admin | Create the audit Final Snapshot | audit | none | 1 |
| `audit.individual` | personal grant or admin | Start own Individual Audits | audit | none | 4 |
| `audit.manage` | personal grant or admin | Create and assign audits | audit | none | 11 |
| `audit.reopen` | personal grant or admin | Reopen a submitted audit assignment | audit | none | 0 |
| `audit.report` | personal grant or admin | Export audit reports | audit | none | 4 |
| `audit.review` | personal grant or admin | Review audit variances | audit | none | 5 |
| `audit.suggest` | personal grant or admin | Propose a corrected audit count with a reason | audit | none | 1 |
| `audit.templates` | personal grant or admin | Create and edit audit templates | audit | none | 1 |
| `audit.view` | personal grant or admin | See audit engagements, rounds, progress and compiled results | audit | none | 6 |
| `candela.today_total` | personal grant or admin | See today's Candela sales total only (one number) | candela-sales, core | none | 3 |
| `candela.view` | personal grant or admin | See Candela sales history, payment breakdowns and customer credit summaries (owner) | candela-sales, core | none | 4 |
| `checklist.fill` | personal grant or admin | Fill in, edit and send the daily check list | home, sales | none | 2 |
| `checklist.manage` | personal grant or admin | Change checklist items, defaults and dropdown lists | sales | none | 1 |
| `checklist.view` | personal grant or admin | View daily check lists | sales | none | 2 |
| `closing.correct` | personal grant or admin | Correct a submitted closing | closing, home | none | 16 |
| `closing.enter_own` | **junior,senior** | Enter own shift closing | closing, home | none | 14 |
| `closing.review` | personal grant or admin | Review closings | closing | none | 13 |
| `closing.settings` | personal grant or admin | Change closing settings | closing, home | none | 8 |
| `closing.view_all` | personal grant or admin | View all closings | closing | none | 13 |
| `closing.view_audit_stock` | personal grant or admin | See the stock of the closing audit codes only | none | none | 1 |
| `agico.edit` | personal grant or admin | Correct AGICO claims and change their status | agico-claims | none | 1 |
| `agico.view` | personal grant or admin | See AGICO claims, including patient details and CNICs | agico-claims | none | 0 |
| `counter_counselling.manage` | personal grant or admin | Manage Counter Counselling companies, appointments, check-ins and reminders | counter-counselling | none | 7 |
| `counter_counselling.view` | personal grant or admin | See Counter Counselling companies, appointments, check-ins and history | counter-counselling | none | 0 |
| `credit.view` | personal grant or admin | See credit balances | manager | none | 7 |
| `ebill.discount_override` | personal grant or admin | Give Emergency Billing discounts above the staff limit | none | none | 2 |
| `ebill.export` | personal grant or admin | Export Emergency Billing reports (CSV, Excel, PDF) | ebill | none | 1 |
| `ebill.history_all` | personal grant or admin | See every Emergency Billing invoice | ebill | none | 4 |
| `ebill.manage` | personal grant or admin | Emergency Billing manager: devices, staff discount limits, refunds and corrections | ebill | none | 14 |
| `ebill.set_pin` | personal grant or admin | Set Emergency Billing finalize PINs (owner) | ebill | none | 2 |
| `ebill.use` | personal grant or admin | Use Emergency Billing: create and save invoices and see your own history | core, ebill | none | 8 |
| `gateway.manage` | personal grant or admin | Switch Candela on-demand reports on or off and see gateway health | candela-sales | none | 2 |
| `inventory.search` | **junior,senior** | Search inventory | home, inventory | none | 11 |
| `inventory.sync` | personal grant or admin | Trigger an inventory sync by hand and see sync errors | inventory | sync-inventory-from-dropbox | 2 |
| `inventory.view` | personal grant or admin | See inventory sales figures and run the inventory reports | home, inventory | none | 6 |
| `inventory.view_cost` | personal grant or admin | See cost prices | none | none | 2 |
| `invoice_desk.manage` | personal grant or admin | Manage Invoice Desk invoices and product suggestions | invoice-desk | none | 3 |
| `mgmt.close_month` | personal grant or admin | Close a monthly manager sheet | manager | none | 2 |
| `mgmt.credit_manage` | personal grant or admin | Add staff credit entries, reversals and deductions | manager | none | 3 |
| `mgmt.inbox_file` | personal grant or admin | See the Credit Inbox and file lines into ledgers | manager | none | 3 |
| `mgmt.incentive` | personal grant or admin | See and edit the incentive calculator | manager | none | 2 |
| `mgmt.ledgers` | personal grant or admin | See and edit the expense, Jazz Cash and misc ledgers | manager | none | 4 |
| `mgmt.notes` | personal grant or admin | Read, add and remove private staff notes | manager | none | 1 |
| `mgmt.openings` | personal grant or admin | Set opening balances | manager | none | 1 |
| `mgmt.petty_cash` | personal grant or admin | Petty cash | manager | none | 1 |
| `mgmt.rates` | personal grant or admin | Change the generic, incentive and commission rates | manager | none | 2 |
| `mgmt.salary` | personal grant or admin | See and edit salaries | manager | none | 1 |
| `mgmt.salary_view` | personal grant or admin | See salary, generic and payslip sheets (read only) | manager | none | 1 |
| `mgmt.staff_edit` | personal grant or admin | Add and edit staff details | manager | none | 1 |
| `mgmt.staff_private` | personal grant or admin | See and edit private staff details (father name, address, blood group) | manager | none | 1 |
| `mgmt.staff_view` | personal grant or admin | See the staff registry: names, codes, designations, phone | manager | none | 1 |
| `notifications.view` | personal grant or admin | See and acknowledge owner alerts (owner only) | home | none | 1 |
| `ntf.view_own` | **junior,senior** | See and clear your own inbox messages | home, inbox | none | 1 |
| `ops.manage_rules` | personal grant or admin | Change the Operations alert rules and which activity categories show (owner only) | none | none | 1 |
| `ops.view` | personal grant or admin | Open the Owner Operations Dashboard sections: Action Centre and Recent Activity (owner only) | home | none | 5 |
| `payroll.view_own` | personal grant or admin | See your own closed payslips on Home (read only); granted by the owner to named people | home | none | 1 |
| `sales.edit` | personal grant or admin | Correct daily sales | home, sales | none | 1 |
| `sales.enter` | personal grant or admin | Enter daily sales | home, sales | none | 1 |
| `sales.view_history` | personal grant or admin | See sales history | home, sales | none | 4 |
| `sales.view_last_day` | **junior,senior** | See the most recent closed day total | home, sales | none | 2 |
| `settings.manage` | personal grant or admin | Change settings | closing, sales, tools | none | 3 |
| `str.approve` | personal grant or admin | Approve stock transfer requests | none | none | 2 |
| `str.create` | **junior,senior** | Create stock transfer requests | none | none | 0 |
| `str.view` | personal grant or admin | See stock transfer requests, their reports and the zero-dispatch list | str | none | 5 |
| `targets.manage` | personal grant or admin | Manage sales targets | home, sales | none | 1 |
| `tasks.manage` | personal grant or admin | Create, assign and cancel tasks, set schedules, review change requests, see every task and the team overview (owner only) | home, tasks | none | 4 |
| `tasks.verify` | personal grant or admin | Verify submitted tasks; a Senior only with a personal grant from the owner; a Junior never | home, tasks | none | 1 |
| `tasks.view_own` | **junior,senior** | See and work on the tasks assigned to you | home, tasks | none | 3 |
| `tools.view` | personal grant or admin | Open the owner Tools tab: notifications, backups, feed status (owner only) | home, tools | none | 2 |
| `users.manage` | personal grant or admin | Manage users, roles and permissions | access, audit, manager | admin-users | 3 |
| `workspace.create` | personal grant or admin | Create new Workspace notes and workbooks and share them | workspace | none | 1 |
| `workspace.use` | personal grant or admin | Open Dua Workspace and work on notes and sheets shared with you | workspace | none | 2 |

## Notes (source-verified, 11 Dec 2026)

- `str.create` and `str.approve` are **catalogue-only**: migration `0500` states that no STR screen or function uses them (`str.view` is the real gate). `str.create` is still carried by the Junior and Senior templates, so it has no effect on what they can do.
- `attendance.check_in` is granted per person; the Android and iPhone check-in paths also verify the person server-side.
- Permissions marked "owner" in the description are held by the admin account; the database refuses to grant `tasks.manage`, `ops.view` and `notifications.view` to staff (migration `1205`).
- Live role grants were read on 10 Dec 2026. A role change made later in the app is not reflected here: the list of role templates is data, not code.

