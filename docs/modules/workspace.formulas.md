# Workspace formulas: the rules (Phase 6)

Written before the code, as `workspace.design.md` section 6 requires. If the code and this file disagree, fix one of them
the same day. Pure code in `js/modules/workspace/domain/formulas/`: no DOM, no network, no `eval`, no `new Function`.

## What is stored

A formula cell stores its text (`formula`, starts with `=`, at most 1,000 characters) and **no value**. Results are
calculated in the browser and never stored (the database check "not both value and formula" stays). The text uses A1
references. The server only stores text; the browser rewrites references when rows or columns are inserted or deleted.

## Values

A value is one of: a number (a finite double), text, a boolean, **empty** (`null`), or an **error value**
(`{ error: '#REF!' }` and so on). Errors are values: nothing in the engine throws for bad user input.

The six errors: `#REF!` (a reference that points nowhere), `#VALUE!` (wrong kind of value, wrong number of arguments,
a range where one value is needed, a result that is not a finite number, text longer than 32,767 characters),
`#DIV/0!`, `#NAME?` (unknown function or name, or text that is not a valid formula), `#CIRC!` (the cell is part of a
circular reference), `#N/A` ("not found": what the lookup functions give when the value is not there; added 12 Dec 2026). There is no `#NUM!`: a result that is not finite becomes `#VALUE!`, except division by zero.

A formula never ends as empty: an empty result is shown as 0 (`=A1` where A1 is empty shows 0).

## Syntax

- Numbers: `12`, `3.5`, `.5`, `1e3`, `2E-2`. Text: `"like this"`, a quote inside text is written twice (`"say ""hi"""`).
  `TRUE` and `FALSE` (any case). Error literals `#REF!`, `#VALUE!`, `#DIV/0!`, `#NAME?`, `#CIRC!`, `#N/A` (the rewrite writes
  `#REF!` into formulas whose reference was deleted).
- References: `A1`, `$A$1`, `A$1`, `$A1`, and ranges `A1:B9`. Columns A to CV (100), rows 1 to 10,000. A reference to a
  cell that is not in the sheet (beyond its current rows or columns) is `#REF!`. A range may be written either way round
  (`B9:A1` is `A1:B9`). **Same sheet only**: `Sheet2!A1` is a syntax error (decision N-10).
- Operators, from tightest to loosest: unary `-` and `+`; `^`; `*` `/`; `+` `-`; `&`; comparisons `= <> < > <= >=`.
  As in Excel, **unary minus binds tighter than `^`** (`-2^2` is 4) and `^` is **left to right** (`2^3^2` is 64).
  Parentheses group. The argument separator is a comma. Spaces are ignored outside text.
- Names are case-insensitive. A word followed by `(` is a function; a word shaped like a reference (`LOG10` without a
  bracket) is a reference; any other word is `#NAME?`. At most 64 levels of nesting.

## Functions (12, then 19 in "Conditional sums and more maths", 5 in "Lookups", 9 in "Logic and checks", 16 in "Text" and 10 in "Dates and times", below)

| Function | Arguments | Result |
|---|---|---|
| `SUM` `AVERAGE` `MIN` `MAX` | 1 or more | over the numbers; `AVERAGE` of no numbers is `#DIV/0!`; `SUM` of none is 0; `MIN` and `MAX` of none are 0 |
| `COUNT` | 1 or more | how many numbers |
| `COUNTA` | 1 or more | how many are not empty (text, `""`, booleans and errors all count) |
| `IF(test, then, else)` | 2 or 3 | only the chosen branch is evaluated; a missing `else` is `FALSE` |
| `AND` `OR` | 1 or more | every argument is evaluated (a later error still wins); needs at least one logical value, otherwise `#VALUE!` |
| `ROUND(x, digits)` | 1 or 2 | digits default 0; whole digits only (fraction dropped), clamped to -15..15 |
| `ABS(x)` | 1 | absolute value |
| `CONCAT(a, b, ...)` | 1 or more | the arguments as text, joined; ranges are joined in row order |

Wrong number of arguments is `#VALUE!`. Any other function name is `#NAME?`.

## Reference arguments and literal arguments

`SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `COUNTA`, `AND`, `OR` treat the two differently, as spreadsheets do:

- **Cells and ranges** (`A1`, `A1:B9`): text, booleans and empty cells are **ignored** (`COUNTA` counts all but empty).
- **Typed values** (`5`, `"3"`, `TRUE`, `A1+1`, `IF(...)`): coerced. `"3"` is 3, `TRUE` is 1, `""` or `"abc"` is `#VALUE!`.

An error anywhere in the arguments is the result, the first one in argument order (inside a range: row by row, left to
right). **COUNT and COUNTA are the exception: they never return an error from their arguments** (COUNTA counts an error as
a value, COUNT ignores it). A range where a single value is needed (`=A1:B2+1`, the test of `IF`, `ROUND`'s argument) is `#VALUE!`; there is
no implicit intersection.

## Converting between kinds

- **To a number** (arithmetic, `ROUND`, `ABS`, typed arguments): a number stays; `TRUE` 1, `FALSE` 0; empty 0; text only if
  it is a plain number (optional sign, digits, optional decimal, optional exponent, surrounding spaces ignored), else
  `#VALUE!`. Not accepted as text numbers: `1,200`, `5%`, `0x10`, `Infinity`.
- **To text** (`&`, `CONCAT`): a number as in the grid (whole numbers exactly, others to 15 significant digits, so
  `0.1+0.2` gives `0.3`); `TRUE` or `FALSE`; empty is `""`.
- **To true or false** (`IF` test, `AND`, `OR`): a boolean stays; a number is true unless 0; the text `"TRUE"` or
  `"FALSE"` (any case); empty is false; other text is `#VALUE!`.
- **Comparisons** (`=` `<>` `<` `>` `<=` `>=`): two numbers numerically; two texts case-insensitively by code point (no
  locale: the same answer on every phone); two booleans `FALSE` before `TRUE`. Different kinds: numbers sort before text
  before booleans, so `5<"a"` is true and `5="5"` is false. An empty cell takes the kind of the other side (0, `""` or
  `FALSE`); empty with empty is equal. An error on either side is the result.

## Arithmetic

Plain JavaScript doubles. `x/0` is `#DIV/0!`; `0^-1` is `#DIV/0!`; `0^0` is 1; any other result that is not finite (overflow,
`(-8)^(1/3)`) is `#VALUE!`. `-0` is shown as 0.

**ROUND is half away from zero** on the decimal reading of the number: 2.5 gives 3, -2.5 gives -3, `ROUND(1.005, 2)` gives
1.01 (not 1.00, which a naive `Math.round(x*100)/100` gives). It first reads the number to 15 significant digits, then
rounds. Negative digits round to tens, hundreds: `ROUND(1250, -2)` is 1300.

## Conditional sums and more maths (12 Dec 2026, "step c")

Nineteen functions: `SUMIF` `SUMIFS` `COUNTIF` `COUNTIFS` `AVERAGEIF` `COUNTBLANK` `SUMPRODUCT` `PRODUCT` `MEDIAN` `LARGE`
`SMALL` `MOD` `INT` `ROUNDUP` `ROUNDDOWN` `CEILING` `FLOOR` `POWER` `SQRT`. There is still no `#NUM!`: where Excel gives it, we give
`#VALUE!` (or `#DIV/0!` where a division by zero is meant), as everywhere else.

**Ranges as tables.** The functions that need to know which cell lines up with which (`SUMIF` and friends, `SUMPRODUCT`, `LARGE`,
`SMALL`, `COUNTBLANK`) take **a cell or a range** (`C2:C8`, `A1`). `SUMPRODUCT` also takes any one value (`2`, `A1*2`), which is
a 1 by 1 table. Every other argument that must be a table (the `range` of `SUMIF`, ...) is `#VALUE!` when it is typed text or a
number. A range outside the sheet is `#REF!`. Cells are read row by row, left to right; the first error found wins.

**The size rule for the sum range.** In `SUMIF` and `AVERAGEIF` the optional third argument may be written with any size: only
its top-left cell counts, and the cells used are as many rows and columns as the first argument has, starting there (as Excel does).
`SUMIF(B2:B8,"Tablet",C2:C3)` adds `C2:C8`. If that window runs past the sheet the result is `#REF!`. (The dependency graph knows:
changing `C7` recalculates it.) In `SUMIFS`, `COUNTIFS` every range must have exactly the same rows and columns, otherwise `#VALUE!`.

**Criteria** (`SUMIF`, `SUMIFS`, `COUNTIF`, `COUNTIFS`, `AVERAGEIF`). A criterion is a value or text such as `">5"`. An error as a
criterion is the result. An empty cell as a criterion counts as 0. Text longer than 255 characters is `#VALUE!`.

- A **number** `5` (or the text `"5"`, `"=5"`) matches a cell holding the number 5, and a text cell that reads as a plain number equal to 5
  (`"5"`, `"5.0"`; Excel does the same, which is why barcodes stored as text still match). It does not match an empty cell
  (`0` does not match empty), a boolean, or other text.
- `TRUE` or `FALSE` typed (not in quotes) matches only boolean cells with that value.
- Text begins with an operator, longest first: `>=` `<=` `<>` `>` `<` `=`; no operator is `=`. What follows is the operand
  (spaces kept for text; spaces around a number are ignored).
- **Equality with a number operand:** as the number case above. **`<>` number:** everything else, text and empty cells and errors
  included. **`<` `<=` `>` `>=` with a number operand:** only cells holding numbers (text numbers, booleans, empty cells never match).
- **Equality with a text operand:** the text cells (not numbers, not empty cells) whose text equals it, **capitals ignored**, no
  trimming, with the wildcards `*` (any run of characters, including none), `?` (exactly one character) and `~` to mean "the next
  character literally" (`~*`, `~?`, `~~`). So `"Panadol*"` matches `Panadol Extra`. **`<>` text:** every cell that does NOT match.
  **`<` `<=` `>` `>=` with a text operand:** text cells only, compared as everywhere else (case-insensitive, by code point).
- **Empty operand** (`""` or `"="`): matches empty cells and cells holding the empty text (a formula that gives `""`). `"<>"`: every cell that
  is not empty and not empty text.
- A cell holding an error matches only through `<>`. In the cells to be added, an error in a matching cell is the result.

**`SUMIF(range, criteria, [sum_range])`**, **`SUMIFS(sum_range, criteria_range1, criteria1, ...)`**: add the numbers of the matching rows
(text, booleans and empty cells in the sum range are ignored). Without `sum_range`, `SUMIF` adds the matching cells of `range` itself.
`SUMIFS` needs 3 arguments, then pairs (an even number of arguments is `#VALUE!`). All criteria must match (AND). No match gives 0.
**`COUNTIF(range, criteria)`**, **`COUNTIFS(range1, criteria1, ...)`**: how many cells (rows, for `COUNTIFS`) match; 0 when none.
**`AVERAGEIF(range, criteria, [average_range])`**: the average of the numbers in the matching cells; none gives `#DIV/0!`.
**`COUNTBLANK(range)`**: empty cells plus cells holding the empty text; one argument, a cell or a range.

**`SUMPRODUCT(array1, [array2, ...])`**: multiplies the entries that line up and adds the products. Every argument must have the same rows and
columns (`#VALUE!` otherwise). An entry that is not a number (text, boolean, empty) counts as 0. A single argument gives the sum of its
numbers. No array arithmetic inside (`SUMPRODUCT((A1:A5>2)*B1:B5)` is `#VALUE!`, because a range inside an operator is `#VALUE!` here).

**`PRODUCT(a, ...)`**: multiplies the numbers (cells and ranges as for `SUM`: text, booleans and empty cells are ignored; typed values are
coerced). No numbers at all gives 0. **`MEDIAN(a, ...)`**: the middle number (the average of the two middle ones for an even count), same argument
rules; no numbers is `#VALUE!`. **`LARGE(array, k)`**, **`SMALL(array, k)`**: the k-th largest or smallest number of a cell or range; `k` is rounded
UP to a whole number (1.2 is 2); fewer than `k` numbers, or `k` below 1, is `#VALUE!`; text, booleans and empty cells are not counted; an error cell is the
result.

**Whole-number maths**, all on the decimal reading of the number (15 significant digits, as `ROUND`), so `0.1+0.2` behaves as 0.3 here:
`MOD(n, d)`: the remainder, with the sign of `d` (`MOD(-7,3)` is 2, `MOD(7,-3)` is -2); `d` of 0 is `#DIV/0!`; a tiny leftover that is only floating-point dust
(`MOD(0.3,0.1)`) is 0. `INT(x)`: rounds DOWN to a whole number (`INT(-2.1)` is -3). `ROUNDUP(x, digits)`: away from zero, `ROUNDDOWN(x, digits)`:
toward zero; digits default 0, may be negative (`ROUNDUP(1250,-2)` is 1300), clamped to -15..15 and cut to a whole number like `ROUND`.
`CEILING(x, significance)`: the next multiple of `significance` up (toward +infinity); `FLOOR(x, significance)`: the next multiple down; significance
defaults to 1. A positive `x` with a negative significance is `#VALUE!`. `CEILING(x, 0)` is 0, `FLOOR(x, 0)` is `#DIV/0!`. Both follow Excel:
`CEILING(-2.5, 2)` is -2, `CEILING(-2.5, -2)` is -4, `FLOOR(-2.5, 2)` is -4, `FLOOR(-2.5, -2)` is -2. `POWER(x, y)` is `x^y` (same results and errors as `^`).
`SQRT(x)`: a negative `x` is `#VALUE!`.

## Lookups (12 Dec 2026, "step f")

Five functions: `MATCH` `INDEX` `VLOOKUP` `HLOOKUP` `XLOOKUP`. A lookup that finds nothing gives `#N/A`; together with `IFERROR`
(a later step) that is how "not in the list" is handled. Table arguments are a cell or a range, nothing else (a typed number or text
there is `#VALUE!`; a range past the sheet is `#REF!`). The value to look for is one value: an empty cell counts as 0, an error is the result.

**Which values are equal.** Numbers equal numbers, text equals text with **capitals ignored** (no trimming), a boolean equals the same boolean.
**There is no conversion between kinds**: the number 6281003 does not find the text "6281003" (the same as in Excel). A barcode typed into a
formula as a number only finds a barcode stored as a number; put the barcode in quotes or store both the same way. Empty cells are never found,
and error cells are skipped. Ordering (for the "or the next smaller/larger" searches) only compares values of the same kind: numbers with
numbers, text with text (capitals ignored, by code point), `FALSE` before `TRUE`; cells of another kind are passed over.

**`MATCH(value, array, [match_type])`**: the position (1 for the first cell) of `value` in a single row or a single column
(`#N/A` for a table with more than one row and column). `match_type` is `1` (the default): the LAST position whose value is not
above `value`, for a list sorted from small to large; `0`: the first value equal to it, and for text the wildcards `*`, `?`, `~`
work as in `COUNTIF`; `-1`: the LAST position whose value is not below `value`, for a list sorted from large to small. Any number above 0 is read as
1 and below 0 as -1; anything that is not a number is `#VALUE!`. With an unsorted list the answer for 1 and -1 is simply that last
position (the list is not checked). Nothing found is `#N/A`.

**`INDEX(array, row, [column])`**: the cell at that row and column of the table (1 is the first). In a single column (or single row), the one number
is the position and `column` may be left out. In a table with several rows and columns both are needed (`#VALUE!` without the
column, because a whole row or column would need an array result, which Sheets does not have). A number is cut to a whole number (2.9 is 2);
below 0, or 0 (the "whole row or column" of Excel), or text, is `#VALUE!`; past the end of the table is `#REF!`. The result is the cell
itself: an empty cell shows as 0 on its own and as empty inside a larger formula, like any reference.

**`VLOOKUP(value, table, column, [range_lookup])`**: look in the FIRST COLUMN of `table` and give the cell in column number `column` (1 is that first
column) of the row found. `range_lookup` TRUE (default): as `MATCH` with 1 (the first column sorted small to large; the last row not above `value`);
FALSE or 0: as `MATCH` with 0 (an exact match, wildcards in text). `column` is cut to a whole number; below 1 or text is `#VALUE!`, past the
table's width is `#REF!`; nothing found is `#N/A`. **`HLOOKUP(value, table, row, [range_lookup])`** is the same on the FIRST ROW,
giving row number `row`.

**`XLOOKUP(value, lookup_array, return_array, [if_not_found], [match_mode], [search_mode])`**: `lookup_array` is one row or one column and
`return_array` the same shape and length (one row/column; a table with several columns would need to spill: `#VALUE!`). Gives the item of
`return_array` at the position found. Not found: the value of `if_not_found` (worked out only then, so an error in it matters only then), or `#N/A` if there is none.
`match_mode` 0 (default) exact (NO wildcards); -1 exact, else the largest value below `value`; 1 exact, else the smallest value above `value`;
2 exact with wildcards (`*`, `?`, `~`). `search_mode` 1 (default) first to last; -1 last to first; 2 and -2 are "binary search" in Excel and
here are read as 1 and -1 (the same answers on a sorted list). Among equal candidates the first one in the search direction wins, for
exact matches and for "the next smaller/larger" alike. Any other mode is `#VALUE!`.

## Logic and checks (12 Dec 2026, "step d")

Nine functions: `IFERROR` `IFS` `SWITCH` `NOT` `XOR` `ISBLANK` `ISNUMBER` `ISTEXT` `ISERROR`.

**`IFERROR(value, value_if_error)`**: the value, unless it is any of the six errors; then `value_if_error`. The second argument is worked out only
when it is needed (an error in it matters only then). A range as the first argument is `#VALUE!` as everywhere, and so gives `value_if_error`.
This is how a lookup that finds nothing becomes a friendly word: `=IFERROR(VLOOKUP(A1,B:C,2,FALSE),"not found")`. A cell that only READS a circular
reference gets `#CIRC!` and so `IFERROR` replaces it; a cell that is itself in the circle is still `#CIRC!`.

**`IFS(condition1, value1, condition2, value2, ...)`**: the value that goes with the first condition that is true. Conditions are worked out in order and
stop at the first true one; the values that are not chosen are never worked out. Pairs only (an odd number of arguments is `#VALUE!`). No condition true
gives `#N/A`. A condition is read as in `IF` (text other than TRUE and FALSE is `#VALUE!`); an error in a condition that is worked out is the result.
**`SWITCH(expression, case1, result1, case2, result2, ..., [default])`**: the result that goes with the first case equal to the expression, then
nothing else is worked out; with an even number of arguments the last one is the default; no match and no default is `#N/A`. Equality is the lookup
kind (numbers with numbers, text with text with capitals ignored, booleans with booleans, no conversion: the number 2 is not the text "2"); an empty
expression counts as 0; an error in the expression, or in a case that is worked out, is the result.

**`NOT(x)`**: TRUE for FALSE and the other way round, read as in `IF` (0 is FALSE, any other number TRUE, empty is FALSE). **`XOR(a, ...)`**: TRUE
when an odd number of the arguments are TRUE; arguments are read as in `AND` and `OR` (typed values are converted, cells and ranges count only booleans
and numbers, text and empty cells are ignored, at least one logical value is needed or `#VALUE!`).

**The `IS` checks** take exactly one value and never give an error themselves. A range counts as `#VALUE!`, as everywhere. **`ISBLANK(x)`**: TRUE only for an
empty cell (not for `0`, not for `""`, not for a formula that gives `""`). **`ISNUMBER(x)`**: a number (not the text "5", not a boolean, not an empty cell).
**`ISTEXT(x)`**: text, including the empty text `""` (not a number, not an empty cell). **`ISERROR(x)`**: any of the six errors.

## Text (12 Dec 2026, "step e")

Sixteen functions: `LEFT` `RIGHT` `MID` `LEN` `TRIM` `UPPER` `LOWER` `PROPER` `TEXT` `VALUE` `SUBSTITUTE` `FIND` `SEARCH` `CONCATENATE` `TEXTJOIN` `REPT`.

**Text from any value.** An argument that is "text" is converted as `CONCAT` does it: a number as it is shown by default (`generalNumber`: `1200.5`, `0.1`), `TRUE`/`FALSE`
for a boolean, an empty cell as the empty text, an error is the result. **Positions and lengths count characters** (a letter, an Urdu letter with its
marks as separate characters, an emoji is one), not Excel's 16-bit units; so `LEN("😀")` is 1 here (2 in Excel). A number of characters or a position is
cut to a whole number toward zero (`LEFT("abc",1.9)` is `a`). A text longer than 32,767 characters is `#VALUE!`.

**`LEFT(text, [n])`**, **`RIGHT(text, [n])`**: the first or last `n` characters (default 1); `n` of 0 gives the empty text, more than the length gives all of it, below 0 is `#VALUE!`.
**`MID(text, start, n)`**: `n` characters from position `start` (1 is the first); `start` below 1 or `n` below 0 is `#VALUE!`; `start` past the end gives the empty text.
**`LEN(text)`**: the number of characters. **`REPT(text, n)`**: the text repeated `n` times (0 gives the empty text; below 0, or a result over 32,767 characters, is `#VALUE!`).

**`TRIM(text)`**: removes spaces (the ordinary space only, as in Excel; a non-breaking space stays) from the start and end and
leaves one space where there were several inside. **`UPPER`**, **`LOWER`**: all letters, in any script that has the two cases (the length can change: the German `ß` in capitals is `SS`).
**`PROPER(text)`**: the first letter of every run of letters in capitals and the rest in small letters; a run ends at any character that is not a letter, as in Excel
(`PROPER("o'neil 2nd")` is `O'Neil 2Nd`).

**`SUBSTITUTE(text, old, new, [instance])`**: every `old` replaced by `new`, capitals matter; with `instance` only that occurrence (1 is the first; below 1 is `#VALUE!`; one that
does not exist changes nothing). An empty `old` changes nothing. **`FIND(find, within, [start])`**: the position of `find` in `within`, capitals matter, no wildcards, searching
from position `start` (default 1); not found, or `start` below 1 or past the end of `within` (one past the end is allowed for an empty `find`), is `#VALUE!`; an empty `find` gives `start`.
**`SEARCH(find, within, [start])`**: the same, capitals ignored, and `*`, `?`, `~` work as in `COUNTIF` (`SEARCH("p*l","a Panadol")` is 3); a `find` that uses wildcards and is longer than 255 characters is `#VALUE!`.

**`CONCATENATE(a, b, ...)`**: joins the values; each argument must be one value (a range is `#VALUE!`; use `CONCAT` or `TEXTJOIN` for ranges). **`TEXTJOIN(delimiter, ignore_empty, a, ...)`**:
joins with `delimiter` between; `ignore_empty` TRUE leaves out empty cells and empty texts, FALSE keeps them (as empty pieces); the pieces may be values, cells and ranges (read row by row).

**`VALUE(text)`**: text as a number. A number gives itself. Accepted: the forms a number is typed in (`12`, `-3.5`, `.5`, `1e3`), with spaces around, with thousands commas in the right
places (`1,234.50`), and a `%` at the end (`12%` is 0.12). Anything else, the empty text and booleans are `#VALUE!`; an empty CELL gives 0. (It does not read dates.)

**`TEXT(value, format)`**: the value as text in a format code. A value that is text but not a finite number (`"abc"`, `"1e999"`) is returned as it is; a boolean gives `TRUE` or `FALSE`; an empty cell is 0.
Rounding is half away from zero on the decimal reading (as `ROUND`). A negative number gets a `-` in front of everything, except when the number rounds to zero (no `-0.00`). The format code is ONE section (no `;`); an empty format code gives the empty text:

- **Numbers:** `0` is a digit that is always shown, `#` a digit shown only if needed, `,` between two of them groups thousands (a comma first or last is an error), `.` starts the decimals (at most 15 decimals; a `#` after the point is a decimal that may be left out; when all
  of them are left out the point goes too, which Excel does not do), a single `%` (two are an error) multiplies by 100 and is shown. Text in double quotes, and the characters space `-` `+` `(` `)` `/` `:` `$`, are copied as they are, before or after the digits.
  Examples: `0` rounds to a whole number, `0.00`, `#,##0`, `#,##0.00`, `00000` (`TEXT(42,"00000")` is `00042`), `0.0%`, `"PKR "#,##0.00`, `#,##0 "tablets"`.
- **Dates:** a format made only of `yyyy` `yy` `mmmm` `mmm` `mm` `m` `dddd` `ddd` `dd` `d` (any case; a run of 4 or more `m` or `d` is the full name, 3 or more `y` the four-digit year, `yy` or `y` two digits) and the separators space `-` `/` `.` `,` `:` and quoted text: the number is a date number (days since 30 December 1899; the whole part only; 1901 to 2199 only,
  otherwise `#VALUE!`). `mmmm` and `dddd` give the English month and weekday names, `mmm` and `ddd` their first three letters.
- **Times:** see "Time codes in TEXT" under "Dates and times".
- Any other format code (a second section, a letter that is not a date code, `E+`, `@`, colours, conditions) is `#VALUE!`.

## Dates and times (23 Dec 2026, "step g")

Ten functions: `TODAY` `NOW` `DATE` `YEAR` `MONTH` `DAY` `EDATE` `EOMONTH` `DATEDIF` `WEEKDAY`.

**The date system** (`workspace.design.md`, "CSV import and export"): a date is the whole number of days since 30 December 1899; a time
of day is the fraction of a day. Dates run from 1 January 1901 (367) to 31 December 2199 (109574). Anything outside is `#VALUE!`.
A date function gives a plain NUMBER: give the cell a Date format to see it as a date (the engine never changes a format).

**A date argument** (written D below) is:

- a number from 367 up to, not including, 109575; the time part is dropped;
- or text that is such a number, or a real date written `yyyy-mm-dd`, or `d/m/yyyy`, `d-m-yyyy`, `d.m.yyyy` (**day first**, as dates are written in
  Pakistan; one separator, four-digit year, spaces around ignored, no time of day). Cells typed before 23 Dec 2026 can hold TEXT dates, which is why this is needed;
- anything else is `#VALUE!`: other text, a boolean, an empty cell (Excel reads it as January 1900), a range. An error is the result.

Arithmetic and comparisons do NOT read text dates: `=A1-TODAY()` on a text date is `#VALUE!`, and `=A1<TODAY()` is FALSE (text sorts after numbers).
`=EDATE(A1,0)` turns a text date into a date number.

**Typing and pasting** a whole date in one of these forms stores the date NUMBER and gives the cell a `dd/mm/yyyy` format (an existing date
format is kept, other number formats are replaced, other styling stays). Editing shows `dd/mm/yyyy`. Start with an apostrophe to keep text.
Anything else (short or missing year, time of day, impossible date) stays text. Old text dates are not converted.

**Counts** (months, a weekday type, the parts of `DATE`) are read as numbers and cut toward zero.

- **`TODAY()`**: today's date number in Pakistan (Asia/Karachi). **`NOW()`**: the same plus the time of day, to the second. No arguments.
- **`DATE(year, month, day)`**: the date number. Month and day roll over (`DATE(2026,13,1)` is 1 January 2027, `DATE(2026,1,0)` is 31 December 2025).
  The year is taken as written: a year below 1900 is `#VALUE!` (Excel adds 1900 to it). The result must be in range.
- **`YEAR(D)`** **`MONTH(D)`** **`DAY(D)`**: the parts.
- **`EDATE(D, months)`**: the same day that many months later (or earlier, if negative); a day the month does not have becomes its last day
  (31 January plus 1 month is 28 or 29 February). **`EOMONTH(D, months)`**: the last day of that month.
- **`WEEKDAY(D, [type])`**: type 1 (default) Sunday 1 to Saturday 7; 2: Monday 1 to Sunday 7; 3: Monday 0 to Sunday 6; 11 to 17: 1 to 7 starting on
  Monday (11), Tuesday, ... Sunday (17). Any other type is `#VALUE!`.
- **`DATEDIF(start, end, unit)`**: both are D; `start` after `end` is `#VALUE!`. The unit (any case): `"D"` days; `"M"` whole months (a month is whole
  only when the end day reaches the start day: 31 January to 28 February is 0); `"Y"` whole years (months / 12); `"YM"` months left after the years;
  `"MD"` days left after the whole months; `"YD"` days left after the whole years. For `MD` and `YD` the start is first moved forward as `EDATE` does,
  so they are never negative. **Excel can differ for `MD` and `YD`** around month ends and 29 February (its `MD` can be negative). Other units are `#VALUE!`.

### Time codes in TEXT

`h` `hh` (hour), `m` `mm` (minute), `s` `ss` (second), `AM/PM` (any case; makes the hour 1 to 12). One letter shows no leading zero.

- `m` or `mm` means **minutes** when the date or time code before it is an hour, or the one after it is a second; otherwise it is the month. `mmm` is always the month.
- Three or more `h` or `s`, `A/P`, elapsed time `[h]` and fractions of a second are `#VALUE!`.
- The number is first rounded to the nearest second, then cut: 14:05:59 shown as `hh:mm` is `14:05`.
- A code with only time parts takes any number from 0 up to (not including) 109575 and shows its time of day; a code with any date part needs a date in range.

### When TODAY and NOW are worked out

- The clock is read **once each time a sheet is calculated**, so every `TODAY` and `NOW` in it agrees.
- A sheet is calculated when it is opened or shown, after any change (yours, or one pulled from someone else), and at the moment of print, export, copy, sort or filter.
- On screen, a sheet that uses `TODAY` or `NOW` is also recalculated **when the minute changes** (checked every 15 seconds, and on coming back to the app),
  but not while a cell has an unsaved edit: it follows after Save or Cancel. A sheet without them is not touched.
- Nothing is stored or sent. Each person sees the value from their own device's clock, converted to Pakistan time; a wrong device clock gives a wrong date.

## Circular references

Detected from the dependency graph, not from what happens to run, so `=IF(TRUE,1,A1)` in `A1` is circular. A cell on a
cycle (a cell that refers to itself, directly, through other cells, or through a range that contains it) is `#CIRC!`. Cells
that depend on it get `#CIRC!` too (an error is passed on like any other).

## Recalculation

One graph per sheet: each formula cell lists the cells and ranges it reads. Changing cells recalculates only those cells
and everything that depends on them, in dependency order. The engine is iterative (a chain of 50,000 formulas does not
overflow the stack). A test checks that incremental recalculation always gives the same answer as recalculating
everything from scratch.

## Inserting and deleting rows and columns

The text of every formula is rewritten (`rewrite.js`), keeping the author's spacing and `$` marks:

- Insert n rows at position p: a row at or after p moves down by n. A range that spans the insertion point grows.
- Delete rows: a reference to a deleted row becomes `#REF!`; rows after it move up. A range loses its deleted rows and
  shrinks; a range with no rows left becomes `#REF!`. Same for columns.
- `translateFormula` (for copy and paste): relative parts move by the offset, `$` parts stay; a result outside the
  sheet becomes `#REF!`.

## How it shows up in the app (Phase 6 integration)

- A formula cell shows its **result**, formatted with the cell's number format; the bar above the grid shows the formula text
  and "Shows: result". Errors show in red, centred (`#DIV/0!`, `#CIRC!`, ...).
- Typing `=` starts a formula. The editor checks it with the parser and refuses one that cannot be read, with a plain reason
  ("This formula cannot be read: The formula ends too soon."). It accepts unknown function names: the cell shows `#NAME?`.
  To store text that begins with `=`, start with an apostrophe (`'=not a formula`).
- A number that does not fit its column is shown as `####` (never cut short, which would look like a different number); the
  bar always has the full value.
- Results are rebuilt whenever the sheet's version moves (every change, ours or anyone's) and when another sheet is shown.
  `domain/formulas/sheetCalc.js` maps the sheet's stable row and column ids to the engine's positions.
- Rewriting formulas for inserted or deleted rows is ready (`rewrite.js`) but nothing calls it yet: the row and column
  screens (Phase 5, increment 7) must store the rewritten text in the same batch as the structure change. A test proves the
  numbers stay the same when they do.

## Point mode: clicking cells while typing a formula (3 Dec 2026)

Code: `domain/pointMode.js` (pure), `ui/cellEditor.js` (the draft), `ui/gridView.js` (clicks and borders). Tests:
`tests/unit/workspace-point-domain.test.js`, `tests/unit/workspace-point-mode.test.js`.

**The rule: does the next click POINT (put a reference in) or MOVE (select that cell, saving first)?**

It points when ALL of these hold, looking at the caret (or the selected piece of text) in the box being typed in:

1. the draft starts with `=` and the caret is after the `=`;
2. the caret is not inside a quoted text (an odd number of `"` before it);
3. the last character before the caret, ignoring spaces, is `=` or one of `+ - * / ^ & < > ( , :`;
4. the next character after the caret, ignoring spaces, is not part of a name, number or quoted text.

Or: the caret is right after a reference that the last click put in and the text has not changed since. Then the click
REPLACES that reference (Shift, or the toolbar's extend button, grows it into a range `A1:B3` from the first click).

Everything else MOVES, exactly as before: a formula that ends in a complete reference (`=A1`), a `)` (`=SUM(A1)`), a number,
a name, or a plain text cell. The old rule stays: moving to another cell saves what was typed first.

Details:
- The selected cell does not change while pointing. The reference is written without `$` (F4 adds them).
- A click on a row or column header does nothing in point mode (whole-row and whole-column references do not exist yet).
- Arrow keys do the same from the keyboard: from the cell being edited at first, then from the last pointed cell; Shift grows a
  range. Outside point mode the arrows save and move as before. Enter or Tab saves; Esc cancels. F4 cycles `A1`, `$A$1`,
  `A$1`, `$A1` on the reference at the caret (a range changes both ends).
- Works from the box over the cell and from the formula bar. They share one draft.
- A finger: tap a cell. Dragging scrolls (it does not select), so a range by finger uses the extend button. **Stop pointing**
  (shown while a tap would point) turns the rule off until the person types again, and Save / Cancel are in the bar.
- While a formula is edited, each reference is coloured in a line under the bar and the cells it points at get a border of
  the same colour. (The text inside the box itself is not coloured; a text box cannot do that without a mirror layer.)
- Not yet: pointing at another sheet (comes with cross-sheet references).

## Limits and safety

Formula length 1,000; nesting 64; a text result at most 32,767 characters (else `#VALUE!`); the fuzz test feeds random text
and checks that nothing throws and nothing is executed. ESLint already bans `eval` and `new Function`.

## Not in this phase

Other sheets, whole-column references (`A:A`), `%`, named ranges, array formulas, `TIME` `HOUR` `MINUTE` `SECOND` `DATEVALUE`,
localised separators. Each would be a new decision.

## Other sheets (in progress, branch `workspace/cross-sheet`)

`Sheet2!A1`, `'My sheet'!A1:B9`. Names ignore capitals. The sheet is written once per range. A missing sheet is `#NAME?`.

Done: lexer, parser, engine (workbook form), rewrite helpers.

Not done, so **do not merge yet**: the grid calculates across sheets, but sort, filter, print, CSV and copy still calculate one sheet (they show `#NAME?`);
insert, delete and rename do not yet update other sheets' formulas; the save guard does not check the referenced sheet's
structure (needs a migration); picking cells on another sheet while typing.
