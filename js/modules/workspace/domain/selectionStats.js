// Count, Sum and Average of the selected cells, as a spreadsheet shows them at the foot of the window.
// It walks the cells that exist, not the rectangle, so selecting a whole column costs nothing extra.
export function selectionStats(sheet, range, calc = null, hiddenRows = null) {
  const shown = (ids, sizes, away) => new Set(ids.filter((id) => sizes?.[String(id)] !== 0 && !away?.has(id)).map(String));
  const rows = shown(range?.rowIds ?? [], sheet?.row_sizes, hiddenRows);
  const cols = shown(range?.colIds ?? [], sheet?.col_sizes, null);
  let count = 0;
  let numbers = 0;
  let sum = 0;
  for (const [key, cell] of sheet?.cells ?? []) {
    const [r, c] = key.split(':');
    if (!rows.has(r) || !cols.has(c)) continue;
    const isFormula = cell.formula !== null && cell.formula !== undefined;
    if (!isFormula && (cell.value === null || cell.value === undefined || cell.value === '')) continue;
    count += 1;
    const value = isFormula && calc ? calc.get(Number(r) || r, Number(c) || c) : cell.value;
    if (typeof value === 'number' && Number.isFinite(value)) {
      numbers += 1;
      sum += value;
    }
  }
  return { count, numbers, sum, average: numbers ? sum / numbers : null };
}
