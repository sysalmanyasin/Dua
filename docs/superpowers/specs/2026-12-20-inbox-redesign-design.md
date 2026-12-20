# Inbox redesign and final cleanup (20 Dec 2026)

Branch `redesign/inbox`. Workspace is left out on purpose: it is still being built and is redrawn last.

## Inbox

- One ruled sheet of messages in the order the database sends them (no regrouping). A new message shows the word "New" and a rule on its start edge, never colour alone.
- Filter is the shared segmented control with the counts; "Mark all as read" sits beside the unread count. Every action and `data-` attribute is unchanged.
- Own stylesheet `css/inbox.css`, prefix `ib-`; every rule starts at `.ib-app` (plus the `.tk-page` frame). Pinned by `tests/unit/inbox-look.test.js`.

## Home

Messages, My work snapshot, My tasks and Staff and team now draw with Home's own classes (`home-msg-*`, `home-wk-*`, `home-task-*`, `home-team-*`). They no longer share Task Master or Inbox classes, so neither page can change Home.

## Cleanup

- The fenced "legacy" block in `css/tasks.css` (the old rules for Home and the Inbox) is deleted, with its frozen copy `tests/fixtures/tasks-legacy-blocks.css`. The `.tk-page` frame and the Tasks guide table, which the old block had been styling, are now defined in the Task Master region.
- Unused old colour names removed from `css/tokens.css` (`--navy-*`, `--blue-100` to `--blue-700`, `--slate`, `--hero-to`). Kept on purpose: `--radius` (shared components and Workspace), `--blue-50`, `--radius-lg`, `--amber` (Workspace), `--amber` and `--hero-from` (frozen printed paper).
- Dead `.home-welcome` rules removed from `css/responsive-fixes.css`.
- `css/table-clarity.css` stays: the ledger look of every table and the paper isolation depend on it.

## Still to do when Workspace is redrawn

Remove `--radius`, `--blue-50`, `--radius-lg` from `css/tokens.css` once `css/workspace.css` no longer reads them; then do the dark and print pass and the final full check.

## Not yet confirmed

Phone acceptance of the Inbox and of Home's Messages, My work and Staff and team sections on a real phone (no browser was available when this was built).
