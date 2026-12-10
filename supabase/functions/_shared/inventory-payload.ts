// The mapping from the Candela snapshot's keys (products, paymentSummaryLast4Days, ...) to the payload that
// inventory_apply_sync_body() and gw_shadow_report_body() take (products, payment_summary, ...).
// This is a COPY of buildPayload() in sync-inventory-from-dropbox/index.ts (Candela Gateway phase 1, option B in
// docs/modules/gateway-design.md section 3.1): the live Dropbox function is deliberately left untouched until Dropbox is retired.
// tests/unit/edge-ingest-candela-snapshot.test.js proves both produce the same payload for the same file; if you change one, change both.
export type Item = Record<string, unknown>;
export type InventoryFile = {
  products?: Item[];
  paymentSummaryLast4Days?: Item[];
  creditByCustomerLast4Days?: Item[];
  strLast7Days?: Item[];
  strLineItemsLast7Days?: Item[];
};

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' && v !== '' ? v : fallback);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
// Blank strings in the file mean "no date". Never send "" to a date column.
const dateOrNull = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

export function buildPayload(file: InventoryFile) {
  const products = (file.products ?? []).filter((p) => !!p.name).map((p) => ({
    code: str(p.code), name: String(p.name), qty: num(p.stock), price: num(p.unitPrice),
    company: str(p.company, 'Unassigned Manufacturer'), generic: str(p.generic),
    supplier: str(p.supplier, 'Unassigned Supplier'),
    conversion_factor: num(p.conversionFactor) || 1,
    // INV-18: was the pack size in the file a real number above zero? (conversion_factor is 1 when it was not)
    pack_valid: typeof p.conversionFactor === 'number' && Number.isFinite(p.conversionFactor) && p.conversionFactor > 0,
    creation_date: dateOrNull(p.creationDate), last_receive_date: dateOrNull(p.lastReceiveDate),
    last_sale_date: dateOrNull(p.lastSaleDate),
    net_qty_today: num(p.netQtyToday), net_qty_30_days: num(p.netQty30Days),
    net_qty_60_days: num(p.netQty60Days), net_qty_90_days: num(p.netQty90Days),
    sale_value_incl_tax_today: num(p.saleValueInclTaxToday),
    sale_value_incl_tax_30_days: num(p.saleValueInclTax30Days),
    sale_value_incl_tax_60_days: num(p.saleValueInclTax60Days),
    sale_value_incl_tax_90_days: num(p.saleValueInclTax90Days),
    sale_value_excl_tax_today: num(p.saleValueExclTaxToday),
    sale_value_excl_tax_30_days: num(p.saleValueExclTax30Days),
    sale_value_excl_tax_60_days: num(p.saleValueExclTax60Days),
    sale_value_excl_tax_90_days: num(p.saleValueExclTax90Days),
    tax_percent: num(p.taxPercent), is_taxable: p.isTaxable === true,
  }));

  const payment_summary = (file.paymentSummaryLast4Days ?? []).filter((r) => !!dateOrNull(r.saleDay)).map((r) => ({
    sale_day: r.saleDay, cash_sale: num(r.cashSale), card_sale: num(r.cardSale),
    credit_sale: num(r.creditSale), total_sale: num(r.totalSale),
  }));

  const credit_by_customer = (file.creditByCustomerLast4Days ?? []).filter((r) => !!dateOrNull(r.saleDay)).map((r) => ({
    sale_day: r.saleDay, customer_name: str(r.customerName),
    credit_amount: num(r.creditAmount), receipt_count: num(r.receiptCount),
  }));

  const str_headers = (file.strLast7Days ?? []).filter((r) => r.strId != null).map((r) => ({
    str_id: r.strId, str_number: str(r.strNumber), master_str_id: str(r.masterStrId), ref_no: str(r.refNo),
    media: str(r.media), str_status: str(r.strStatus), str_date: dateOrNull(r.strDate), issued_by: str(r.issuedBy),
    dispatched_date: dateOrNull(r.dispatchedDate), dispatch_status: str(r.dispatchStatus),
    dispatched_by: str(r.dispatchedBy), receive_date: dateOrNull(r.receiveDate),
    receive_status: str(r.receiveStatus), received_by: str(r.receivedBy), comments: str(r.comments),
    dispatch_shop_id: numOrNull(r.dispatchShopId), dispatch_branch: str(r.dispatchBranch),
    receive_shop_id: numOrNull(r.receiveShopId), receive_branch: str(r.receiveBranch),
    direction: ['in', 'out'].includes(String(r.direction)) ? r.direction : '',
    driver_name: str(r.driverName), vehicle_number: str(r.vehicleNumber), consignment_no: str(r.consignmentNo),
    no_of_boxes: str(r.noOfBoxes), weight_of_shipment: str(r.weightOfShipment),
  }));

  // Keep only line items whose header is in this batch (foreign key).
  const headerIds = new Set(str_headers.map((h) => h.str_id));
  const str_line_items = (file.strLineItemsLast7Days ?? [])
    .filter((r) => r.strId != null && r.strItemId != null && headerIds.has(r.strId))
    .map((r) => ({
      str_id: r.strId, str_item_id: r.strItemId, product_code: str(r.productCode),
      product_name: str(r.productName), carton_no: str(r.cartonNo), str_qty: num(r.strQty),
      dispatch_qty: numOrNull(r.dispatchQty), receive_qty: numOrNull(r.receiveQty),
      net_dispatch_qty: numOrNull(r.netDispatchQty), product_price: num(r.productPrice), cost_price: num(r.costPrice),
    }));

  return { products, payment_summary, credit_by_customer, str_headers, str_line_items };
}
