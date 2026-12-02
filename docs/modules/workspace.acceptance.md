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

(Not yet in this script: renaming and deleting sheets from the tab, and everything after.)
