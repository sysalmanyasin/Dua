// Writing .xlsx files (feature 5, part 2; decision D-79). Pure: no DOM, no network. The rules are in docs/modules/workspace.design.md,
// "Excel files". One worksheet, values (formula cells as their RESULT) with formatting; no formulas, so Excel can never be handed
// one of ours that it reads differently.
import { colName, sheetName, xmlText, zipStore } from '../../../shared/xlsx.js';
import { sanitizeStyle } from './spreadsheet.js';

const enc = new TextEncoder();
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const EXCEL_ERRORS = new Set(['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A']);
const FONT_NAMES = {
  inter: 'Inter',
  carlito: 'Carlito',
  caladea: 'Caladea',
  cousine: 'Cousine',
  'plex-mono': 'IBM Plex Mono',
  'comic-neue': 'Comic Neue',
  naskh: 'Noto Naskh Arabic',
};
const DATE_CODES = { 'dd/mm/yyyy': 'dd/mm/yyyy', 'yyyy-mm-dd': 'yyyy-mm-dd', 'dd mmm yyyy': 'dd mmm yyyy' };

// Excel's code for one of our number formats, or null for "General".
export function excelNumberFormat(nf) {
  const type = nf?.type ?? 'general';
  const d = Number.isInteger(nf?.decimals) ? nf.decimals : null;
  const zeros = (n) => (n > 0 ? `.${'0'.repeat(n)}` : '');
  if (type === 'number') return `#,##0${zeros(d ?? 2)}`;
  if (type === 'percent') return `0${zeros(d ?? 0)}%`;
  if (type === 'currency') return `${nf.currency ? `"${nf.currency} "` : ''}#,##0${zeros(d ?? 2)}`;
  if (type === 'date') return DATE_CODES[nf.pattern] ?? 'dd/mm/yyyy';
  return null;
}

// ───────── the style table ─────────
function createStyles() {
  const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>'];
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  const numFmts = new Map(); // code -> id
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const seen = new Map(); // canonical style -> xf index
  const slot = (list, xml) => {
    const at = list.indexOf(xml);
    if (at >= 0) return at;
    list.push(xml);
    return list.length - 1;
  };
  const rgb = (hex) => `FF${hex.slice(1).toUpperCase()}`;

  return {
    // The xf index for a style (0 for none).
    index(raw) {
      const s = sanitizeStyle(raw);
      const key = JSON.stringify(s);
      if (key === '{}') return 0;
      if (seen.has(key)) return seen.get(key);
      let fontId = 0;
      if (s.weight === 'bold' || s.italic || s.underline || s.strike || s.size || s.color || s.font) {
        const pt = s.size ? Math.round(s.size * 0.75 * 2) / 2 : 11;
        fontId = slot(
          fonts,
          `<font>${s.weight === 'bold' ? '<b/>' : ''}${s.italic ? '<i/>' : ''}${s.strike ? '<strike/>' : ''}${s.underline ? '<u/>' : ''}<sz val="${pt}"/>${s.color ? `<color rgb="${rgb(s.color)}"/>` : ''}<name val="${xmlText(FONT_NAMES[s.font] ?? 'Calibri')}"/></font>`,
        );
      }
      const fillId = s.bg
        ? slot(fills, `<fill><patternFill patternType="solid"><fgColor rgb="${rgb(s.bg)}"/><bgColor indexed="64"/></patternFill></fill>`)
        : 0;
      let borderId = 0;
      if (s.borders) {
        const side = (n) => (s.borders[n] ? `<${n} style="${s.borders[n]}"><color auto="1"/></${n}>` : `<${n}/>`);
        borderId = slot(borders, `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`);
      }
      const code = excelNumberFormat(s.numfmt);
      let numFmtId = 0;
      if (code !== null) {
        if (!numFmts.has(code)) numFmts.set(code, 164 + numFmts.size);
        numFmtId = numFmts.get(code);
      }
      const align =
        s.halign || s.valign || s.wrap
          ? `<alignment${s.halign ? ` horizontal="${s.halign}"` : ''}${s.valign ? ` vertical="${s.valign === 'middle' ? 'center' : s.valign}"` : ''}${s.wrap ? ' wrapText="1"' : ''}/>`
          : '';
      const flags = `${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${borderId ? ' applyBorder="1"' : ''}${align ? ' applyAlignment="1"' : ''}`;
      const xf = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${flags}${align ? `>${align}</xf>` : '/>'}`;
      xfs.push(xf);
      seen.set(key, xfs.length - 1);
      return xfs.length - 1;
    },
    xml() {
      const nf = numFmts.size
        ? `<numFmts count="${numFmts.size}">${[...numFmts].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${xmlText(code)}"/>`).join('')}</numFmts>`
        : '';
      return (
        `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${nf}` +
        `<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills>` +
        `<borders count="${borders.length}">${borders.join('')}</borders>` +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
      );
    },
  };
}

// ───────── a sheet to the model of one worksheet ─────────
// range: { rowIds, colIds } or null (A1 to the last filled cell); hidden: Set of row ids a filter hides (left out).
// calc: results of formulas. -> { ok: true, model, left } | { ok: false, error }
export function worksheetModel(sheet, calc, { range = null, hidden = null } = {}) {
  let rowIds;
  let colIds;
  if (range) {
    ({ rowIds, colIds } = range);
  } else {
    const rowAt = new Map(sheet.row_order.map((id, i) => [id, i]));
    const colAt = new Map(sheet.col_order.map((id, i) => [id, i]));
    let lastRow = -1;
    let lastCol = -1;
    for (const cell of sheet.cells.values()) {
      if (!rowAt.has(cell.r) || !colAt.has(cell.c)) continue;
      const filled = cell.value !== null || cell.formula !== null;
      const styled =
        cell.style_id !== null && cell.style_id !== undefined && JSON.stringify(sanitizeStyle(sheet.styles.get(cell.style_id))) !== '{}';
      if (!filled && !styled) continue;
      lastRow = Math.max(lastRow, rowAt.get(cell.r));
      lastCol = Math.max(lastCol, colAt.get(cell.c));
    }
    if (lastRow < 0) return { ok: false, error: 'This sheet has nothing in it to export.' };
    rowIds = sheet.row_order.slice(0, lastRow + 1);
    colIds = sheet.col_order.slice(0, lastCol + 1);
  }
  const kept = hidden ? rowIds.filter((id) => !hidden.has(id)) : rowIds;
  if (kept.length === 0) return { ok: false, error: 'Every row there is hidden by the filter.' };
  const cells = [];
  kept.forEach((r, i) => {
    colIds.forEach((c, j) => {
      const cell = sheet.cells.get(`${r}:${c}`);
      if (!cell) return;
      const hasFormula = typeof cell.formula === 'string';
      const v = hasFormula ? (calc ? calc.get(r, c) : null) : cell.value;
      const style = cell.style_id !== null && cell.style_id !== undefined ? (sheet.styles.get(cell.style_id) ?? null) : null;
      if ((v === null || v === undefined || v === '') && !style) return;
      cells.push({ row: i, col: j, v: v === undefined || v === '' ? null : v, style });
    });
  });
  const sizeOf = (map, id) => (map && typeof map === 'object' ? map[String(id)] : undefined);
  const rowSizes = new Map();
  kept.forEach((id, i) => {
    const px = sizeOf(sheet.row_sizes, id);
    if (Number.isFinite(px)) rowSizes.set(i, px);
  });
  const colSizes = new Map();
  colIds.forEach((id, j) => {
    const px = sizeOf(sheet.col_sizes, id);
    if (Number.isFinite(px)) colSizes.set(j, px);
  });
  const whole = range === null;
  // frozen panes may reach past the last filled row; a frozen row the filter hides does not count
  const frozenIds = whole ? sheet.row_order.slice(0, sheet.frozen_rows ?? 0) : [];
  return {
    ok: true,
    left: rowIds.length - kept.length,
    model: {
      name: sheet.name,
      rows: kept.length,
      cols: colIds.length,
      cells,
      rowSizes,
      colSizes,
      frozenRows: frozenIds.filter((id) => !hidden?.has(id)).length,
      frozenCols: whole ? (sheet.frozen_cols ?? 0) : 0,
    },
  };
}

// ───────── the file ─────────
function cellXml(ref, c, styles) {
  const s = styles.index(c.style);
  const attr = s ? ` s="${s}"` : '';
  const v = c.v;
  if (v === null) return `<c r="${ref}"${attr}/>`;
  if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"${attr}><v>${v}</v></c>` : `<c r="${ref}"${attr}/>`;
  if (typeof v === 'boolean') return `<c r="${ref}"${attr} t="b"><v>${v ? 1 : 0}</v></c>`;
  if (typeof v === 'object' && typeof v.error === 'string') {
    return EXCEL_ERRORS.has(v.error) ? `<c r="${ref}"${attr} t="e"><v>${xmlText(v.error)}</v></c>` : textCell(ref, attr, v.error);
  }
  return textCell(ref, attr, String(v));
}
function textCell(ref, attr, text) {
  const t = xmlText(text);
  const keep = /^\s|\s$|[\n\r\t]/.test(t) ? ' xml:space="preserve"' : '';
  return `<c r="${ref}"${attr} t="inlineStr"><is><t${keep}>${t}</t></is></c>`;
}

function worksheetXml(model, styles) {
  const byRow = new Map();
  for (const c of model.cells) {
    if (!byRow.has(c.row)) byRow.set(c.row, []);
    byRow.get(c.row).push(c);
  }
  const rowsXml = [];
  for (let r = 0; r < model.rows; r += 1) {
    const cells = (byRow.get(r) ?? []).sort((a, b) => a.col - b.col);
    const px = model.rowSizes.get(r);
    if (cells.length === 0 && px === undefined) continue;
    const size = px === 0 ? ' hidden="1"' : px > 0 ? ` ht="${Math.round(px * 0.75 * 100) / 100}" customHeight="1"` : '';
    rowsXml.push(`<row r="${r + 1}"${size}>${cells.map((c) => cellXml(`${colName(c.col)}${r + 1}`, c, styles)).join('')}</row>`);
  }
  const cols = [...model.colSizes]
    .sort((a, b) => a[0] - b[0])
    .map(([j, px]) =>
      px === 0
        ? `<col min="${j + 1}" max="${j + 1}" width="0" hidden="1" customWidth="1"/>`
        : `<col min="${j + 1}" max="${j + 1}" width="${Math.max(1, Math.round(((px - 5) / 7) * 100) / 100)}" customWidth="1"/>`,
    )
    .join('');
  const fr = model.frozenRows;
  const fc = model.frozenCols;
  let view = '<sheetView workbookViewId="0"/>';
  if (fr > 0 || fc > 0) {
    const pane = fr > 0 && fc > 0 ? 'bottomRight' : fr > 0 ? 'bottomLeft' : 'topRight';
    view = `<sheetView workbookViewId="0"><pane${fc > 0 ? ` xSplit="${fc}"` : ''}${fr > 0 ? ` ySplit="${fr}"` : ''} topLeftCell="${colName(fc)}${fr + 1}" activePane="${pane}" state="frozen"/><selection pane="${pane}"/></sheetView>`;
  }
  return (
    `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<dimension ref="A1:${colName(Math.max(0, model.cols - 1))}${Math.max(1, model.rows)}"/><sheetViews>${view}</sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${rowsXml.join('')}</sheetData></worksheet>`
  );
}

// -> Uint8Array, the bytes of an .xlsx file with one worksheet.
export function buildXlsx(model) {
  const styles = createStyles();
  const sheet = worksheetXml(model, styles); // builds the style table as it goes, so it must run before styles.xml is written
  const name = sheetName(model.name);
  const files = [
    {
      name: '[Content_Types].xml',
      xml:
        `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    },
    {
      name: '_rels/.rels',
      xml:
        `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    },
    {
      name: 'xl/workbook.xml',
      xml: `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlText(name)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      xml:
        `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    },
    { name: 'xl/styles.xml', xml: styles.xml() },
    { name: 'xl/worksheets/sheet1.xml', xml: sheet },
  ];
  return zipStore(files.map((f) => ({ name: f.name, data: enc.encode(f.xml) })));
}
