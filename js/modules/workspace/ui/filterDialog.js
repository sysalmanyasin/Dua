// The "Filter" dialog for one column: pick values from a list, or a text, number, empty or not-empty rule. The rules are in
// domain/filter.js. Resolves { condition, header } (condition null = no rule for this column), or null if the person cancels.
import { choiceOf, conditionFromInput, FILTER_CHOICES, MAX_LIST_VALUES, searchValues } from '../domain/filter.js';
import { openPanel } from './panel.js';

const make = (tag, className, parent, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  parent?.append(n);
  return n;
};

// columnName: "Column C (Price)"; list: { values: [{ text, count }], blanks, truncated }; current: the column's condition or null;
// askHeader: true when this creates the filter (the person says whether the first row is a header); header: the first guess.
export function askFilter({ columnName, list, current = null, askHeader = false, header = false }) {
  return new Promise((resolve) => {
    let answer = null;
    const p = openPanel({ title: `Filter ${columnName}`, onClose: () => resolve(answer) });

    let headBox = null;
    if (askHeader) {
      const row = make('label', 'ws-sort-header', p.body);
      headBox = make('input', '', row);
      headBox.type = 'checkbox';
      headBox.checked = header;
      make('span', '', row, ' My data has a header row (it is always shown)');
    }

    const pick = make('select', 'ws-filter-choice', p.body);
    pick.setAttribute('aria-label', 'Show rows where');
    for (const [value, words] of FILTER_CHOICES) make('option', '', pick, words).value = value;
    pick.value = choiceOf(current);

    // values
    const listBox = make('div', 'ws-filter-values', p.body);
    const search = make('input', 'ws-filter-search', listBox);
    search.type = 'search';
    search.placeholder = 'Search the list';
    search.setAttribute('aria-label', 'Search the list of values');
    const bulk = make('div', 'ws-filter-bulk', listBox);
    const allBtn = make('button', 'btn btn-sm', bulk, 'Select all');
    const noneBtn = make('button', 'btn btn-sm', bulk, 'Clear all');
    allBtn.type = 'button';
    noneBtn.type = 'button';
    const rows = make('div', 'ws-filter-rows', listBox);
    rows.setAttribute('role', 'group');
    rows.setAttribute('aria-label', 'Values');
    const note = make('p', 'muted ws-filter-note', listBox);
    note.hidden = !list.truncated;
    if (list.truncated)
      note.textContent = `Only the first ${MAX_LIST_VALUES} values are listed. Use a text or number rule to reach the rest.`;

    // what is ticked: texts in lower case (capitals do not matter), kept while the person searches
    const wanted = new Set(
      current?.kind === 'values' ? current.allow.map((t) => t.toLowerCase()) : list.values.map((v) => v.text.toLowerCase()),
    );
    let blanks = current?.kind === 'values' ? current.blanks : true;
    const BLANKS = { text: '(Blanks)', count: list.blanks, blank: true };
    function drawList() {
      rows.replaceChildren();
      const shown = searchValues(list.values, search.value);
      const entries = list.blanks > 0 && search.value.trim() === '' ? [BLANKS, ...shown] : shown;
      for (const v of entries) {
        const line = make('label', 'ws-filter-row', rows);
        const box = make('input', '', line);
        box.type = 'checkbox';
        box.checked = v.blank ? blanks : wanted.has(v.text.toLowerCase());
        box.addEventListener('change', () => {
          if (v.blank) blanks = box.checked;
          else if (box.checked) wanted.add(v.text.toLowerCase());
          else wanted.delete(v.text.toLowerCase());
        });
        make('span', 'ws-filter-text', line, v.text);
        make('span', 'muted ws-filter-count', line, String(v.count));
      }
      if (entries.length === 0) make('p', 'muted', rows, 'Nothing matches your search.');
    }
    search.addEventListener('input', drawList);
    allBtn.addEventListener('click', () => {
      for (const v of searchValues(list.values, search.value)) wanted.add(v.text.toLowerCase());
      if (search.value.trim() === '') blanks = true;
      drawList();
    });
    noneBtn.addEventListener('click', () => {
      for (const v of searchValues(list.values, search.value)) wanted.delete(v.text.toLowerCase());
      if (search.value.trim() === '') blanks = false;
      drawList();
    });
    drawList();

    // text and numbers
    const textLine = make('div', 'ws-filter-input', p.body);
    const textIn = make('input', '', textLine);
    textIn.type = 'text';
    textIn.placeholder = 'Text to look for';
    textIn.setAttribute('aria-label', 'Text to look for');
    textIn.maxLength = 200;
    const numLine = make('div', 'ws-filter-input', p.body);
    const aIn = make('input', '', numLine);
    aIn.type = 'text';
    aIn.inputMode = 'decimal';
    aIn.placeholder = 'Number';
    aIn.setAttribute('aria-label', 'Number');
    const andText = make('span', '', numLine, ' and ');
    const bIn = make('input', '', numLine);
    bIn.type = 'text';
    bIn.inputMode = 'decimal';
    bIn.placeholder = 'Second number';
    bIn.setAttribute('aria-label', 'Second number');
    if (current?.kind === 'text') textIn.value = current.text;
    if (current?.kind === 'number') {
      aIn.value = String(current.a);
      if (current.op === 'between') bIn.value = String(current.b);
    }

    const msg = make('p', 'note-error', p.body);
    msg.hidden = true;
    msg.setAttribute('role', 'alert');

    function show() {
      const choice = pick.value;
      listBox.hidden = choice !== 'values';
      textLine.hidden = !choice.startsWith('text:');
      numLine.hidden = !choice.startsWith('number:');
      bIn.hidden = andText.hidden = choice !== 'number:between';
      msg.hidden = true;
    }
    pick.addEventListener('change', show);
    show();

    const actions = make('div', 'actions', p.body);
    const cancel = make('button', 'btn', actions, 'Cancel');
    cancel.type = 'button';
    let clearBtn = null;
    if (current) {
      clearBtn = make('button', 'btn', actions, 'Clear this column');
      clearBtn.type = 'button';
    }
    const ok = make('button', 'btn btn-primary', actions, 'Apply');
    ok.type = 'button';
    cancel.addEventListener('click', () => p.close());
    clearBtn?.addEventListener('click', () => {
      answer = { condition: null, header: headBox ? headBox.checked : header };
      p.close();
    });
    ok.addEventListener('click', () => {
      const everything = !list.truncated && (list.blanks === 0 || blanks) && list.values.every((v) => wanted.has(v.text.toLowerCase()));
      const allow = list.values.filter((v) => wanted.has(v.text.toLowerCase())).map((v) => v.text);
      // a text the rule already allowed that is not listed now (another column hides its rows) stays allowed
      if (current?.kind === 'values') {
        const listed = new Set(list.values.map((v) => v.text.toLowerCase()));
        for (const t of current.allow) if (!listed.has(t.toLowerCase())) allow.push(t);
      }
      const result = conditionFromInput(pick.value, { text: textIn.value, a: aIn.value, b: bIn.value, allow, blanks, everything });
      if (!result.ok) {
        msg.textContent = result.error;
        msg.hidden = false;
        return;
      }
      answer = { condition: result.condition, header: headBox ? headBox.checked : header };
      p.close();
    });
    (pick.value === 'values' ? search : pick).focus();
  });
}
