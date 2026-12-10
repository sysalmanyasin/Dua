// Sort on the screen (feature 4). The rules are in domain/sort.js; the sort goes through the same sender as every other toolbar action
// (`act`), as ONE all-or-nothing operation (migration 1115), so Undo, the waiting rules and the retry with the same operation id all apply.
import { colLabel } from '../domain/spreadsheet.js';
import { createSheetCalc } from '../domain/formulas/sheetCalc.js';
import { currentRegion, looksLikeHeader, sortPlan } from '../domain/sort.js';

// deps: act(build) -> Promise<{ kind, message }>; getContext() -> { sheet, range, baseSeq } | null; canEdit(); notify(text);
//       ask(options) -> Promise<{ header, keys } | null> (the dialog)
export function createSortControl({ act, getContext, canEdit, notify, ask }) {
  const rectOf = (range) => ({
    r1: range.r1,
    c1: range.c1,
    r2: range.r1 + range.rowIds.length - 1,
    c2: range.c1 + range.colIds.length - 1,
  });
  // One cell selected: the block of data around it. Several cells: just those.
  const blockOf = (sheet, range) => {
    const rect = rectOf(range);
    return rect.r1 === rect.r2 && rect.c1 === rect.c2 ? currentRegion(sheet, rect.r1, rect.c1) : rect;
  };

  async function run(build) {
    if (!canEdit()) return notify('You can view this workbook but not change it.');
    let plan = null;
    const out = await act((ctx) => {
      plan = build(ctx);
      return plan;
    });
    if (out.kind === 'applied')
      notify(plan && plan.changed === 0 ? 'Already in that order.' : `Sorted ${plan.rows.toLocaleString('en-US')} rows.`);
    else if (out.kind === 'failed' && plan?.ok) notify(`${out.message} Nothing was sorted.`);
    else if (out.message) notify(out.message);
  }

  // A to Z or Z to A by the column the cursor is in (the first column of a selection)
  function quick(dir) {
    return run((ctx) => {
      const block = blockOf(ctx.sheet, ctx.range);
      const header = looksLikeHeader(ctx.sheet, block);
      return sortPlan(ctx.sheet, block, [{ col: ctx.range.c1, dir }], { header, calc: createSheetCalc(ctx.sheet), baseSeq: ctx.baseSeq });
    });
  }

  // The dialog: several columns, and the header choice
  async function dialog() {
    if (!canEdit()) return notify('You can view this workbook but not change it.');
    const ctx = getContext();
    if (!ctx) return notify('Select some cells first.');
    const block = blockOf(ctx.sheet, ctx.range);
    const header = looksLikeHeader(ctx.sheet, block);
    const columns = [];
    for (let c = block.c1; c <= block.c2; c += 1) {
      const top = ctx.sheet.cells.get(`${ctx.sheet.row_order[block.r1]}:${ctx.sheet.col_order[c]}`);
      columns.push({ pos: c, letter: colLabel(c), title: top && typeof top.value === 'string' ? top.value.slice(0, 20) : '' });
    }
    const answer = await ask({ columns, header, keys: [{ col: Math.min(Math.max(ctx.range.c1, block.c1), block.c2), dir: 'asc' }] });
    if (!answer) return;
    await run((c) =>
      sortPlan(c.sheet, blockOf(c.sheet, c.range), answer.keys, {
        header: answer.header,
        calc: createSheetCalc(c.sheet),
        baseSeq: c.baseSeq,
      }),
    );
  }

  return { quick, dialog };
}
