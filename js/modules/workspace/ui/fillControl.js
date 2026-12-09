// Fill and AutoSum on the screen (feature 3). The rules are in domain/fill.js; the changes go through the same sender as every other
// toolbar action (`act`), so Undo, the waiting rules and the retry with the same operation id all apply.
//
// Drag the small square at the corner of the selection (or use the Fill buttons, Ctrl+D, Ctrl+R on a keyboard); double-click the square
// to fill down as far as the data beside it goes; AutoSum (the Σ button, Alt+=) adds up the numbers above or to the left.
import { autoFillCount, autoSumPlan, copyFillSpec, fillPlan } from '../domain/fill.js';
import { createSheetCalc } from '../domain/formulas/sheetCalc.js';

// deps: act(build) -> Promise<{ kind, message }>; canEdit(); notify(text); selectRect(r1, c1, r2, c2) shows the filled block as selected.
export function createFillControl({ act, canEdit, notify, selectRect }) {
  const noEdit = () => notify('You can view this workbook but not change it.');
  const rectOf = (range) => ({
    r1: range.r1,
    c1: range.c1,
    r2: range.r1 + range.rowIds.length - 1,
    c2: range.c1 + range.colIds.length - 1,
  });

  async function run(label, build, after) {
    if (!canEdit()) return noEdit();
    let written = 0;
    let done = null;
    const out = await act((ctx) => {
      const plan = build(ctx);
      if (plan.ok) {
        written = plan.written ?? 0;
        done = plan;
      }
      return plan;
    });
    if (out.kind === 'applied') {
      if (after && done) after(done);
      notify(written === 0 ? 'Nothing changed.' : `${label} ${written.toLocaleString('en-US')} cell${written === 1 ? '' : 's'}.`);
    } else if (out.message) notify(out.message);
  }

  // dir and count from dragging the handle, or the double-click; the selection becomes the pattern plus what was filled
  function fill(dir, count) {
    let src = null;
    return run(
      'Filled',
      (ctx) => {
        src = rectOf(ctx.range);
        return fillPlan(ctx.sheet, src, dir, count, { baseSeq: ctx.baseSeq });
      },
      () => {
        const r = { ...src };
        if (dir === 'down') r.r2 += count;
        else if (dir === 'up') r.r1 -= count;
        else if (dir === 'right') r.c2 += count;
        else r.c1 -= count;
        selectRect(r.r1, r.c1, r.r2, r.c2);
      },
    );
  }

  // Ctrl+D and Ctrl+R, and the Fill buttons: copy the first row (or column) over the rest of the selection
  function copy(dir) {
    return run('Filled', (ctx) => {
      const spec = copyFillSpec(rectOf(ctx.range), dir);
      if (spec.error) return { ok: false, error: spec.error };
      return fillPlan(ctx.sheet, spec.src, spec.dir, spec.count, { baseSeq: ctx.baseSeq, copyOnly: true });
    });
  }

  // double-click on the handle: down as far as the data beside the selection goes
  function auto() {
    return run(
      'Filled',
      (ctx) => {
        const range = rectOf(ctx.range);
        const count = autoFillCount(ctx.sheet, range, 'down');
        if (count === 0) return { ok: false, error: 'There is no data beside the selection to fill down to.' };
        return fillPlan(ctx.sheet, range, 'down', count, { baseSeq: ctx.baseSeq });
      },
      () => {},
    );
  }

  function autoSum() {
    return run('Added up', (ctx) => autoSumPlan(ctx.sheet, rectOf(ctx.range), createSheetCalc(ctx.sheet), { baseSeq: ctx.baseSeq }));
  }

  return { fill, copy, auto, autoSum };
}
