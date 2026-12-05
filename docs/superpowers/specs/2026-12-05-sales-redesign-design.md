# Sales redesign: design

Date: 5 Dec 2026. Branch: `redesign/dispensary-register`. Owner decision: "go ahead, with style and beauty" (5 Dec), after seeing the current pages in Light on a phone and a desktop.

## Intent

Bring the 12 Sales pages onto the Dispensary Register foundation, as Manager was, so the whole module reads as one ledger: ruled cards, serif titles, mono figures, one teal, three status colours that each mean one thing. The pharmacy staff enter a day's sales on a phone, so Add Entry must be the easiest page to use on a small screen. The owner reads the Dashboard on a phone and a desktop, so it must be calm and exact.

## Goals

- Every Sales page uses tokens only (no colour literals, no uppercase labels, no gradients outside paper).
- On screen, a negative figure is `(1,200)` in red and a gain in a diff is `+64,792` in green; no `−` on screen outside inputs and paper.
- Add Entry: the Total and Diff bar stays visible under the page tabs while typing; money fields in two columns on a phone.
- Dashboard keeps every number and chart; chart colours come from tokens (teal for the series that matters, greys for the rest, amber and red only where they carry meaning).
- The big cumulative total stays as the one bold element, flat, with a double rule and no glow (owner choice 5 Dec).
- Light and Dark both correct at 390 px and 1280 px.

## Non-goals and anti-goals

- No change to Sales rules, data, permissions, domain code or migrations.
- The Sale Report paper (on screen, copied, printed, e-mailed), the Sale Book preview and print, and the thermal slip are frozen. A change there is a failure even if it looks nicer.
- No new dependencies, no build step, no framework.

## Approaches considered

1. **Colour and type only**: restyle in place, same layouts. Lowest risk; leaves Add Entry hard to use on a phone and the sticky bar hidden.
2. **Restyle plus targeted layout fixes (chosen)**: as 1, plus a shared fix so the pinned total sits under the page tabs, a two-column money grid on phones, and calmer lists (Index, Daily Data, Deposit).
3. **Full Dashboard rethink**: fewer boxes, new narrative order. Biggest gain for the owner but changes what is on screen; deferred until the owner asks.

## Findings from the current pages

- The pinned Total bar on Add Entry (`.card.total-card`, `top: 0`) sits behind the sticky page-tab strip (`top: 70px`), so it is hidden while you scroll. Manager's petty-cash and ledger totals have the same fault. Fix once in the shell: it publishes the real offset as `--stick-top`.
- Dashboard banner has a gradient and glow; KPI labels are gold, spaced capitals; charts use orange, blue and purple.
- Shared widgets in `css/sales.css` (`.total-card`, `.table`, `.chip`, `.dlg`, `.toast`, month accordions) are used by other modules; they are restyled with the same tokens so no module is left behind.

## Decisions I took (the owner can reverse)

- Paper blocks in `css/sales.css` get `/* paper:begin */ ... /* paper:end */` markers and a guard test that pins them byte for byte; everything else is held to tokens.
- Shared helper `ledgerSigned(v)` in `js/shared/format.js`: `+1,200`, `(1,200)`, `0`.
- `.total-card` becomes a ruled register total (white card, double rule) on every page that uses it, Manager included.
