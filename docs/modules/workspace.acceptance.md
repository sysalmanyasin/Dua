# Workspace Sheets: owner acceptance script

Follow on a phone and on a desktop. Tick each line. Updated as features land (last: 3 Dec 2026).

## Click a cell to build a formula (bug 1a)
1. Open a workbook. In A1 type 2, Enter. In A2 type 2, Enter.
2. Select A3. Type `=`. Tap or click A1: the formula shows `=A1`.
3. Type `+`. Tap or click A2: the formula shows `=A1+A2`. The selected cell is still A3.
4. Press Enter (phone: the keyboard's Enter, or Save in the bar). A3 shows 4.
5. Select A4, type `=SUM(`, click A1, hold Shift and click A2 (phone: turn on the extend button, then tap A2): `=SUM(A1:A2`. Type `)`, Enter: shows 4.
6. Select A5, type `=A1`, then click A3: the cell is saved as `=A1` and the selection moves to A3 (a complete reference means the click moves).
7. On a phone, while a formula ends in `+`: tap "Stop pointing". Taps now move the selection again.

## Rename and delete a sheet from its tab (bug 1b)
1. Make a workbook with three sheets (the + button next to the tabs). Double-click a tab (phone: hold your finger on it for half a second, then choose Rename). Type a new name, press Enter. The tab shows the new name.
2. Try a name another sheet already has: it is refused, the box stays open with what you typed.
3. Right-click a tab (phone: hold it). Choose Move left, then Move right: the tab moves.
4. Right-click the MIDDLE tab, choose Delete. It asks, and says how many cells it holds. Say Delete: the tab goes.
5. Do 4 again on the FIRST tab and on the LAST tab, and on the tab that is open.
6. With one sheet left, hold or right-click its tab: Delete is greyed out and says a workbook needs at least one sheet.
7. Type something in a cell but do not press Enter, then try Delete on that same sheet's tab: it is refused and says to save or cancel first.

(Not yet in this script: everything after these two bugs.)
