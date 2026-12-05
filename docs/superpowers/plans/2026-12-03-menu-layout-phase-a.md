# Menu layout (phase A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grouped navigation (sidebar groups, grouped sub-tabs, Android bottom bar) whose groups, names and bottom-bar slots the owner can change from the Tools page.

**Architecture:** One pure module, `js/shared/navLayout.js`, holds the default layout and the functions that validate a saved layout and apply it to the links and routes the registry already produces. The layout is one JSON row, `nav_layout`, in the existing `settings` table, read by the shell after sign-in and cached on the device. The Tools page gets an editor that saves through the existing `settings_set` function. Permissions are applied before the layout, so the layout can only arrange what a person may already open.

**Tech Stack:** Plain ES modules, the `html` template tag, Supabase (existing `settings` table and `settings_set`), vitest, PostgreSQL SQL tests (`supabase/tests/run.sh`).

**Spec:** `docs/superpowers/specs/2026-12-03-dispensary-register-design.md` (sections "Navigation" and "Customisable menu layout").

## Global Constraints

- No framework, no build step, no new dependency, no CDN. CSP stays `script-src 'self'`.
- No change to routes, route paths, permissions or business logic. Module and tab titles are not renamed.
- Foundation-owned files may be edited (owner's authorisation, 2026-12-02): `js/core/**`, `js/shared/**`, `css/*` Foundation files.
- Migration number `0018` (Foundation range `0001`-`0099`). The migration is idempotent and only adds one settings row and one guard trigger.
- Group name: trimmed plain text, 1 to 24 characters. At most 8 groups. Bottom bar: 4 slots.
- Class names must not collide with any other stylesheet (`tests/unit/css-class-collisions.test.js`). New shell classes use the prefix `nl-`.
- `npm run verify` passes at the end of every task that changes code.

## Review Focus

- Saved layout is garbage (array, string, huge, wrong types): the app uses the defaults and does not crash.
- A module or tab added in a later release is missing from the saved layout: it still appears (in "More", or ungrouped first among the tabs).
- A person lacks permission for everything in a group: the group heading does not show.
- A module appears in two groups in a saved layout: it shows once, in the first.
- A group name contains markup (`<img onerror=...>`): it is shown as text.
- Offline or the settings read fails: the cached layout, else the defaults, is used.

---

### Task 1: `nav_layout` setting, guard and SQL test

**Files:**

- Create: `supabase/migrations/0018_nav_layout.sql`
- Test: `supabase/tests/0018_nav_layout_test.sql`

**Interfaces:**

- Produces: row `settings.key = 'nav_layout'` (`value = '{}'`, `staff_visible = true`); trigger function `public.settings_nav_layout_guard()`.

- [ ] **Step 1: Write the failing SQL test** `0018_nav_layout_test.sql` in the style of `0013_backup_log_test.sql`, asserting: the row exists with `staff_visible` and value `{}`; a signed-in junior can select it; a junior calling `settings_set('nav_layout', ...)` fails with `42501`; the owner can save `{"version":1,"groups":[]}` with a reason and a `settings_history` row appears; the owner saving an array, a string or a value over 20000 characters fails with `22023`; re-running the migration file leaves a saved value unchanged.
- [ ] **Step 2: Start Postgres and run the test to see it fail:** `pg_ctlcluster 16 main start`, then `su postgres -c "PGHOST=/var/run/postgresql supabase/tests/run.sh"`. Expected: FAIL in `0018` (row missing).
- [ ] **Step 3: Write `0018_nav_layout.sql`.** Insert the row with `on conflict (key) do nothing`. Create `settings_nav_layout_guard()` (`returns trigger`, `set search_path = public, pg_temp`) that raises `22023` when `new.key = 'nav_layout'` and the value is not a JSON object or its text is over 20000 characters. Create the `before update` trigger. Revoke execute on the function from `public, anon, authenticated`. Add the rollback note in a header comment as `0017` does.
- [ ] **Step 4: Re-run `run.sh`.** Expected: `ALL DATABASE TESTS PASSED`.
- [ ] **Step 5: Commit.**

### Task 2: `js/shared/navLayout.js` (pure layout logic)

**Files:**

- Create: `js/shared/navLayout.js`
- Test: `tests/unit/nav-layout.test.js`

**Interfaces:**

- Produces:
  - `MAX_GROUPS = 8`, `MAX_NAME = 24`, `BAR_SLOTS = 4`
  - `DEFAULT_LAYOUT`: `{ version: 1, groups: [{ id, name, modules: string[] }], tabGroups: { [moduleId]: [{ name, paths: string[] }] }, bar: string[] }` with the groups, tab groups and bar slots from the spec (Today, Sell, Stock, Money & People, Admin & Tools; Sales, Closing, Manager, Inventory, Audit tab groups; bar Home, Sales, Closing, Inventory)
  - `validateLayout(raw: unknown): Layout | null` returns a cleaned copy, or `null` when `raw` is not usable (not an object, no groups array, empty object)
  - `resolveLayout(raw: unknown): Layout` returns `validateLayout(raw) ?? DEFAULT_LAYOUT`
  - `groupNav(links: NavLink[], layout: Layout): { id: string, name: string, links: NavLink[] }[]` (a `NavLink` is what `navLinks()` returns)
  - `groupTabs(moduleId: string, routes: Route[], layout: Layout): { name: string | null, routes: Route[] }[]`
  - `barSlots(links: NavLink[], layout: Layout): NavLink[]`

- [ ] **Step 1: Write the failing tests.** One test per Review Focus line that concerns the layout, with these assertions: garbage values (`[]`, `'x'`, `7`, `{}`, `{groups:'a'}`) give `null` from `validateLayout` and the defaults from `resolveLayout`; names are trimmed, cut to 24 and kept as plain text; a ninth group is dropped; a module in two groups stays in the first; `groupNav` omits groups with no links, puts a module the layout does not mention in a group `{id:'more', name:'More'}`, and keeps a module's extra links (Attendance, Team) after its main link; `groupTabs` returns leftover tabs first with `name: null`, keeps the order of `paths`, and ignores paths the person may not open; `barSlots` returns four links, replacing an unavailable slot with the next link in nav order not already chosen.
- [ ] **Step 2: Run `npx vitest run tests/unit/nav-layout.test.js`.** Expected: FAIL (module missing).
- [ ] **Step 3: Implement the module** to the interfaces above. Pure functions, no DOM, no imports.
- [ ] **Step 4: Run the test file.** Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 3: Layout store (read, cache, save)

**Files:**

- Create: `js/shared/navLayoutStore.js`
- Modify: `js/core/auth.js` (keep the cache key on sign-out)
- Test: `tests/unit/nav-layout-store.test.js`

**Interfaces:**

- Consumes: `resolveLayout` (Task 2); the Supabase client the other `data/api.js` files use.
- Produces:
  - `loadLayout(client): Promise<Layout>` reads `settings.nav_layout`, stores the raw value in `localStorage['dua.navLayout']`, and returns `resolveLayout(value)`; on any error returns the cached layout, else the defaults
  - `saveLayout(client, layout: Layout, reason: string): Promise<void>` calls `rpc('settings_set', { p_key: 'nav_layout', p_value: layout, p_reason: reason })`
  - `cachedLayout(): Layout` reads the cache synchronously (defaults when empty or invalid)

- [ ] **Step 1: Write the failing tests** with a fake client: a good row is returned and cached; a read error returns the cached layout; with no cache it returns `DEFAULT_LAYOUT`; `saveLayout` sends the key, the value and the reason; the sign-out cleanup keeps `dua.navLayout`.
- [ ] **Step 2: Run the tests, see them fail.**
- [ ] **Step 3: Implement.** Wrap every `localStorage` call in try/catch.
- [ ] **Step 4: Run the tests, see them pass.**
- [ ] **Step 5: Commit.**

### Task 4: Shell uses the layout (grouped sidebar, grouped sub-tabs, bottom bar)

**Files:**

- Modify: `js/core/shell.js`, `css/shell.css`
- Test: `tests/unit/shell-nav-groups.test.js`

**Interfaces:**

- Consumes: `groupNav`, `groupTabs`, `barSlots`, `cachedLayout`, `loadLayout`.

- [ ] **Step 1: Write the failing test.** Render the shell with a fake context: group headings appear in layout order and only for groups with links; the sidebar no longer has the fixed "WORKSPACE" heading; a module's sub-tab bar shows group labels (`.nl-tabgroup`) between tab runs; the bottom bar (`nav.nl-bar`) has at most four links plus a "More" button; "More" opens the full grouped menu; a layout change loaded after start re-renders the menu.
- [ ] **Step 2: Run it, see it fail.**
- [ ] **Step 3: Implement in `shell.js`.** `navigation()` renders `groupNav` output (heading plus links). Sub-tabs render `groupTabs`. Add the bottom bar markup. Start from `cachedLayout()`, then call `loadLayout` once and re-render the menu. Add the minimal `nl-` styles to `shell.css` (bar visible at 640px and below, sidebar as an icon rail from 640 to 900px). The full visual design arrives in phase B.
- [ ] **Step 4: Run the new test and `npm run verify`.** Expected: pass.
- [ ] **Step 5: Commit.**

### Task 5: Tools page "Menu layout" editor

**Files:**

- Create: `js/modules/tools/ui/menuLayout.js`
- Modify: `js/modules/tools/ui/page.js`, `js/modules/tools/data/api.js`
- Test: `tests/unit/tools-menu-layout.test.js`

**Interfaces:**

- Consumes: `resolveLayout`, `loadLayout`, `saveLayout`, `validateLayout`; `ctx.permissions` for `settings.manage`.
- Produces: `mountMenuLayout(host: HTMLElement, { client, ctx, modules }): () => void`.

- [ ] **Step 1: Write the failing tests.** The section shows only with `settings.manage`; rename a group, add a group (the ninth is refused with a message), move a module up, down and to another group, rename a tab group, set the four bar slots, reset to defaults; "Save" asks for a reason pre-filled with "Menu layout changed" and calls `saveLayout` with a layout that passes `validateLayout`; a save error shows a message and keeps the edits; a name containing markup is shown as text.
- [ ] **Step 2: Run, see them fail.**
- [ ] **Step 3: Implement the editor** with buttons (up, down, "Move to") that work by touch, and a preview of the sidebar and the bottom bar built from `groupNav` and `barSlots`.
- [ ] **Step 4: Run the tests and `npm run verify`.** Expected: pass.
- [ ] **Step 5: Commit and push.**

### Task 6: Apply the migration to the live project

**Files:** none (database).

- [ ] **Step 1:** Confirm the project is `sdsynzsflubdxnelgthh` and that `0018` is not yet applied (`list_migrations`).
- [ ] **Step 2:** Apply `0018_nav_layout.sql` with `apply_migration`.
- [ ] **Step 3:** Check with `execute_sql`: the row exists with `staff_visible = true`; the guard trigger exists; run the security advisor and confirm no new finding.
- [ ] **Step 4:** Note the applied migration in `PROJECT_PROGRESS.md`.

---

## Later phases (separate plans, written when phase A is done)

- **Phase B, visual foundation:** screenshot harness and baselines, tokens with aliases, base and components restyle, theme setting and `theme-boot.js`, bottom bar and shell visual design, `docs/modules/DESIGN_SYSTEM.md`.
- **Phase C, modules:** Home and Sales, Closing, Emergency Billing and Invoice Desk, then Inventory, STR, Audit, then the rest. One branch and one plan per module.
