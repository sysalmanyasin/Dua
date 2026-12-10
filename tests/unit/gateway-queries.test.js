// The approved Candela query library (candela-gateway/): read-only guard, registry shape, and the business rules that must survive any edit.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkReadOnly } from '../../candela-gateway/tools/sql-guard.mjs';
import { checkRegistry, hashSql } from '../../candela-gateway/tools/check-gateway-queries.mjs';

const root = new URL('../../candela-gateway/', import.meta.url);
const registry = JSON.parse(readFileSync(new URL('queries.json', root), 'utf8'));
const sql = (id) => readFileSync(new URL(registry.queries.find((q) => q.id === id).file, root), 'utf8');

describe('read-only guard', () => {
  it.each([
    'INSERT INTO t VALUES (1)',
    'UPDATE t SET a = 1',
    'DELETE FROM t',
    'SELECT * INTO #x FROM t',
    'SELECT 1; DROP TABLE t',
    'EXEC sp_who',
    'SELECT 1; EXECUTE xp_cmdshell',
    'MERGE t USING s ON 1=1',
    'TRUNCATE TABLE t',
    'USE master',
    'WAITFOR DELAY 00:00:05',
  ])('rejects %s', (text) => {
    expect(checkReadOnly(text).length).toBeGreaterThan(0);
  });

  it('ignores forbidden words inside comments and string literals, and allows plain reads', () => {
    expect(checkReadOnly("-- we never DELETE\nSELECT 'DROP' AS a /* INSERT */ FROM t WITH (NOLOCK)")).toEqual([]);
    expect(checkReadOnly('DECLARE @a INT = 1; SELECT @a')).toEqual([]);
  });
});

describe('query registry', () => {
  it('is well formed, read-only and hash-locked', () => {
    expect(checkRegistry(registry)).toEqual([]);
  });

  it('detects an edited query file', () => {
    const edited = (rel) => readFileSync(new URL(rel, root), 'utf8') + '\n-- changed';
    expect(checkRegistry(registry, edited).some((p) => p.includes('sha256 does not match'))).toBe(true);
  });

  it('hashes the same with Windows line endings', () => {
    expect(hashSql('a\r\nb')).toBe(hashSql('a\nb'));
  });

  it('covers the five existing output keys and nothing else', () => {
    expect(registry.queries.map((q) => q.jsonKey)).toEqual([
      'products',
      'paymentSummaryLast4Days',
      'creditByCustomerLast4Days',
      'strLast7Days',
      'strLineItemsLast7Days',
    ]);
  });

  it('keeps shop 10 in every query', () => {
    for (const q of registry.queries) expect(sql(q.id)).toMatch(/shop_id = 10/);
  });
});

describe('business rules that must not change (BUSINESS_RULES, owner brief)', () => {
  const products = () => sql('products_inventory');
  it('uses the exclusive end boundary and a separate Today window', () => {
    expect(products()).toMatch(/DECLARE @EndBoundary DATETIME = CAST\(CAST\(GETDATE\(\) AS DATE\) AS DATETIME\)/);
    expect(products()).toMatch(/sl\.sale_date >= @EndBoundary AND sl\.sale_date < @Now/);
  });
  it('keeps rows with any activity today (sold-out-today fix)', () => {
    expect(products()).toContain('ISNULL(sale.NetQtyToday, 0) <> 0');
  });
  it('is pack aware and guards NULL VAT', () => {
    expect(products()).toContain("sli.Con_Unit = 'Pack' AND sli.PackSize > 0 THEN sli.PriceAfterDiscount / sli.PackSize");
    expect(products()).toContain('ISNULL(sli.VatChargedPerUnit,0) / sli.PackSize');
  });
  it('takes tax from the most recent sale line', () => {
    expect(products()).toContain('ORDER BY sl2.sale_date DESC');
  });
  it('payment and credit queries exclude voided sales; STR queries filter on issue_date', () => {
    expect(sql('payment_summary')).toContain('ISNULL(sl.IsVoided, 0) = 0');
    expect(sql('credit_by_customer')).toContain('ISNULL(sl.IsVoided, 0) = 0');
    for (const id of ['str_headers', 'str_line_items']) expect(sql(id)).toContain('s.issue_date >= @StrStart');
  });
  it('does not compute Difference Qty server side', () => {
    expect(sql('str_line_items')).not.toMatch(/dispatch_quantity\s*-\s*/i);
  });
});

describe('output formats match the existing export script', () => {
  const col = (id, json) => registry.queries.find((q) => q.id === id).columns.find((c) => c.json === json);
  it('keeps the old casts: NULL double/int -> 0, dispatch/receive/netDispatch qty stay null-able, dates are yyyy-MM-dd', () => {
    expect(col('products_inventory', 'unitPrice').type).toBe('double');
    expect(col('products_inventory', 'stock').type).toBe('int');
    expect(col('products_inventory', 'isTaxable').type).toBe('bool');
    expect(col('products_inventory', 'lastSaleDate').type).toBe('date');
    for (const j of ['dispatchQty', 'receiveQty', 'netDispatchQty']) expect(col('str_line_items', j).type).toBe('double_or_null');
    for (const j of ['strDate', 'dispatchedDate', 'receiveDate']) expect(col('str_headers', j).type).toBe('date');
    for (const j of ['dispatchShopId', 'receiveShopId']) expect(col('str_headers', j).type).toBe('int');
  });
  it('has no unconfirmed ("assumed") columns left', () => {
    for (const q of registry.queries) for (const c of q.columns) expect(c.assumed).toBeUndefined();
  });
});

describe('account safety setting', () => {
  it('ships with allowElevatedAccount = false', () => {
    const ex = JSON.parse(readFileSync(new URL('config.example.json', root), 'utf8'));
    expect(ex.allowElevatedAccount).toBe(false);
  });
});
