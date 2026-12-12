// The "received from warehouse" card at the top of the Transfers page: the last three days and what is still awaited.
// Cost columns appear only for people the database allows to see cost.
import { html, render } from '../../../shared/html.js';
import { money, shortDate, todayPkt, weekday } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { toHeader, toLine } from '../domain/mapping.js';
import { isFromWarehouse, lineBatches, recentDates, summarizeReceived } from '../domain/received.js';

async function load(feed, today) {
  const dates = recentDates(today);
  const received = (await api.receivedHeaders({ from: dates.at(-1), to: today })).map(toHeader);
  const awaiting = feed.filter((h) => isFromWarehouse(h) && h.stage === 'dispatched');
  const lines = [];
  let costs = new Map();
  for (const ids of lineBatches([...received, ...awaiting])) {
    const [rows, costRows] = await Promise.all([api.linesFor(ids), costs ? api.lineCosts(ids) : null]);
    lines.push(...rows.map(toLine));
    if (costRows === null) costs = null;
    else for (const c of costRows) costs.set(`${c.str_id}:${c.str_item_id}`, Number(c.cost_price) || 0);
  }
  return { ...summarizeReceived({ dates, received, awaiting, lines, costs }), showCost: costs !== null };
}

function card({ days, total, awaiting, showCost }, today) {
  const cells = (v) =>
    html`<td class="num">${v.strs}</td>
      <td class="num">${money(v.retail)}</td>
      ${showCost ? html`<td class="num">${money(v.cost)}</td>` : ''}`;
  const label = (date) => `${date === today ? 'Today' : weekday(date)} ${shortDate(date).slice(0, 6)}`;
  return html`<h2>Received from warehouse</h2>
    <p class="muted">Last ${days.length} days, by receive date. Values in rupees.</p>
    <div class="str-scroll">
      <table class="str-table str-recent">
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">STRs</th>
            <th scope="col">Retail</th>
            ${showCost ? html`<th scope="col">Cost</th>` : ''}
          </tr>
        </thead>
        ${days.map(
          (d) =>
            html`<tbody>
              <tr class="str-group">
                <th scope="row">${label(d.date)}</th>
                ${cells(d)}
              </tr>
              ${d.sources.map(
                (s) =>
                  html`<tr>
                    <td>${s.name}</td>
                    ${cells(s)}
                  </tr>`,
              )}
            </tbody>`,
        )}
        <tfoot>
          <tr>
            <td>${days.length}-day total</td>
            ${cells(total)}
          </tr>
        </tfoot>
      </table>
    </div>
    <p class="str-comments">
      <strong>Dispatched, awaiting receipt:</strong> ${awaiting.strs} STR${awaiting.strs === 1 ? '' : 's'}, retail
      ₨${money(awaiting.retail)}${showCost ? `, cost ₨${money(awaiting.cost)}` : ''}.
    </p>`;
}

/** Fills `box`. A failure here never stops the list below it. */
export async function mountReceived(box, feed, today = todayPkt()) {
  try {
    render(box, card(await load(feed, today), today));
  } catch {
    render(box, html`<p class="muted">Could not load the warehouse receipts. Check your connection and try again.</p>`);
  }
}
