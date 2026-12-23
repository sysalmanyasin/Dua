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

## Copy, cut and paste (feature 1)
1. In A1 type 5, in B1 type 7, in C1 type `=A1+B1`. Select C1 and press Ctrl+C (Mac: Cmd+C; phone: the Copy button). A coloured frame shows on C1.
2. Select C3 and press Ctrl+V (phone: Paste). C3 holds `=A3+B3`. Put 1 in A3 and 2 in B3: C3 shows 3.
3. Select A1:B1 (phone: Range button, tap A1, tap B1). Copy. Select E1 and use Paste special, Values only. E1 and F1 hold 5 and 7.
4. Select A1, press Ctrl+X (phone: Cut), select A5, paste. A1 is empty, A5 holds 5, and C1 now reads `=A5+B1`. The formula's answer is unchanged.
5. In Excel or Google Sheets copy a few cells with numbers, a code like 00123 and a 13-digit barcode, then paste into the sheet. The code keeps its zeros and the barcode its digits.
6. Copy from this sheet and paste into Excel or Google Sheets: the shown values arrive.
7. Select the last row of the sheet, copy two rows, paste at the last row: it is refused with a sentence saying how many rows are missing, and nothing changes.
8. As a viewer: Copy works; Cut and Paste are greyed out or refused.

## Undo and redo (feature 2, part 1)
1. Type 10 in A1, Enter. Change it to 20, Enter. Press Ctrl+Z (phone: the Undo button): A1 shows 10. Again: A1 is empty. The button's hover text says what it will undo.
2. Press Ctrl+Y (phone: Redo) twice: A1 goes back to 10, then 20.
3. Make a cell bold, paste something over a few cells, change a column width: Undo each, one at a time, newest first.
4. Two people: both open the workbook. Person 1 types 5 in B1. Person 2 types 7 in B1 (after refreshing). Person 1 presses Undo: B1 stays 7 and a message says it was changed by someone else.
5. (Migration 1114 is applied; needs PR #170 merged.) Insert a row, then Undo: the row goes. Redo: it comes back. Delete a row that has typing in it, then Undo: the row and its typing come back, and a formula that read it works again.
5b. Delete a sheet from its tab, then Undo: the sheet comes back with its cells. If you gave another sheet the same name meanwhile, Undo says the name is taken and changes nothing.
5c. Insert a row, have a second person type in it, then Undo: it is refused, nothing is removed.
6. As a viewer: the Undo button is greyed out.

## Delete, archive and restore a workbook
1. In the Workspace list, find a workbook you made. Tap **Delete**. It asks, saying the workbook moves to the Trash. Confirm: it leaves the list and a line says it is in the Trash, with **Undo**. Tap Undo: it is back.
2. Delete it again. Open the **Trash** tab: it is there, with **Restore** (and no Delete). Tap Restore, go back to **All**: it is back.
3. Tap **Archive** on a workbook: it says it is archived. Open it: you can read it, not change it. Tap **Unarchive**.
4. Open a workbook. At the bottom tap **Delete this workbook**. With text half-typed in a cell it refuses and says so. Press Enter, then try again: it asks, then returns you to the list, and the workbook is in the Trash.
5. As someone a workbook is shared with (not the owner): no Delete, Archive or Restore buttons show.

## Fill and AutoSum (feature 3)
1. Type 1 in A1 and 2 in A2. Select both. Drag the small square at the corner of the selection down 4 rows: A3 to A6 hold 3, 4, 5, 6. (Phone: put your finger on the square, it is bigger on a phone, and drag.)
2. Type Mon in B1 and drag its square down: Tue, Wed, Thu... Type Item 1 in C1 and drag down: Item 2, Item 3...
3. Put =A1*2 in D1. Drag its square down: D2 reads =A2*2.
4. Double-click the square of D1 while column C (to its left) has 6 rows of data: D fills down 6 rows.
5. Select A1:A5 and press Ctrl+D (phone: the Fill down button): A2 to A5 become copies of A1. Select A1:C1 and press Ctrl+R (phone: Fill right).
6. Type 5, 6, 7 in F1:F3. Select F4 and press Alt+= (phone: the Σ Sum button): F4 shows =SUM(F1:F3), 18.
7. Press Undo after each: the fill goes back in one step.
8. As a viewer: no square shows, and the Fill and Σ buttons are greyed out.

## Sort, hide and show, duplicate (feature 4, part 1; migration 1115 is applied; needs PR #193 merged)
1. In A1:B5 type a small table: A1 Name, B1 Qty; then pear 4, apple 1, fig 3, banana 2 under it. Select A1:B5. Tap **Sort**, then **Sort A to Z by this column**. The header stays; the fruit are in order and each quantity moved with its fruit. It says "Sorted 4 rows."
2. Tap **Undo**: the old order is back in one step. **Redo** sorts again.
3. **Sort**, **Sort range…**: tick "header row", sort by Qty Z to A, then by Name. Check the result.
4. Put =B2*2 in C2, C3 and C4 and sort again: each formula still reads its own row.
5. Select rows 3 and 4 (tap their numbers). Tap **Size**, **Hide selected rows**: they disappear, and a small marker shows on the next row number. Tap it: they come back. Do the same for a column.
6. Right-click (phone: hold) a sheet tab, **Duplicate**: a copy with the same cells appears at the end, named "... copy". Undo removes it.
7. On two phones/browsers: while one is open, change a cell inside the table on the other, then sort on the first: it says nothing was sorted, and nothing moved.

(Not yet in this script: everything after these.)

## Filter (feature 4, part 2; no database change)
1. Type a small table: A1 Item, B1 Qty, C1 Price; then Panadol 10 50, Brufen 0 85.5, Augmentin 12 400, Calpol 5 60 under it. Tap a cell in the Price column, then **Filter**.
2. Choose **Number is greater than**, type 60, **Apply**. Only Brufen and Augmentin (and the header row) remain. Above the grid it says "2 of 4 rows shown". The Price header has a small dot. The row numbers skip (the hidden rows are not gone).
3. Tap **Clear** (next to the count): all rows are back. Nothing was changed in any cell.
4. Filter again, then on a different column choose **Pick from the list**, untick some values, **Apply**: both rules apply together.
5. With a filter on, select two rows with a hidden row between them and press Delete (or paste, or Ctrl+D): it refuses and says some rows are hidden by the filter; nothing changed. Select one visible row and Delete: it works.
6. Select rows with a hidden row between them and Copy, then paste somewhere else: only the rows you could see are pasted.
7. Reload the page: the filter is still there. Open the same workbook in another browser or tab: it is not (it is only on your screen).
8. As a viewer (can only read): the Filter button works too.

## CSV import and export (feature 5, part 1; no database change)
1. In a sheet type: A1 Item, B1 Barcode, C1 Qty, D1 Received; then Panadol, 6281001234567, 10, and a date as 05/03/2026 typed as text. Add an Urdu word in another cell.
2. Tap **File ▾** → **Download this sheet as CSV**. A file called "<workbook> - <sheet>.csv" is saved. A line says how many rows and columns were saved and that CSV keeps values only.
3. Open that file in Excel or Google Sheets: the Urdu reads correctly and the barcode is all there.
4. Back in Workspace: **File ▾** → **Import a CSV file…**, choose that same file. The dialog shows the sheet name, the date choice and a one-line count. Tap **Import**.
5. A new sheet appears and is shown. The barcode is still text, the date is a real date (right-aligned, shown 05/03/2026), the old sheet is unchanged.
6. Try **Import** again choosing "Leave dates as text": the date stays as typed.
7. Select a few cells, **File ▾** → **Download the selected cells as CSV**: only those cells are in the file.
8. As a viewer (can only read): **File ▾** works, **Import** is greyed out.
9. Try a file over 5 MB (or any non-text file): it says so and imports nothing.

## Excel files (feature 5, part 2; no database change)
1. In a sheet type a header row (Item, Price, Received), a price with the currency format, a date with the date format, a bold header with a fill colour, and a barcode as text. Freeze the first row.
2. **File ▾ → Download this sheet as Excel**. A file "<workbook> - <sheet>.xlsx" is saved.
3. Open it in Excel (or Google Sheets): the header is bold with its colour, the price shows PKR, the date is a real date (change its format in Excel to check), the first row is frozen, hidden rows and columns are hidden, the barcode is intact.
4. In Excel change a cell and add a second worksheet, save. Back in Workspace: **File ▾ → Import a CSV or Excel file…**, choose it. The dialog lists the worksheets (the first visible one with data is chosen), the name and a one-line count. Tap **Import**.
5. A new sheet appears. Dates are dates, numbers are numbers, a barcode typed as text in Excel is still text. If the file had formulas, the message says how many were replaced by their results.
6. Try a password-protected workbook, or any file renamed to .xlsx: it says so and imports nothing.
7. With a filter on, **Download this sheet as Excel**: the rows the filter hides are not in the file and the message says how many.
8. As a viewer (can only read): the Excel download works, Import is greyed out.

## Print and save as PDF (feature 5, part 3; no database change)
1. In a sheet with a header row, some numbers (one with the currency format), a date and some bold or coloured cells, freeze the first row.
2. **File ▾ → Print or save as PDF…**. The dialog shows the choices. Leave them as they are and tap **Print**.
3. The browser's print window opens. Choose **Save as PDF** (on a phone: the share or PDF choice). The page shows a title line with the sheet name and the date and time (Pakistan time), then the table as in the grid: formats, colours, bold, borders.
4. Open the PDF: a sheet longer than one page repeats the header row on every page.
5. Print again, choose **Landscape** and turn on **Row numbers and column letters** and turn off **Gridlines**: the page changes accordingly. Make a wide sheet (many columns): the dialog says how small it will print; landscape makes it larger.
6. Select a few cells and print: choose "Only the selected cells". Only those cells are printed.
7. Hide a row and turn on a filter: neither the hidden row nor the filtered-out rows are printed (the screen says how many the filter left out).
8. Put Urdu text in a cell and print: it reads right to left and is not cut off at the start.
9. As a viewer (can only read): Print works.

## Conditional sums and more maths (feature 6, step c; no database change)
1. In a sheet type a small stock list: A1 Item, B1 Type, C1 Qty, D1 Price; then Panadol / Tablet / 10 / 50, Panadol Extra / Tablet / 3 / 120, Brufen / Tablet / 0 / 85.5, Calpol / Syrup / 12 / 400, Ventolin / Inhaler / 5 / 600 (rows 2 to 6).
2. In F1 type `=SUMIF(B2:B6,"Tablet",C2:C6)`: it shows 13. In F2 `=COUNTIF(C2:C6,">5")`: 2. In F3 `=SUMPRODUCT(C2:C6,D2:D6)`: 500+360+0+4800+3000 = 8660. In F4 `=AVERAGEIF(B2:B6,"Tablet",D2:D6)`: 85.1666...
3. In F5 `=SUMIF(A2:A6,"Panadol*",C2:C6)`: 13 (capitals do not matter, `*` means anything).
4. In F6 `=COUNTIF(B2:B6,"Gel")`: 0; `=AVERAGEIF(B2:B6,"Gel",C2:C6)`: `#DIV/0!`.
5. Change a quantity in C2: F1 and F3 change at once. Change C3's neighbour in a row a SUMIF reads through a shorter sum range (e.g. `=SUMIF(B2:B6,"Tablet",C2:C3)`, which still adds C2:C6): the answer follows C6 too.
6. Try `=MOD(-7,3)` (2), `=INT(-2.1)` (-3), `=ROUNDUP(1250,-2)` (1300), `=CEILING(2.5,2)` (4), `=FLOOR(2.7,0.5)` (2.5), `=SQRT(16)` (4), `=POWER(2,10)` (1024), `=MEDIAN(C2:C6)` (5), `=LARGE(C2:C6,2)` (10), `=SMALL(C2:C6,1)` (0).
7. `=SQRT(-1)` shows `#VALUE!` (there is no `#NUM!` in Sheets).

## Lookups (feature 6, step f; no database change)
1. In a sheet make a price list in A1:C6: A1 Barcode, B1 Name, C1 Price; then rows like 6281001 / Panadol / 50, 6281002 / Brufen / 85.5, 6281003 / Calpol / 400, 6281004 / Ventolin / 600, 6281005 / Disprin / 20. Make the barcodes TEXT (put an apostrophe or the Text format on them; a CSV import does this for you).
2. In E1 type `=VLOOKUP("6281003",A2:C6,2,FALSE)`: it shows Calpol. `=VLOOKUP("6281003",A2:C6,3,FALSE)`: 400.
3. `=VLOOKUP("6281009",A2:C6,2,FALSE)`: `#N/A` (not found). `=XLOOKUP("6281009",A2:A6,B2:B6,"not found")`: not found (your own message).
4. `=XLOOKUP("6281003",A2:A6,C2:C6)`: 400. `=INDEX(B2:B6,MATCH("6281004",A2:A6,0))`: Ventolin. `=MATCH("6281005",A2:A6,0)`: 5.
5. Try with the barcode without quotes: `=VLOOKUP(6281003,A2:C6,2,FALSE)` gives `#N/A` because a number is not the text "6281003" (the same in Excel).
6. Discount tiers: put 0, 100, 500, 1000 in G2:G5 and 0, 0.02, 0.05, 0.1 in H2:H5. `=VLOOKUP(750,G2:H5,2)` gives 0.05; `=VLOOKUP(99,G2:H5,2)` gives 0; `=XLOOKUP(750,G2:G5,H2:H5,"none",-1)` gives 0.05.
7. Wildcards: `=VLOOKUP("628100*",A2:C6,2,FALSE)` gives Panadol (the first that matches). Capitals do not matter: `=XLOOKUP("calpol",B2:B6,A2:A6)` gives 6281003.
8. Change a price in C4: `=VLOOKUP("6281003",A2:C6,3,FALSE)` follows it at once.

## Logic and checks (feature 6, step d; no database change)
1. In a sheet type a price list as in "Lookups" (barcodes as text in A2:A6, names in B2:B6, prices in C2:C6).
2. `=IFERROR(VLOOKUP("6281009",A2:C6,2,FALSE),"not found")` shows not found (not `#N/A`). With a barcode that exists it shows the name.
3. `=IFERROR(1/0,0)` shows 0. `=IFERROR(5,0)` shows 5.
4. With a quantity in E1: `=IFS(E1>10,"plenty",E1>0,"low",TRUE,"out")`: try 20 (plenty), 3 (low), 0 (out).
5. `=SWITCH(2,1,"one",2,"two","other")` shows two; `=SWITCH(9,1,"one",2,"two","other")` shows other; without the last argument it shows `#N/A`.
6. `=NOT(TRUE)` FALSE; `=XOR(TRUE,TRUE,TRUE)` TRUE.
7. Leave G1 empty: `=ISBLANK(G1)` TRUE; type 0 in it: FALSE. `=ISNUMBER(C2)` TRUE; `=ISNUMBER(A2)` FALSE (the barcode is text); `=ISTEXT(A2)` TRUE; `=ISERROR(1/0)` TRUE.
8. `=IF(ISBLANK(G1),"empty","filled")`.

## Text functions (feature 6, step e; no database change)
1. Type `Panadol Extra 500mg` in A1. In B1 `=LEFT(A1,7)` gives Panadol; `=MID(A1,9,5)` gives Extra; `=RIGHT(A1,5)` gives 500mg; `=LEN(A1)` gives 19.
2. `=UPPER(A1)`, `=LOWER(A1)`, `=PROPER("PANADOL EXTRA")` change the capitals.
3. `=FIND(" ",A1)` gives 8 (the first space); `=LEFT(A1,FIND(" ",A1)-1)` gives Panadol. `=SEARCH("extra",A1)` gives 9 (capitals do not matter); `=FIND("extra",A1)` gives `#VALUE!` (they do for FIND).
4. `=SUBSTITUTE(A1," ","-")` gives Panadol-Extra-500mg. `=TRIM("  a   b  ")` gives a b.
5. `=TEXT(1200.5,"#,##0.00")` gives 1,200.50; `=TEXT(0.256,"0.0%")` gives 25.6%; `=TEXT(42,"00000")` gives 00042; `=TEXT(1200,"""PKR ""#,##0")` gives PKR 1,200.
6. Put a date number (for example 46086, after an import) in D1: `=TEXT(D1,"dd/mm/yyyy")` gives 05/03/2026, `=TEXT(D1,"dddd d mmmm yyyy")` gives Thursday 5 March 2026.
7. `=VALUE("1,234.50")` gives 1234.5; `=VALUE("abc")` gives `#VALUE!`; `=IFERROR(VALUE(B9),0)` gives 0.
8. Put names in A5:A9 (leave A7 empty): `=TEXTJOIN(", ",TRUE,A5:A9)` joins them and skips the empty one. `=REPT("-",10)` gives ----------.
9. Urdu text: `=LEN("دوا")` gives 3; `=LEFT("دوا خانہ",3)` gives دوا.

## Date functions (feature 6, step g; no database change)
1. In A1 type `=TODAY()`. It shows a number. Give the cell a Date format: it shows today's date in Pakistan.
2. `=TEXT(NOW(),"dd/mm/yyyy h:mm AM/PM")` shows the date and time now. Wait two minutes without typing: the time moves on by itself.
3. Type `31/12/2026` in B1. `=DATEDIF(TODAY(),B1,"D")` shows the days left. A date already past gives `#VALUE!`.
4. `=DATE(2026,3,5)` with a Date format shows 05/03/2026. `=DAY(B1)` 31, `=MONTH(B1)` 12, `=YEAR(B1)` 2026.
5. `=EDATE("31/01/2026",1)` and `=EOMONTH(TODAY(),0)`, with a Date format: 28/02/2026 and the last day of this month.
6. `=TEXT(TODAY(),"dddd")` shows today's weekday name.
7. Print or download as Excel: the values match the screen.

