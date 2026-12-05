// Candela agent (Candela Live, slice 1): SERVER16 -> this function -> the same Dua tables, replacing Dropbox + the hourly pull.
// Brief: docs/modules/candela-live.md. The export file and the database call are exactly the ones the Dropbox feed uses:
//   - Body: the existing inventory export (products, paymentSummaryLast4Days, creditByCustomerLast4Days, strLast7Days,
//     strLineItemsLast7Days), optionally gzipped (header x-body-encoding: gzip).
//   - Same reshaping (buildPayload below) and the same atomic apply (inventory_apply_sync_body, migration 0307), so
//     history triggers, the 20% removal guard, the advisory lock, the failure log and every screen behave as before.
//   - Layer 1 (unchanged file): the agent sends x-probe: 1 with x-content-hash (SHA-256 of the JSON). Same hash as last
//     time: the check is recorded and no upload is needed. A real upload carries the same header; the function recomputes
//     it and refuses a mismatch (corrupted or truncated upload).
//   - Not a browser endpoint: no user JWT (verify_jwt = false in config.toml); the shared secret is the only way in.
//
// Secret (Dashboard -> Edge Functions -> Secrets; never in Git): CANDELA_AGENT_KEY (at least 32 random characters).
import { serviceClient } from '../_shared/clients.ts';
import { json } from '../_shared/http.ts';

const SOURCE = 'agent';
const MAX_BODY_SENT = 6 * 1024 * 1024; // bytes on the wire (the export is about 6.7 MB plain, about 1 MB gzipped)
const MAX_BODY_JSON = 16 * 1024 * 1024; // bytes after decompression; stops a decompression bomb
const HASH_PREFIX = 'agent:'; // keeps our hash apart from Dropbox's in inventory_sync_state.content_hash

type Item = Record<string, unknown>;
type DropboxInventoryFile = {
  products?: Item[];
  paymentSummaryLast4Days?: Item[];
  creditByCustomerLast4Days?: Item[];
  strLast7Days?: Item[];
  strLineItemsLast7Days?: Item[];
};

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' && v !== '' ? v : fallback);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
// Blank strings on Dropbox mean "no date". Never send "" to a date column.
const dateOrNull = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);


function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Reads a stream but gives up (null) as soon as it passes `max` bytes.
async function readLimited(stream: ReadableStream<Uint8Array> | null, max: number): Promise<Uint8Array | null> {
  if (!stream) return new Uint8Array(0);
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Copy of buildPayload in sync-inventory-from-dropbox/index.ts. A test keeps the two identical while both exist;
// once Dropbox is retired (CLV-8) this is the only copy.
function buildPayload(file: DropboxInventoryFile) {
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

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(req, 405, { error: 'method' });

  // ── who is calling? Only SERVER16's agent, with the shared secret ──
  const secret = Deno.env.get('CANDELA_AGENT_KEY') ?? '';
  if (secret.length < 32) return json(req, 500, { error: 'CANDELA_AGENT_KEY is not set (at least 32 characters) on this project' });
  const sent = req.headers.get('x-agent-key') ?? '';
  if (sent === '' || !safeEqual(sent, secret)) return json(req, 401, { error: 'auth' });

  const claimed = (req.headers.get('x-content-hash') ?? '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(claimed)) return json(req, 400, { error: 'x-content-hash (SHA-256 hex of the JSON) is required' });
  const db = serviceClient();

  // ── probe: has the file changed since the last successful sync? (no body, nothing to download or apply) ──
  if (req.headers.get('x-probe') === '1') {
    const { data: st } = await db.from('inventory_sync_state').select('content_hash').eq('id', 1).maybeSingle();
    if (st?.content_hash === HASH_PREFIX + claimed) {
      await db.rpc('inventory_note_unchanged', { p_content_hash: HASH_PREFIX + claimed, p_source: SOURCE, p_triggered_by: null });
      return json(req, 200, { ok: true, result: 'unchanged', checkedAt: new Date().toISOString() });
    }
    return json(req, 200, { ok: true, result: 'changed' });
  }

  const fail = async (status: number, error: string, detail?: string) => {
    await db.rpc('inventory_log_sync_failure', { p_error: detail ? `${error}: ${detail}` : error, p_source: SOURCE, p_triggered_by: null });
    return json(req, status, { error });
  };

  try {
    // ── read the body (size-capped, optional gzip) ──
    const gz = req.headers.get('x-body-encoding') === 'gzip';
    const declared = Number(req.headers.get('content-length') ?? '0');
    if (declared > MAX_BODY_SENT) return json(req, 413, { error: 'body too large' });
    const wire = await readLimited(req.body, MAX_BODY_SENT);
    if (wire === null) return json(req, 413, { error: 'body too large' });
    let bytes: Uint8Array | null = wire;
    if (gz) {
      try {
        const stream = new Blob([wire as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
        bytes = await readLimited(stream, MAX_BODY_JSON);
      } catch (_e) {
        return json(req, 400, { error: 'body is not valid gzip' });
      }
    }
    if (bytes === null) return json(req, 413, { error: 'body too large after decompression' });

    // ── integrity: the bytes must hash to what the agent announced ──
    if ((await sha256Hex(bytes)) !== claimed) return json(req, 400, { error: 'x-content-hash does not match the body' });

    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder().decode(bytes));
    } catch (_e) {
      return await fail(422, 'Upload is not valid JSON');
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return await fail(422, 'Upload is not the expected object shape');
    }
    const payload = buildPayload(raw as DropboxInventoryFile);
    if (payload.products.length === 0) return await fail(422, "Upload's products array is empty or missing");

    // Same single-body call as the Dropbox feed (see the notes in sync-inventory-from-dropbox). The agent can never
    // confirm a large removal: force is always false here.
    const applyBody = {
      meta: { source: SOURCE, triggered_by: null, force: false, content_hash: HASH_PREFIX + claimed },
      ...payload,
    };
    let res = await db.rpc('inventory_apply_sync_body', applyBody);
    // The apply is atomic and repeatable, so one retry after a short wait is safe for a statement timeout.
    if (res.error && /statement timeout|canceling statement/i.test(res.error.message)) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      res = await db.rpc('inventory_apply_sync_body', applyBody);
    }
    const { data, error } = res;
    if (error) return await fail(500, 'Sync failed; previous data kept', error.message);

    const out = (data ?? {}) as Record<string, unknown>;
    if (out.busy === true) return json(req, 409, { error: 'Another sync is already running. Nothing was changed.' });
    // Refusals are already written to the log by the database.
    if (out.refused === true) {
      return json(req, 422, {
        error: `Refused: this sync would remove ${out.wouldRemove} of ${out.active} active products. Nothing was changed.`,
        refused: true, wouldRemove: out.wouldRemove, active: out.active,
      });
    }
    return json(req, 200, { ...out, syncedAt: new Date().toISOString() });
  } catch (e) {
    return await fail(500, 'Sync failed; previous data kept', String(e));
  }
});
