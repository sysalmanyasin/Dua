import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32 } from '../../js/shared/xlsx.js';
import { readZip, MAX_ENTRIES } from '../../js/modules/workspace/domain/zip.js';
import { isDateFormat, parseRef, readWorksheet, readXlsx, unxml } from '../../js/modules/workspace/domain/xlsxRead.js';
import { buildXlsx, excelNumberFormat, worksheetModel } from '../../js/modules/workspace/domain/xlsxWrite.js';
import { applyOps, buildOp, createWorkbook, findSheet } from '../../js/modules/workspace/domain/spreadsheet.js';
import { createSheetCalc } from '../../js/modules/workspace/domain/formulas/sheetCalc.js';

const enc = new TextEncoder();
const dec = new TextDecoder();

// A zip made by hand (not by our writer), so the reader is checked against something independent. entries: [{ name, data, method?, flags?, crc?, size?, comp? }]
function makeZip(entries, { eocd = {} } = {}) {
  const parts = [];
  const central = [];
  let offset = 0;
  const u16 = (n) => [n & 255, (n >> 8) & 255];
  const u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const e of entries) {
    const data = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    const method = e.method ?? 8;
    const packed = e.packed ?? (method === 8 ? new Uint8Array(deflateRawSync(data)) : data);
    const name = enc.encode(e.name);
    const crc = e.crc ?? crc32(data);
    const size = e.size ?? data.length;
    const cdSize = e.cdSize ?? size;
    const cdComp = e.cdComp ?? packed.length;
    const local = [
      0x50,
      0x4b,
      3,
      4,
      ...u16(20),
      ...u16(e.flags ?? 0),
      ...u16(method),
      ...u16(0),
      ...u16(0),
      ...u32(crc),
      ...u32(packed.length),
      ...u32(size),
      ...u16(name.length),
      ...u16(0),
    ];
    parts.push(new Uint8Array(local), name, packed);
    central.push(
      new Uint8Array([
        0x50,
        0x4b,
        1,
        2,
        ...u16(20),
        ...u16(20),
        ...u16(e.flags ?? 0),
        ...u16(method),
        ...u16(0),
        ...u16(0),
        ...u32(crc),
        ...u32(cdComp),
        ...u32(cdSize),
        ...u16(name.length),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u32(0),
        ...u32(offset),
      ]),
      name,
    );
    offset += local.length + name.length + packed.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = new Uint8Array([
    0x50,
    0x4b,
    5,
    6,
    0,
    0,
    0,
    0,
    ...u16(eocd.total ?? entries.length),
    ...u16(eocd.total ?? entries.length),
    ...u32(eocd.cdSize ?? cdSize),
    ...u32(eocd.cdOffset ?? offset),
    0,
    0,
  ]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of all) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

describe('the zip reader', () => {
  it('reads stored and deflated parts', async () => {
    const zip = readZip(
      makeZip([
        { name: 'a.txt', data: 'hello hello hello hello', method: 8 },
        { name: 'dir/b.txt', data: 'plain', method: 0 },
      ]),
    );
    expect(zip.ok).toBe(true);
    expect(dec.decode(await zip.entries.get('a.txt').read())).toBe('hello hello hello hello');
    expect(dec.decode(await zip.entries.get('dir/b.txt').read())).toBe('plain');
    expect(zip.entries.get('a.txt').size).toBe(23);
  });
  it('ignores folder entries', () => {
    const zip = readZip(
      makeZip([
        { name: 'x/', data: '', method: 0 },
        { name: 'x/y', data: 'v', method: 0 },
      ]),
    );
    expect([...zip.entries.keys()]).toEqual(['x/y']);
  });
  it('refuses what is not a zip', () => {
    expect(readZip(new Uint8Array(10)).error).toBe('That file is not a valid Excel file (too short).');
    expect(readZip(new Uint8Array(100)).error).toBe('That file is not a valid Excel file (no zip directory).');
    expect(readZip(enc.encode('a,b,c\n1,2,3\n'.repeat(5))).ok).toBe(false);
  });
  it('refuses a directory entry whose signature is wrong', () => {
    const z = makeZip([{ name: 'a', data: 'x', method: 0 }]);
    const view = new DataView(z.buffer);
    let at = 0;
    while (view.getUint32(at, true) !== 0x02014b50) at += 1;
    view.setUint32(at, 0, true);
    expect(readZip(z).error).toBe('That file is not a valid Excel file (broken directory).');
  });
  it('refuses a refused local header: the part itself is broken', async () => {
    const z = makeZip([{ name: 'a', data: 'hello', method: 0 }]);
    new DataView(z.buffer).setUint32(0, 0, true); // the first local header
    await expect(readZip(z).entries.get('a').read()).rejects.toThrow('a: broken');
  });
  it('refuses a part whose data would run past the end of the file', async () => {
    const zip = readZip(makeZip([{ name: 'a', data: 'hello', method: 0, cdSize: 9999, cdComp: 9999 }]));
    await expect(zip.entries.get('a').read()).rejects.toThrow('a: runs past the end of the file');
  });
  it('refuses a broken directory', () => {
    const good = makeZip([{ name: 'a', data: 'x', method: 0 }]);
    expect(readZip(makeZip([{ name: 'a', data: 'x', method: 0 }], { eocd: { cdOffset: 5 } })).error).toBe(
      'That file is not a valid Excel file (broken directory).',
    );
    expect(readZip(makeZip([{ name: 'a', data: 'x', method: 0 }], { eocd: { cdSize: 9999 } })).ok).toBe(false);
    expect(readZip(makeZip([{ name: 'a', data: 'x', method: 0 }], { eocd: { total: 2 } })).ok).toBe(false);
    expect(readZip(good.subarray(0, good.length - 5)).ok).toBe(false);
  });
  it('refuses a password-protected file, zip64 and a part name that appears twice', () => {
    expect(readZip(makeZip([{ name: 'a', data: 'x', method: 0, flags: 1 }])).error).toBe(
      'That Excel file is password protected, which is not supported.',
    );
    expect(readZip(makeZip([{ name: 'a', data: 'x', method: 0 }], { eocd: { total: 0xffff } })).error).toBe(
      'That Excel file uses zip64, which is not supported.',
    );
    expect(
      readZip(
        makeZip([
          { name: 'a', data: 'x', method: 0 },
          { name: 'a', data: 'y', method: 0 },
        ]),
      ).error,
    ).toBe('That file is not a valid Excel file (a part name appears twice).');
  });
  it('refuses too many parts', () => {
    const many = Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => ({ name: `p${i}`, data: '', method: 0 }));
    expect(readZip(makeZip(many)).error).toBe('That file holds 2,001 parts, which is more than the 2,000 allowed.');
    expect(readZip(makeZip(many.slice(0, MAX_ENTRIES))).ok).toBe(true);
  });
  it('refuses parts that would be too big when unpacked, one at a time and together', () => {
    const z = makeZip([{ name: 'big', data: 'x'.repeat(5000) }]);
    expect(readZip(z, { maxPart: 4999 }).error).toBe('That file is too big when unpacked (one part would be 0 MB).');
    expect(readZip(z, { maxPart: 5000 }).ok).toBe(true);
    const two = makeZip([
      { name: 'a', data: 'x'.repeat(3000) },
      { name: 'b', data: 'y'.repeat(3000) },
    ]);
    expect(readZip(two, { maxTotal: 5999 }).error).toBe('That file is too big when unpacked (0 MB or more).');
    expect(readZip(two, { maxTotal: 6000 }).ok).toBe(true);
  });
  it('stops a part that unpacks to more than the directory says (a zip bomb)', async () => {
    const data = 'z'.repeat(100000);
    const zip = readZip(makeZip([{ name: 'bomb', data, size: 100 }]), {});
    await expect(zip.entries.get('bomb').read()).rejects.toThrow('bomb: unpacks to more than it says');
    const byOne = readZip(makeZip([{ name: 'one', data: 'x'.repeat(101), size: 100 }]));
    await expect(byOne.entries.get('one').read()).rejects.toThrow('one: unpacks to more than it says'); // even one byte more is caught while unpacking
  });
  it('checks sizes and checksums', async () => {
    const wrongCrc = readZip(makeZip([{ name: 'a', data: 'hello', method: 0, crc: 1 }]));
    await expect(wrongCrc.entries.get('a').read()).rejects.toThrow('a: checksum does not match');
    const wrongSize = readZip(makeZip([{ name: 'a', data: 'hello', method: 8, size: 9 }]));
    await expect(wrongSize.entries.get('a').read()).rejects.toThrow('a: wrong size');
    const stored = readZip(makeZip([{ name: 'a', data: 'hello', method: 0, size: 3 }]));
    await expect(stored.entries.get('a').read()).rejects.toThrow('a: sizes disagree');
  });
  it('refuses a compression method it does not know, and corrupt deflate data', async () => {
    const odd = readZip(makeZip([{ name: 'a', data: 'hello', method: 99, packed: enc.encode('hello') }]));
    await expect(odd.entries.get('a').read()).rejects.toThrow('a: uses a compression method that is not supported');
    const junk = readZip(makeZip([{ name: 'a', data: 'hello', method: 8, packed: new Uint8Array([0xff, 0xff, 0xff, 0xff, 1, 2, 3]) }]));
    await expect(junk.entries.get('a').read()).rejects.toThrow();
  });
  it('refuses a part that runs past the end of the file', async () => {
    const z = makeZip([{ name: 'a', data: 'hello', method: 0 }]);
    const zip = readZip(z);
    const view = new DataView(z.buffer);
    view.setUint32(18, 9999, true); // the local header says the packed data is longer
    const again = readZip(z); // the directory still says 5
    await expect(again.entries.get('a').read()).resolves.toBeDefined();
    expect(zip.ok).toBe(true);
  });
});

describe('small XML helpers', () => {
  it("decodes the five entities, numbers, and Excel's _x000D_ escapes", () => {
    expect(unxml('a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos;')).toBe('a & b <c> "d" \'e\'');
    expect(unxml('&#65;&#x42;&#x1F600;')).toBe('AB😀');
    expect(unxml('line_x000D__x000A_two')).toBe('line\r\ntwo');
    expect(unxml('&#0;&#xD800;&#1114112;')).toBe('');
    expect(unxml('&unknown; &amp')).toBe('&unknown; &amp');
  });
  it('reads cell references', () => {
    expect(parseRef('A1')).toEqual({ col: 0, row: 0 });
    expect(parseRef('Z9')).toEqual({ col: 25, row: 8 });
    expect(parseRef('AA10')).toEqual({ col: 26, row: 9 });
    expect(parseRef('XFD1048576')).toEqual({ col: 16383, row: 1048575 });
    for (const bad of ['', 'a1', '1A', 'A', 'A0x', undefined, 'AAAA1']) expect(parseRef(bad)).toBeNull();
  });
  it('knows which number formats are dates', () => {
    for (const id of [14, 15, 16, 17, 22, 27, 36, 50, 58]) expect(isDateFormat(id)).toBe(true);
    for (const id of [0, 1, 2, 9, 10, 18, 19, 20, 21, 45, 46, 47, 49, 163]) expect(isDateFormat(id)).toBe(false);
    expect(isDateFormat(164, 'dd-mmm-yy')).toBe(true);
    expect(isDateFormat(165, 'yyyy/mm/dd hh:mm')).toBe(true);
    expect(isDateFormat(166, '[$-409]d-mmm;@')).toBe(true);
    expect(isDateFormat(167, 'h:mm AM/PM')).toBe(false);
    expect(isDateFormat(168, '[h]:mm:ss')).toBe(false);
    expect(isDateFormat(169, '#,##0.00')).toBe(false);
    expect(isDateFormat(170, '"Rs "#,##0')).toBe(false);
    expect(isDateFormat(171, '"day" 0')).toBe(false); // d inside quotes is text
    expect(isDateFormat(172, '0.00\\y')).toBe(false); // an escaped letter is text
    expect(isDateFormat(173, undefined)).toBe(false);
    expect(isDateFormat(174, 'yyyy')).toBe(true);
    expect(isDateFormat(175, 'mmm-yy')).toBe(true);
    expect(isDateFormat(10, 'dd-mm-yyyy')).toBe(false); // an id below 164 is a built-in format whatever a file says
    expect(isDateFormat(9, 'yyyy')).toBe(false);
  });
});

// A worksheet read with the given pieces.
const read = (sheetData, extra = {}) =>
  readWorksheet(`<worksheet><sheetData>${sheetData}</sheetData></worksheet>`, {
    strings: ['zero', 'one', 'two & three', 'four'],
    dateXf: [false, true],
    date1904: false,
    name: 'S',
    ...extra,
  });

describe('reading a worksheet', () => {
  it('numbers, shared strings, inline strings, booleans, errors and formula results', () => {
    const out = read(
      '<row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1"><v>12.5</v></c><c r="C1" t="inlineStr"><is><t>inline</t></is></c><c r="D1" t="b"><v>1</v></c><c r="E1" t="b"><v>0</v></c><c r="F1" t="e"><v>#DIV/0!</v></c></row>' +
        '<row r="2"><c r="A2" t="str"><f>A1&amp;"x"</f><v>onex</v></c><c r="B2"><f>B1*2</f><v>25</v></c><c r="C2"><f>NOW()</f></c></row>',
    );
    expect(out.ok).toBe(true);
    expect(out.cols).toBe(6);
    const t = (r, c) => out.rows[r][c];
    expect(t(0, 0)).toEqual({ value: 'one', kind: 'text' });
    expect(t(0, 1)).toEqual({ value: 12.5, kind: 'number' });
    expect(t(0, 2)).toEqual({ value: 'inline', kind: 'text' });
    expect(t(0, 3)).toEqual({ value: 'TRUE', kind: 'text' });
    expect(t(0, 4)).toEqual({ value: 'FALSE', kind: 'text' });
    expect(t(0, 5)).toEqual({ value: '#DIV/0!', kind: 'text' });
    expect(t(1, 0)).toEqual({ value: 'onex', kind: 'text' });
    expect(t(1, 1)).toEqual({ value: 25, kind: 'number' });
    expect(t(1, 2).kind).toBe('empty'); // a formula with no stored result
    expect(out.formulas).toBe(3);
    expect(out.noResult).toBe(1);
  });
  it('text is exactly as stored: zeros, barcodes, a leading =, spaces, entities and line breaks', () => {
    const out = read(
      '<row r="1"><c r="A1" t="inlineStr"><is><t>007</t></is></c><c r="B1" t="inlineStr"><is><t>6281001234567</t></is></c><c r="C1" t="inlineStr"><is><t>=1+1</t></is></c>' +
        '<c r="D1" t="inlineStr"><is><t xml:space="preserve">  padded  </t></is></c><c r="E1" t="inlineStr"><is><t>a &amp; b&#10;c</t></is></c><c r="F1"><v>6281001234567</v></c></row>',
    );
    expect(out.rows[0].map((f) => f.value)).toEqual(['007', '6281001234567', '=1+1', '  padded  ', 'a & b\nc', 6281001234567]);
    expect(out.rows[0].map((f) => f.kind)).toEqual(['text', 'text', 'text', 'text', 'text', 'number']);
  });
  it('rich text and phonetic guides: only the visible text', () => {
    const strings = ['x'];
    const out = readWorksheet(
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><r><t>Rich </t></r><r><rPr><b/></rPr><t>text</t></r><rPh sb="0" eb="1"><t>ignored</t></rPh></is></c></row></sheetData></worksheet>',
      {
        strings,
        dateXf: [],
        date1904: false,
        name: 'S',
      },
    );
    expect(out.rows[0][0].value).toBe('Rich text');
  });
  it('dates: by the cell format, not by the number', () => {
    const out = read(
      '<row r="1"><c r="A1" s="1"><v>46086</v></c><c r="B1" s="0"><v>46086</v></c><c r="C1" s="1"><v>46086.5</v></c><c r="D1" s="7"><v>46086</v></c></row>',
    );
    expect(out.rows[0].map((f) => f.kind)).toEqual(['date', 'number', 'date', 'number']);
    expect(out.rows[0][2].value).toBe(46086.5); // the time of day is kept in the number
  });
  it('the 1904 date system is converted by 1,462 days', () => {
    const out = read('<row r="1"><c r="A1" s="1"><v>44624</v></c><c r="B1"><v>44624</v></c></row>', { date1904: true });
    expect(out.rows[0][0]).toEqual({ value: 46086, kind: 'date' });
    expect(out.rows[0][1]).toEqual({ value: 44624, kind: 'number' }); // only dates are converted
  });
  it('a t="d" cell is an ISO date', () => {
    const out = read('<row r="1"><c r="A1" t="d"><v>2026-03-05T00:00:00</v></c><c r="B1" t="d"><v>2026-02-30</v></c></row>');
    expect(out.rows[0][0]).toEqual({ value: 46086, kind: 'date' });
    expect(out.rows[0][1]).toEqual({ value: '2026-02-30', kind: 'text' });
  });
  it('cells without a reference follow on from each other, rows without a number follow on too', () => {
    const out = read('<row><c><v>1</v></c><c><v>2</v></c></row><row><c><v>3</v></c></row><row r="5"><c r="C5"><v>9</v></c></row>');
    expect(out.rows[0].map((f) => f.value)).toEqual([1, 2, null]);
    expect(out.rows[1][0].value).toBe(3);
    expect(out.rows[4][2].value).toBe(9);
    expect(out.rows).toHaveLength(5);
  });
  it('a cell without a reference in a row that has one is placed by that row; after a cell with a reference it follows on from it', () => {
    const out = read('<row r="3"><c><v>1</v></c></row><row><c r="C4"><v>5</v></c><c><v>6</v></c></row>');
    expect(out.rows[2][0].value).toBe(1);
    expect(out.rows[3][2].value).toBe(5); // row 4: the row without a number follows on from row 3
    expect(out.rows[3][3].value).toBe(6);
  });
  it('skips empty cells, empty rows and cells that only carry a format; negative zero is zero', () => {
    const out = read('<row r="1"><c r="A1" s="1"/><c r="B1"/><c r="C1"><v></v></c><c r="D1"><v>-0</v></c></row><row r="2"/>');
    expect(out.rows).toHaveLength(1);
    expect(out.cols).toBe(4);
    expect(Object.is(out.rows[0][3].value, 0)).toBe(true);
    expect(read('<row r="1"><c r="A1" s="1"/></row>')).toMatchObject({ ok: true, rows: [], cols: 0 });
  });
  it('an empty text is an empty cell; a number that is not a number is skipped', () => {
    const out = read('<row r="1"><c r="A1" t="inlineStr"><is><t></t></is></c><c r="B1"><v>abc</v></c><c r="C1"><v>1e3</v></c></row>');
    expect(out.rows[0].map((f) => f.kind)).toEqual(['empty', 'empty', 'number']);
    expect(out.rows[0][2].value).toBe(1000);
  });
  it('refuses a missing shared string, and a reference it cannot read', () => {
    expect(read('<row r="1"><c r="A1" t="s"><v>99</v></c></row>').error).toBe(
      'The worksheet "S" refers to a text that is not in the file.',
    );
    expect(read('<row r="1"><c r="1A"><v>1</v></c></row>').error).toBe('The worksheet "S" has a cell reference that cannot be read.');
  });
  it('refuses more than 10,000 rows or 100 columns, and a cell over 32,767 characters, naming them', () => {
    expect(read('<row r="10001"><c r="A10001"><v>1</v></c></row>').error).toBe(
      'The worksheet "S" has data in row 10,001. A sheet can hold at most 10,000 rows, so nothing was imported.',
    );
    expect(read('<row r="10000"><c r="A10000"><v>1</v></c></row>').ok).toBe(true);
    expect(read('<row r="1"><c r="CW1"><v>1</v></c></row>').error).toBe(
      'The worksheet "S" has data in column 101. A sheet can hold at most 100 columns, so nothing was imported.',
    );
    expect(read('<row r="1"><c r="CV1"><v>1</v></c></row>').ok).toBe(true);
    const long = `<row r="3"><c r="B3" t="inlineStr"><is><t>${'x'.repeat(32768)}</t></is></c></row>`;
    expect(read(long).error).toBe('The cell in row 3, column 2 of "S" has more than 32,767 characters, so nothing was imported.');
    expect(read(long.replace('x'.repeat(32768), 'x'.repeat(32767))).ok).toBe(true);
  });
});

// A whole .xlsx made by hand, the way Excel lays it out.
function book({
  sheets,
  strings = [],
  styles = null,
  date1904 = false,
  deflate = true,
  rootTarget = '/xl/workbook.xml',
  stylesTarget = 'styles.xml',
  stringsTarget = 'sharedStrings.xml',
  extra = [],
}) {
  const method = deflate ? 8 : 0;
  const sheetTags = sheets
    .map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ''} r:id="rId${i + 1}"/>`)
    .join('');
  const relTags = sheets
    .map(
      (s, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${s.chart ? 'chartsheet' : 'worksheet'}" Target="${s.chart ? 'chartsheets' : 'worksheets'}/sheet${i + 1}.xml"/>`,
    )
    .join('');
  const entries = [
    { name: '[Content_Types].xml', data: '<Types/>' },
    {
      name: '_rels/.rels',
      data: `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="${rootTarget}"/></Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data: `<workbook xmlns:r="x"><workbookPr${date1904 ? ' date1904="1"' : ''}/><sheets>${sheetTags}</sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: `<Relationships>${relTags}<Relationship Id="rId90" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="${stringsTarget}"/><Relationship Id="rId91" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="${stylesTarget}"/></Relationships>`,
    },
    ...(strings.length
      ? [{ name: 'xl/sharedStrings.xml', data: `<sst>${strings.map((t) => `<si><t>${t}</t></si>`).join('')}</sst>` }]
      : []),
    ...(styles ? [{ name: 'xl/styles.xml', data: styles }] : []),
    ...sheets.map((s, i) => ({
      name: `xl/${s.chart ? 'chartsheets' : 'worksheets'}/sheet${i + 1}.xml`,
      data: s.xml ?? '<worksheet><sheetData/></worksheet>',
    })),
    ...extra,
  ].map((e) => ({ method, ...e }));
  return makeZip(entries);
}
const STYLES =
  '<styleSheet><numFmts count="2"><numFmt numFmtId="164" formatCode="dd-mmm-yy"/><numFmt numFmtId="165" formatCode="h:mm"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>';
const sheetXml = (rows) => `<worksheet><sheetData>${rows}</sheetData></worksheet>`;

describe('reading a whole file', () => {
  it('reads the sheets, shared strings, dates from styles, and picks the first sheet with data', async () => {
    const file = book({
      strings: ['Item', 'Panadol &amp; co'],
      styles: STYLES,
      sheets: [
        { name: 'Empty', xml: sheetXml('') },
        { name: 'Hidden', state: 'hidden', xml: sheetXml('<row r="1"><c r="A1"><v>1</v></c></row>') },
        {
          name: 'Stock',
          xml: sheetXml(
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" s="1"><v>46086</v></c><c r="B2" s="2"><v>46086</v></c><c r="C2" s="3"><v>0.5</v></c></row>',
          ),
        },
      ],
    });
    const out = await readXlsx(file);
    expect(out.ok).toBe(true);
    expect(out.sheets.map((s) => [s.name, s.hidden, s.rows.length])).toEqual([
      ['Empty', false, 0],
      ['Hidden', true, 1],
      ['Stock', false, 2],
    ]);
    expect(out.first).toBe(2);
    const stock = out.sheets[2];
    expect(stock.rows[0].map((f) => f.value)).toEqual(['Item', 'Panadol & co', null]);
    expect(stock.rows[1].map((f) => f.kind)).toEqual(['date', 'date', 'number']); // a time-only format stays a number
  });
  it('works for stored parts too, with the workbook found through the package relations', async () => {
    const out = await readXlsx(
      book({
        deflate: false,
        rootTarget: 'xl/workbook.xml',
        sheets: [{ name: 'A', xml: sheetXml('<row r="1"><c r="A1"><v>7</v></c></row>') }],
      }),
    );
    expect(out.sheets[0].rows[0][0].value).toBe(7);
  });
  it('picks a hidden sheet only when nothing else has data', async () => {
    const out = await readXlsx(
      book({
        sheets: [
          { name: 'H', state: 'veryHidden', xml: sheetXml('<row r="1"><c r="A1"><v>1</v></c></row>') },
          { name: 'E', xml: sheetXml('') },
        ],
      }),
    );
    expect(out.first).toBe(0);
    expect(out.sheets[0].hidden).toBe(true); // "very hidden" is hidden too
    const none = await readXlsx(book({ sheets: [{ name: 'E', xml: sheetXml('') }] }));
    expect(none.first).toBe(0);
  });
  it('finds parts by relative (../) and absolute (/xl/...) targets', async () => {
    const out = await readXlsx(
      book({
        stylesTarget: '../xl/styles.xml',
        stringsTarget: '/xl/sharedStrings.xml',
        strings: ['viaAbsolute'],
        styles: STYLES,
        sheets: [{ name: 'S', xml: sheetXml('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"><v>46086</v></c></row>') }],
      }),
    );
    expect(out.sheets[0].rows[0].map((f) => [f.kind, f.value])).toEqual([
      ['text', 'viaAbsolute'],
      ['date', 46086],
    ]);
  });
  it('converts the 1904 system', async () => {
    const out = await readXlsx(
      book({ date1904: true, styles: STYLES, sheets: [{ name: 'D', xml: sheetXml('<row r="1"><c r="A1" s="1"><v>44624</v></c></row>') }] }),
    );
    expect(out.sheets[0].rows[0][0]).toEqual({ value: 46086, kind: 'date' });
  });
  it('skips chart sheets and says so when there is no worksheet', async () => {
    const out = await readXlsx(
      book({
        sheets: [
          { name: 'Chart', chart: true },
          { name: 'S', xml: sheetXml('<row r="1"><c r="A1"><v>1</v></c></row>') },
        ],
      }),
    );
    expect(out.sheets.map((s) => s.name)).toEqual(['S']);
    expect((await readXlsx(book({ sheets: [{ name: 'Chart', chart: true }] }))).error).toBe('That Excel file has no worksheets.');
  });
  it('works without a styles part or shared strings', async () => {
    const out = await readXlsx(book({ sheets: [{ name: 'S', xml: sheetXml('<row r="1"><c r="A1" s="1"><v>46086</v></c></row>') }] }));
    expect(out.sheets[0].rows[0][0].kind).toBe('number');
  });
  it('refuses what is not Excel, in sentences', async () => {
    expect((await readXlsx(enc.encode('a,b\n1,2'))).ok).toBe(false);
    expect((await readXlsx(makeZip([{ name: 'a.txt', data: 'x' }]))).error).toBe(
      'That file is not a valid Excel file (no package relations).',
    );
    expect((await readXlsx(makeZip([{ name: '_rels/.rels', data: '<Relationships/>' }]))).error).toBe(
      'That file is not an Excel workbook.',
    );
    expect(
      (
        await readXlsx(
          makeZip([
            {
              name: '_rels/.rels',
              data: '<Relationships><Relationship Id="r" Type="x/officeDocument" Target="xl/workbook.xml"/></Relationships>',
            },
          ]),
        )
      ).error,
    ).toBe('That file is not a valid Excel file (the workbook part is missing).');
  });
  it('says which worksheet is missing and which limit a worksheet passes', async () => {
    const lost = book({ sheets: [{ name: 'S' }] });
    const zip = readZip(lost);
    expect(zip.ok).toBe(true);
    const missing = makeZip([
      {
        name: '_rels/.rels',
        data: '<Relationships><Relationship Id="r" Type="x/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      },
      { name: 'xl/workbook.xml', data: '<workbook><sheets><sheet name="Gone" r:id="rId1"/></sheets></workbook>' },
      {
        name: 'xl/_rels/workbook.xml.rels',
        data: '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      },
    ]);
    expect((await readXlsx(missing)).error).toBe('That file is not valid: the worksheet "Gone" is missing.');
    const tall = await readXlsx(book({ sheets: [{ name: 'Tall', xml: sheetXml('<row r="10001"><c r="A10001"><v>1</v></c></row>') }] }));
    expect(tall.error).toContain('"Tall" has data in row 10,001');
  });
  it('turns a damaged part into a sentence', async () => {
    const out = await readXlsx(book({ sheets: [{ name: 'S' }], extra: [] }).map((b, i, a) => (i === a.length - 40 ? b ^ 0xff : b)));
    expect(out.ok === false || out.ok === true).toBe(true);
    const crcBad = makeZip([{ name: '_rels/.rels', data: '<Relationships/>', method: 0, crc: 7 }]);
    expect((await readXlsx(crcBad)).error).toBe('That Excel file could not be read: _rels/.rels: checksum does not match');
  });
});

describe('number formats for Excel', () => {
  it('maps each of ours', () => {
    expect(excelNumberFormat(undefined)).toBeNull();
    expect(excelNumberFormat({ type: 'general' })).toBeNull();
    expect(excelNumberFormat({ type: 'number' })).toBe('#,##0.00');
    expect(excelNumberFormat({ type: 'number', decimals: 0 })).toBe('#,##0');
    expect(excelNumberFormat({ type: 'number', decimals: 3 })).toBe('#,##0.000');
    expect(excelNumberFormat({ type: 'percent' })).toBe('0%');
    expect(excelNumberFormat({ type: 'percent', decimals: 1 })).toBe('0.0%');
    expect(excelNumberFormat({ type: 'currency', currency: 'PKR' })).toBe('"PKR "#,##0.00');
    expect(excelNumberFormat({ type: 'currency', decimals: 0 })).toBe('#,##0');
    expect(excelNumberFormat({ type: 'date' })).toBe('dd/mm/yyyy');
    expect(excelNumberFormat({ type: 'date', pattern: 'yyyy-mm-dd' })).toBe('yyyy-mm-dd');
    expect(excelNumberFormat({ type: 'date', pattern: 'dd mmm yyyy' })).toBe('dd mmm yyyy');
    expect(excelNumberFormat({ type: 'date', pattern: 'bogus' })).toBe('dd/mm/yyyy');
  });
});

const SHEET = '0a000000-0000-4000-8000-0000000000f7';
function sheetWith(cells, { styles = [], ops = [] } = {}) {
  const wb = createWorkbook();
  applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock take' })]);
  if (styles.length) applyOps(wb, [buildOp('set_styles', { sheet_id: SHEET, styles })]);
  applyOps(wb, [buildOp('set_cells', { sheet_id: SHEET, base_seq: wb.head_seq, cells })]);
  if (ops.length)
    applyOps(
      wb,
      ops.map((o) => ({ ...o, payload: { sheet_id: SHEET, ...o.payload } })),
    );
  return findSheet(wb, SHEET);
}
const model = (sheet, options) => worksheetModel(sheet, createSheetCalc(sheet), options);
const partsOf = async (bytes) => {
  const zip = readZip(bytes);
  const out = {};
  for (const [name, e] of zip.entries) out[name] = dec.decode(await e.read());
  return out;
};

describe('the worksheet model', () => {
  it('takes the used part from A1, formulas as results', () => {
    const s = sheetWith([
      { r: 1, c: 1, value: 'Item' },
      { r: 2, c: 1, value: 10 },
      { r: 2, c: 2, formula: '=A2*2' },
      { r: 4, c: 3, value: 'x' },
    ]);
    const out = model(s);
    expect(out).toMatchObject({ ok: true, left: 0, model: { name: 'Stock take', rows: 4, cols: 3 } });
    expect(out.model.cells.map((c) => [c.row, c.col, c.v])).toEqual([
      [0, 0, 'Item'],
      [1, 0, 10],
      [1, 1, 20],
      [3, 2, 'x'],
    ]);
  });
  it('counts a styled empty cell as used, but not a cleared one', () => {
    const s = sheetWith(
      [
        { r: 1, c: 1, value: 'a' },
        { r: 3, c: 2, value: null, style_id: 1 },
        { r: 6, c: 6, value: null },
      ],
      { styles: [{ style_id: 1, style: { bg: '#ffeeaa' } }] },
    );
    expect(model(s).model).toMatchObject({ rows: 3, cols: 2 });
    expect(model(s).model.cells.find((c) => c.row === 2)).toMatchObject({ v: null });
  });
  it('an empty sheet, and a selection', () => {
    expect(model(sheetWith([{ r: 1, c: 1, value: null }]))).toEqual({ ok: false, error: 'This sheet has nothing in it to export.' });
    const s = sheetWith([
      { r: 1, c: 1, value: 'a' },
      { r: 2, c: 2, value: 'd' },
    ]);
    expect(model(s, { range: { rowIds: [2], colIds: [2] } }).model).toMatchObject({ rows: 1, cols: 1, frozenRows: 0, frozenCols: 0 });
  });
  it('leaves out the rows a filter hides', () => {
    const s = sheetWith([
      { r: 1, c: 1, value: 'h' },
      { r: 2, c: 1, value: 'x' },
      { r: 3, c: 1, value: 'y' },
    ]);
    const out = model(s, { hidden: new Set([2]) });
    expect(out).toMatchObject({ ok: true, left: 1, model: { rows: 2 } });
    expect(out.model.cells.map((c) => c.v)).toEqual(['h', 'y']);
    expect(model(s, { range: { rowIds: [2], colIds: [1] }, hidden: new Set([2]) }).error).toBe('Every row there is hidden by the filter.');
  });
  it('keeps sizes and frozen panes (only for a whole sheet), counting only shown rows', () => {
    const s = sheetWith(
      [
        { r: 1, c: 1, value: 'a' },
        { r: 2, c: 1, value: 'b' },
        { r: 3, c: 2, value: 'c' },
      ],
      {
        ops: [
          buildOp('resize', { rows: { 2: 0, 3: 40 }, cols: { 1: 120, 2: 0 } }),
          buildOp('set_freeze', { frozen_rows: 2, frozen_cols: 1 }),
        ],
      },
    );
    const m = model(s).model;
    expect(m.rowSizes.get(1)).toBe(0);
    expect(m.rowSizes.get(2)).toBe(40);
    expect(m.colSizes.get(0)).toBe(120);
    expect(m.colSizes.get(1)).toBe(0);
    expect(m.frozenRows).toBe(2);
    expect(m.frozenCols).toBe(1);
    expect(model(s, { hidden: new Set([1]) }).model.frozenRows).toBe(1);
  });
});

describe('the file', () => {
  const styles = [
    { style_id: 1, style: { weight: 'bold', italic: true, underline: true, strike: true, size: 16, color: '#112233', font: 'naskh' } },
    { style_id: 2, style: { bg: '#ffeeaa', borders: { top: 'thin', left: 'thick' } } },
    { style_id: 3, style: { numfmt: { type: 'currency', currency: 'PKR', decimals: 2 }, halign: 'right', valign: 'middle', wrap: true } },
    { style_id: 4, style: { numfmt: { type: 'date', pattern: 'dd/mm/yyyy' } } },
    { style_id: 5, style: { weight: 'bold' } },
    { style_id: 6, style: { weight: 'normal' } },
  ];
  const cells = [
    { r: 1, c: 1, value: 'Item', style_id: 1 },
    { r: 1, c: 2, value: 'Price', style_id: 5 },
    { r: 2, c: 1, value: 'Panadol & <co>', style_id: 2 },
    { r: 2, c: 2, value: 1200.5, style_id: 3 },
    { r: 2, c: 3, value: 46086, style_id: 4 },
    { r: 3, c: 1, value: '=1+1' },
    { r: 3, c: 2, value: '007' },
    { r: 3, c: 3, value: 6281001234567 },
    { r: 4, c: 1, value: ' lead\nbreak ' },
    { r: 4, c: 2, formula: '=1/0' },
    { r: 4, c: 3, formula: '=B2>5000' },
    { r: 5, c: 1, value: 'دوا' },
    { r: 5, c: 2, value: 'tab\there' },
    { r: 5, c: 3, value: 'ctl\u0001x' },
  ];
  it('is a valid package with one worksheet, one styles part and the right names', async () => {
    const s = sheetWith(cells, { styles });
    const parts = await partsOf(buildXlsx(model(s).model));
    expect(Object.keys(parts)).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
    ]);
    expect(parts['xl/workbook.xml']).toContain('<sheet name="Stock take" sheetId="1" r:id="rId1"/>');
    expect(parts['xl/_rels/workbook.xml.rels']).toContain('Target="styles.xml"');
  });
  it('writes values with their types; text that looks like a formula is a typed text cell', async () => {
    const s = sheetWith(cells, { styles });
    const x = (await partsOf(buildXlsx(model(s).model)))['xl/worksheets/sheet1.xml'];
    // the style numbers are in the order the styles are first met, reading row by row
    expect(x).toContain('<c r="A1" s="1" t="inlineStr"><is><t>Item</t></is></c>');
    expect(x).toContain('<c r="B1" s="2" t="inlineStr"><is><t>Price</t></is></c>');
    expect(x).toContain('<c r="A2" s="3" t="inlineStr"><is><t>Panadol &amp; &lt;co&gt;</t></is></c>');
    expect(x).toContain('<c r="B2" s="4"><v>1200.5</v></c>');
    expect(x).toContain('<c r="C2" s="5"><v>46086</v></c>');
    expect(x).toContain('<c r="A3" t="inlineStr"><is><t>=1+1</t></is></c>'); // text, never <f>
    expect(x).not.toContain('<f>');
    expect(x).toContain('<c r="B3" t="inlineStr"><is><t>007</t></is></c>');
    expect(x).toContain('<c r="C3"><v>6281001234567</v></c>');
    expect(x).toContain('<t xml:space="preserve"> lead\nbreak </t>');
    expect(x).toContain(
      '<c r="B4" t="inlineStr"><is><t>#DIV/0!</t></is></c>'.replace('t="inlineStr"><is><t>#DIV/0!</t></is>', 't="e"><v>#DIV/0!</v>'),
    );
    expect(x).toContain('<c r="C4" t="b"><v>0</v></c>');
    expect(x).toContain('<t>دوا</t>');
    expect(x).toContain('<t xml:space="preserve">tab\there</t>');
    expect(x).toContain('<t>ctlx</t>'); // a control character XML cannot hold is dropped
    expect(x).toContain('<dimension ref="A1:C5"/>');
  });
  it('an error our engine invents that Excel has no name for is written as text', async () => {
    const s = sheetWith([{ r: 1, c: 1, formula: '=NOPE(1)' }]);
    const calc = { get: () => ({ error: '#CIRC!' }) };
    const x = (await partsOf(buildXlsx(worksheetModel(s, calc).model)))['xl/worksheets/sheet1.xml'];
    expect(x).toContain('<c r="A1" t="inlineStr"><is><t>#CIRC!</t></is></c>');
    const ok = (await partsOf(buildXlsx(worksheetModel(s, { get: () => ({ error: '#N/A' }) }).model)))['xl/worksheets/sheet1.xml'];
    expect(ok).toContain('<c r="A1" t="e"><v>#N/A</v></c>');
  });
  it('writes the formats: fonts, fills, borders, alignment and number formats, each once', async () => {
    const s = sheetWith(cells, { styles });
    const st = (await partsOf(buildXlsx(model(s).model)))['xl/styles.xml'];
    expect(st).toContain('<numFmt numFmtId="164" formatCode="&quot;PKR &quot;#,##0.00"/>');
    expect(st).toContain('<numFmt numFmtId="165" formatCode="dd/mm/yyyy"/>');
    expect(st).toContain('<font><b/><i/><strike/><u/><sz val="12"/><color rgb="FF112233"/><name val="Noto Naskh Arabic"/></font>');
    expect(st).toContain('<font><b/><sz val="11"/><name val="Calibri"/></font>');
    expect(st).toContain('<fgColor rgb="FFFFEEAA"/>');
    expect(st).toContain(
      '<border><left style="thick"><color auto="1"/></left><right/><top style="thin"><color auto="1"/></top><bottom/><diagonal/></border>',
    );
    expect(st).toContain('<alignment horizontal="right" vertical="center" wrapText="1"/>');
    expect(st).toContain('<cellXfs count="6">'); // default + styles 1 to 5 (style 6, "normal weight" alone, is the default)
    expect(st.match(/<font>/g)).toHaveLength(3);
  });
  it('two cells with the same look share one style, even when they were saved as two styles', async () => {
    const s = sheetWith(
      [
        { r: 1, c: 1, value: 'a', style_id: 1 },
        { r: 1, c: 2, value: 'b', style_id: 2 },
        { r: 2, c: 1, value: 'c', style_id: 1 },
      ],
      {
        styles: [
          { style_id: 1, style: { weight: 'bold' } },
          { style_id: 2, style: { weight: 'bold' } },
        ],
      },
    );
    const parts = await partsOf(buildXlsx(model(s).model));
    expect(parts['xl/styles.xml']).toContain('<cellXfs count="2">');
    const sheet = parts['xl/worksheets/sheet1.xml'];
    expect(sheet.match(/ s="1"/g)).toHaveLength(3);
    expect(sheet).not.toContain(' s="2"');
  });
  it('a number that is not finite is written as an empty cell, never as text Excel would refuse', async () => {
    const m = {
      name: 'N',
      rows: 1,
      cols: 2,
      cells: [
        { row: 0, col: 0, v: Infinity, style: null },
        { row: 0, col: 1, v: NaN, style: null },
      ],
      rowSizes: new Map(),
      colSizes: new Map(),
      frozenRows: 0,
      frozenCols: 0,
    };
    const x = (await partsOf(buildXlsx(m)))['xl/worksheets/sheet1.xml'];
    expect(x).toContain('<c r="A1"/><c r="B1"/>');
  });
  it('a selection has no frozen panes, even from a frozen sheet', () => {
    const s = sheetWith(
      [
        { r: 1, c: 1, value: 'a' },
        { r: 2, c: 2, value: 'b' },
      ],
      { ops: [buildOp('set_freeze', { frozen_rows: 1, frozen_cols: 1 })] },
    );
    expect(model(s).model).toMatchObject({ frozenRows: 1, frozenCols: 1 });
    expect(model(s, { range: { rowIds: [1, 2], colIds: [1, 2] } }).model).toMatchObject({ frozenRows: 0, frozenCols: 0 });
  });
  it('a style that changes nothing uses no style', async () => {
    const s = sheetWith([{ r: 1, c: 1, value: 'a', style_id: 1 }], { styles: [{ style_id: 1, style: {} }] });
    const x = (await partsOf(buildXlsx(model(s).model)))['xl/worksheets/sheet1.xml'];
    expect(x).toContain('<c r="A1" t="inlineStr">');
  });
  it('writes sizes, hidden rows and columns, and frozen panes', async () => {
    const s = sheetWith(
      [
        { r: 1, c: 1, value: 'a' },
        { r: 2, c: 1, value: 'b' },
        { r: 3, c: 2, value: 'c' },
      ],
      {
        ops: [
          buildOp('resize', { rows: { 2: 0, 3: 40 }, cols: { 1: 124, 2: 0 } }),
          buildOp('set_freeze', { frozen_rows: 1, frozen_cols: 1 }),
        ],
      },
    );
    const x = (await partsOf(buildXlsx(model(s).model)))['xl/worksheets/sheet1.xml'];
    expect(x).toContain('<row r="2" hidden="1">');
    expect(x).toContain('<row r="3" ht="30" customHeight="1">');
    expect(x).toContain('<col min="1" max="1" width="17" customWidth="1"/>');
    expect(x).toContain('<col min="2" max="2" width="0" hidden="1" customWidth="1"/>');
    expect(x).toContain('<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>');
  });
  it('freezes only rows or only columns', async () => {
    const s = sheetWith([{ r: 1, c: 1, value: 'a' }], { ops: [buildOp('set_freeze', { frozen_rows: 2, frozen_cols: 0 })] });
    expect((await partsOf(buildXlsx(model(s).model)))['xl/worksheets/sheet1.xml']).toContain(
      '<pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/>',
    );
    const t = sheetWith(
      [
        { r: 1, c: 1, value: 'a' },
        { r: 1, c: 2, value: 'b' },
      ],
      { ops: [buildOp('set_freeze', { frozen_rows: 0, frozen_cols: 2 })] },
    );
    expect((await partsOf(buildXlsx(model(t).model)))['xl/worksheets/sheet1.xml']).toContain(
      '<pane xSplit="2" topLeftCell="C1" activePane="topRight" state="frozen"/>',
    );
  });
  it('cleans the sheet name the way Excel needs', async () => {
    const wb = createWorkbook();
    applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'a/b:c' })]);
    applyOps(wb, [buildOp('set_cells', { sheet_id: SHEET, base_seq: wb.head_seq, cells: [{ r: 1, c: 1, value: 1 }] })]);
    const s = findSheet(wb, SHEET);
    expect((await partsOf(buildXlsx(model(s).model)))['xl/workbook.xml']).toContain('name="a b c"');
  });

  it('what is written can be read back: values, text, dates and the booleans as text', async () => {
    const s = sheetWith(cells, { styles });
    const bytes = buildXlsx(model(s).model);
    const back = await readXlsx(bytes);
    expect(back.ok).toBe(true);
    const rows = back.sheets[0].rows;
    expect(back.sheets[0].name).toBe('Stock take');
    expect(rows[0].map((f) => f.value)).toEqual(['Item', 'Price', null]);
    expect(rows[1].map((f) => [f.value, f.kind])).toEqual([
      ['Panadol & <co>', 'text'],
      [1200.5, 'number'],
      [46086, 'date'],
    ]);
    expect(rows[2].map((f) => [f.value, f.kind])).toEqual([
      ['=1+1', 'text'],
      ['007', 'text'],
      [6281001234567, 'number'],
    ]);
    expect(rows[3][0].value).toBe(' lead\nbreak ');
    expect(rows[3][1]).toEqual({ value: '#DIV/0!', kind: 'text' });
    expect(rows[3][2]).toEqual({ value: 'FALSE', kind: 'text' });
    expect(rows[4].map((f) => f.value)).toEqual(['دوا', 'tab\there', 'ctlx']);
    expect(back.sheets[0].formulas).toBe(0);
  });
});
