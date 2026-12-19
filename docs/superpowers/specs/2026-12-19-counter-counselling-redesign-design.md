# Counter Counselling redesign: design note (19 Dec 2026)

**Status: APPROVED 19 Dec 2026.** Answers: (1) keep the Sunday column as it is, Sunday may have visits; (2) keep Check-ins, Reminders and Timeline as folds; (3) do not hide any screen from view-only staff; (4) keep attendance at checked-in over all scheduled, so a cancelled visit counts as absent (4/6). All proposals 5 to 10 approved, so the day's visits sit under a tighter grid (A1) with the week-first layout (A2) as the fallback if a real phone shows A1 below the fold. Branch `redesign/counter-counselling`, created from `origin/main` at `e193021` (PR #281, "schedule share") and fast-forwarded to `472d608` (CI and docs only). The brief named `4c66fc0`; that commit no longer exists, because `main` was force-updated while I worked. Not merged; the owner merges.

Look and layout only. Nothing under `js/modules/counter-counselling/domain/`, `data/`, `manifest.js`, `supabase/`, the permission names, the menu entry, the push deep link or the reminder and attendance rules changes.

## Intent

Two people use Counter Counselling. **Staff** open it on the Dua Android app at the counter and need one answer: *which company is coming today, which shift, have they checked in, and what do I send?* The **Owner** opens it on a phone or at a desk and needs: *what does the month look like, who has no date, who has been told, and how reliably do companies attend?*

The owner's words: "On mobile the calendar is unreadable, and also on desktop. No colours or highlight on the day. Sunday empty. Timelines not needed to show always. Monthly schedule should be properly designed."

This note makes those five screens readable and calm, on the shared Dispensary Register system, without touching a rule.

## Research coverage (what I read, and what I did not)

Read in full: `manifest.js`; `ui/common.js`, `calendar.js`, `schedule.js` (before and after PR #281), `upcoming.js`, `companies.js`, `profile.js`; `css/counter-counselling.css`; `domain/calendar.js`, `shifts.js`, `time.js`, `scheduleMessage.js`; `data/api.js`; `docs/modules/counter-counselling.md` and `.progress.md`; migration 1605. Read in part: `domain/reminders.js`, `reporting.js`, `css/tokens.css`, shared `components.css` and `closing.css`.

**Not read yet** (to close before Phase Two): the bodies of migrations 1600, 1601, 1603 and the DB tests; `DESIGN_SYSTEM.md` in full; `DECISIONS.md`, `MODULES.md`, `MODULE_FACTS.md`, `PROJECT_STATUS.md`, `TEST_ACCEPTANCE_MATRIX.md`; the other redesigned modules beyond Tasks and Access headings.

**Not run:** `npm run verify`, lint, `format:check`, the `check:*` scripts, the full unit suite, `npm run test:db` (no PostgreSQL here). Run: the 8 counselling unit test files, **97 tests, all pass on `e193021`**. None of them test a screen.

**Docs mismatches found** (no change proposed here, noted for the docs task): `docs/modules/counter-counselling.progress.md` says "four screens (Upcoming, Monthly Schedule, Companies, Reports)" (the brief and the code have five, with the Calendar); it does not list migration 1602 (the module doc does); `supabase/tests` has DB tests for 1600, 1601, 1603 and 1605 but none for 1602. The brief names `docs/modules/DECISIONS.md` and friends; they live in `docs/`. Highest decision on `main` is **D-81**; I will re-check right before adding one.

## What is wrong now (measured)

Measured on a throwaway rig outside the repo: Playwright, the repo's own files served from memory at a fake origin, an in-memory Supabase mock, every other host blocked, fixed clock (Fri 18 Dec 2026), **invented data only** (8 companies, 20 visits in December, a Sunday visit, two visits in one shift on one day, a 6-week month in August, 40 extra history rows for one company). 390 and 1280 px, light and dark. **Not seen on a real phone.**

The 11 findings in the brief, re-verified:

1. **Calendar text is too small and too narrow.** Phone cell **45 x 64 px**; chips **10.4 px**, day counts 11.2 px; **30 text elements under 12 px**; names cut to a prefix ("M · Nutri-Gen Pharmaceut"). Desktop cell 130 x 64. Confirmed.
2. **Today is weak.** Today is bold plus underline; a selected day is a 2 px outline. Confirmed.
3. **Out-of-month days use `opacity: .45`.** Confirmed.
4. **Invalid ARIA.** `role="grid"` with **0 `role=row` and 0 `role=gridcell`**. Confirmed.
5. **The day's visits are low on the page.** On an 844 px phone the day panel starts at **y = 644** for a 5-week month; the visit rows are below the fold. Confirmed.
6. **Long pages on a phone** (px): Schedule **4,181** (now includes the PR #281 share card), Reports **5,737** (inflated by my 45-event stress history; the brief's ~2,000 depends on data; four sections open at once is confirmed), Upcoming 1,555, Companies 1,821, Calendar 1,103.
7. **States are plain text marks** (`common.js` lines 16 to 21: "○ Upcoming", "✓ Completed", "○ Pending", "✓ Checked in", "▲ Missed"; "✓ Active" / "✕ Inactive" in Companies and Reports; the share states "○ Not sent", "✓ Sent", "⚠ Changed since sent" in `scheduleMessage.js`). None use the shared `.status-word`. Confirmed.
8. **`counter-counselling.css` is 111 lines on `rem` and fixed px**, 6 and 8 px radii, not the token scale; no look test guards it. Confirmed.
9. **No test covers any screen.** Confirmed.
10. **No horizontal overflow and no console error** on any of the five routes at 390 and 1280, light and dark. (So the screens work; they are hard to read and hard to scan.)
11. **Controls under 44 px** on the Calendar: the month buttons, **31 x 36** and **66 x 36** (3 in all). Confirmed.

Added by this audit: the **Sunday** column is a normal column. A Sunday visit shows (1 text cell on 20 Dec). A Sunday with no visit is simply empty, like every other empty day; the "empty" the owner sees is likely that. Out-of-month cells never show visits even when they exist, because `listAppointments({ month })` loads one month. The Monthly Schedule form is always open above the list. Reschedule and Cancel appear inline under every upcoming row. PR #281 put a second list (a row per company) between them.

Good already and kept: the shared hero with its double rule, all copy about reminders, the `busy` guard and idempotency keys on every write, the append-only Timeline, permission checks via `ctx.permissions`, the `cc-` class prefix.

## Approaches

**A. Compact month grid with markers, plus a day sheet (recommended).** The month stays a month. Each day cell shows the date and up to two small markers: Morning = rounded square (top), Evening = diamond (bottom), the same marks the Closing module uses, and a state glyph beside them. Names move into a day sheet that lists the selected day's visits in full, with state words. On a phone the sheet sits under the grid; at 900 px and wider the grid and sheet sit side by side and the sheet stays in view. A month summary line and a "Today" button sit above the grid.

**B. Agenda first.** A day-by-day list of the month with a small month navigator. Names are always visible. But Upcoming and the Monthly Schedule are already agenda lists, so this makes the Calendar a third copy of the same view, and the owner thinks of the month as a calendar. Not spiked.

**Recommendation: A.** B's strength (names always readable) is absorbed into the day sheet.

## The design (A)

**Direction.** Dispensary Register: serif titles over rules, mono for figures, one teal accent, thin boxed `.status-word`, no gradients, no all-caps labels, no opacity fades, sizes from `--fs-*` (smallest 12 px), light and dark. A state is always a word or mark plus colour.

**State words** (shared `.status-word`): Checked in (ok), Upcoming (neutral), Not checked in (attention, today or earlier and no check-in yet), Missed (danger), Cancelled (neutral, name struck through). Derivation is the existing one: cancelled; completed or check-in `checked_in`; check-in `missed` (migration 1602 marks the check-in, not the appointment); today-or-earlier with no check-in; else upcoming. See Decision 5 about the word "Completed".

**Calendar** (`/counter-counselling/calendar`).
- A real `<table>`: `<th scope="col">` weekdays, `<td>` cells holding a `<button class="cc-day">`; an `aria-label` per day ("Monday 21 December, 2 visits: Morning, Evening, 1 not checked in"). This replaces the invalid `role="grid"`.
- Today: filled date circle **and** bold **and** a "Today" status word in the day sheet (more than colour). Selected: tint plus a bar under the cell, distinct from Today. A day with both shifts shows both marks. A visit on Sunday shows exactly like any other day.
- Out-of-month: a quieter text colour from `--text-muted`, never opacity.
- Month summary above the grid ("17 visits, 9 Morning, 8 Evening, 2 not checked in"), prev/next and a **Today** button (44 px).
- Day sheet: weekday and date as a serif heading, then one row per visit: company name in full, shift mark and word, state word, and the existing "Check in" / "Mark reminder sent" actions only where they exist today. Nothing new is added.
- Desktop: grid left, sticky sheet right at 900 px and up.

**Monthly Schedule** (`/counter-counselling/schedule`), designed as a plan.
1. Month header (prev, next, **and the existing month picker, which the spike dropped and Phase Two keeps**), summary line, a strip of daily load (one bar per day, with a text caption), "Add a visit".
2. **Needs a date (N):** active companies with no live visit this month, each with "Add date".
3. **Visits by week:** a weekday chip with every date (Mon 7), company, shift mark and word, state word. A tap on an upcoming row opens a **dialog** (shared `openDialog`) with Date (weekday spelled out as you type), Shift as a two-way control, Save changes, **Cancel visit** (keeps `confirm`), Close.
4. **Send the schedule (n of m sent)** (PR #281, kept whole): a row per company with live visits, its state word (Sent / Not sent / Changed since sent), "Open WhatsApp", then "I sent it" only after it was opened. Same `getWhatsAppProvider` path, same `scheduleMessage`, same `markScheduleShared`, same `shareOpened` set cleared on month change. It sits **below** the visits because it is the second step of the month's job; placed above, it pushed the plan down by about 700 px on a phone.

**Upcoming** (`/counter-counselling`). One summary line; **Today** first, then **Missed**, then **Coming up** grouped by date with the weekday. Reminder rows (WhatsApp and the staff alert note) appear only when due or sent. Opening the screen still runs `prepareReminders()` for people who can manage.

**Companies** (`/counter-counselling/companies`). The list leads; the form opens on demand ("Add a company", or "Edit" on a row). Active/Inactive become status words. The active checkbox row is a 44 px target.

**Reports** (`/counter-counselling/profile`). Figures first: attendance headline (formula unchanged), the figures, the shift split, next and last visit. **Check-ins, Reminders and Timeline are folds, closed by default** (`<details>`). The Timeline's date filter appears only inside the open fold.

**Mobile versus desktop.** Phone first: single column, 16 px gutters, the day sheet under the grid, dialogs full width. Desktop uses its width: the Calendar splits at 900 px with a sticky day sheet. The other four routes were spiked at 1280 as a wider single column with a figures row; a richer desktop layout for them is a Phase Two design step, not something the spike proved.

**Reusable parts** (new, inside the module, `ui/view.js`): `visitState`, `stateWord`, `shiftMark`, `shortWeekday`. Shared parts reused: `hero()`, `.status-word`, `.tabs-seg`, `.btn`, `.field`, `.note`, `openDialog`.

**Accessibility.** Real table semantics on the Calendar; every day has a label that gives the count and states; focus uses the global ring; every control is at least 44 px; dialogs from the shared `openDialog`; folds are native `<details>`; no information is colour-only. `role="alert"` on errors is kept.

## Spike evidence (throwaway, not the implementation)

A separate copy of the repo (no `.git`, no tests, discarded after this review) was restyled to test the design. It was built on `10d1541`; after PR #281 I ported the share card into it and re-ran everything. Same invented data as above. **It is a spike: it has no tests, its save paths were never run in the rig (the API signatures were checked against the original call sites), and it carries one `opacity:1` rule that Phase Two removes (`--surface-2` is a listed surface token and stays usable).**

Measured, 390 and 1280, light and dark, five routes (20 captures):
- **No horizontal overflow, no console error, 0 text under 12 px, 0 controls under 44 px** at 390 and 1280.
- **Contrast** (text against its own background, measured in the browser at 390): lowest **4.87:1** in light (the "✓" glyph on the Calendar) and **5.77:1** in dark. The current screens measure 5.68 and 7.86, but that measurement ignores `opacity`, so the current out-of-month text is actually lower. Border and non-text contrast (3:1) was **not** measured.
- **Phone page height, current to spike (px):** Calendar 1,103 to 1,223; Schedule 4,181 to 3,420; Upcoming 1,555 to 1,856; Companies 1,821 to 1,477; Reports 5,737 to 1,174 (folds closed). **Calendar and Upcoming grow**, because they now show what was cut or truncated (full names, state words, summary lines).
- Desktop height: Calendar 1,040 to 800 (split view, no page scroll); Schedule 3,197 to 2,919; Upcoming 1,214 to 1,720; Companies 1,363 to 1,009; Reports 4,171 to 1,114.

**Where the spike falls short:**
1. **Acceptance criterion 6 fails at first paint.** The day sheet starts at **y = 741** of 844 (current: 644); its first visit row ends at 909. In a 6-week month (August) the sheet starts at **805**. The spike relies on scrolling the sheet into view after a tap. This is worse than today. See Decision 6.
2. **At 360 px the Calendar cell is 43.7 px wide**, 0.3 px under the 44 px target (47.1 at 390, 101 at 768, 52.6 at 1024). The fix I intend is to drop the card's side padding on phones; not yet tried. Only the Calendar was measured at 360, 768 and 1024; the other routes were not.
3. The spike dropped the **month picker** on the Schedule (uses prev/next only). Phase Two keeps it.
4. Not shown: a real Android phone, keyboard walk-through, double-tap and `busy` behaviour, slow or failed networks, more than 20 visits, the 768 and 1024 widths for four of the routes, the "Missed" rows driven by real migration 1602 data.
5. While checking the share card I clicked "Open WhatsApp" once per rig run, with an invented number. The rig blocks every host but its own; the network layer reported four refused connections to `wa.me`. Nothing was sent. I will not click it again in Phase Two; the characterisation test will stub the provider.

## Not changing

Every action, message, refusal, permission (`counter_counselling.view` / `.manage`), status, route, tab, grouping and order rule; `data/api.js`; the domain layer (`calendar`, `shifts`, `time`, `reminders`, `reporting`, `validation`, `whatsapp`, `scheduleMessage`); `SHARE_LABEL` (a test requires a label for every state; the screens will map the three states to status words in the view layer); `setWhatsAppProvider`; the migrations; `js/modules/index.js`, `navLayout.js`, `alerts.js`, `fcm.ts`, `ntfy.ts` references; the deep link `#/counter-counselling`; the attendance formula (CCS-6/CCS-8: checked-in divided by all scheduled, cancelled included); the staff alert (never "marked sent"); the `day_of_10am` and `checkin_6pm` codes; the manual WhatsApp flow (CCS-7); the idempotency keys and `busy`; that screens do not use `mountScreen`. No Sunday rule is added. No new features.

## Decisions needed

The four questions from the brief, with what I found:

**1. Sunday.** The database has no Sunday rule, so a Sunday visit can exist and must always show. Are visits ever held on a Sunday? If **never**, there are three options: keep the column as it is (my default; nothing can hide a real visit), narrow it (gains only about 4 px per remaining cell on a phone), or de-emphasise the header only. If **sometimes**, keep it. I will not remove or hide the column in any case.

**2. "Timelines."** I read it as the Reports **Reminders** list and the event **Timeline**, plus the **Check-ins** history: all three become closed folds. Is there anything else you meant (for example the Upcoming reminder rows, which I propose to show only when due or sent)?

**3. View-only staff.** Every route requires only `counter_counselling.view` (`manifest.js`), so view-only staff see all five tabs today, with the manage buttons hidden. Do they need **Reports** and reminders, or only **Calendar** and **Upcoming**? I will not hide a screen without your answer, and I will never loosen a permission.

**4. CCS-6 cancelled visits.** Attendance today is checked-in divided by **all scheduled, cancelled included**. Example: 4 checked in, 1 missed, 1 cancelled gives 4/6 = 66.7%; without the cancelled visit it would be 4/5 = 80%. Should a cancelled visit leave the denominator? **I will not change it without your answer;** it is a business rule, and the docs (CCS-6, CCS-8) would change with it.

Proposals for you to approve (each defaults to my recommendation if you say "yes to all"):

5. **Wording.** Show "Checked in" for a completed visit (the check-in is what completes it) and "Not checked in" for a visit that is due and not yet checked in (today "Completed" and "Pending"). Share states become "Sent", "Not sent", "Changed since sent". Recommend yes.
6. **Where the day's visits sit on a phone.** (A1) Below the grid with a tighter grid (cell about 56 px, one-line summary), scrolled into view on tap; sheet start target around 600 to 650, to be proven on a real phone. (A2) **Week first** on a phone: one week of the month plus the day sheet fit one screen (computed, sheet would start near 489, not measured), with "Month" on demand; needs the neighbouring month's visits, which the existing `listAppointments({ from, to })` can load without any API change. (A3) A pinned bottom bar for the selected day. Recommend A1, with A2 as the fallback if a real phone shows A1 below the fold.
7. **Change and Cancel in a dialog** (shared `openDialog`), not inline under each row. `confirm` on Cancel stays. Recommend yes.
8. **Share card below the visits**, with the three-state words above. Recommend yes.
9. **Show adjacent-month days** on the grid by also loading the neighbouring days through `listAppointments({ from, to })` (read only, no API change). Today a visit on 1 Jan is invisible in the December grid. Recommend yes.
10. **Calendar tab order and the default route** stay as they are.

## Phase Two outline (only after your approval)

1. Re-read the unread files above; fetch `origin/main`; check a clean `git merge-tree --write-tree HEAD origin/main`; check the highest decision number.
2. Plan in `docs/superpowers/plans/2026-12-DD-counter-counselling-redesign.md`.
3. **jsdom characterisation tests first** on the five screens as they are now (render, permission gating, `busy`, each RPC call and its arguments, share flow with a stubbed provider), then red/green TDD for each change.
4. New `ui/view.js`; rewrite the five screens and `counter-counselling.css` on tokens; a `counter-counselling-look.test.js` look guard (no literals, no `rem`, no all-caps, no `opacity`, no inline `style`, min size 12 px, `cc-` prefix) beside the existing look tests; check `css-class-collisions`.
5. QA at 360, 390, 768, 1024, 1280, light and dark, on invented data, then on a real phone.
6. Independent, read-only code review by a **separate reviewer**; if none is available I will say so plainly.
7. Docs: `counter-counselling.md`, `.progress.md` (five screens, 1602 and 1605), `CHANGELOG`, `MODULE_FACTS`, `PROJECT_STATUS`, and one new decision.
8. Git: work only on `redesign/counter-counselling`; never commit to or merge into `main`; no force-push; push with the explicit refspec only; verify the remote head with `git ls-remote`; if the docs-consistency tests are red on `main` I will show `main` fails the same without the branch. Isolated test data only; no real notification or WhatsApp is ever triggered.
