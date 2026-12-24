import { rows, one } from '../db/index.js';
import { HttpError } from './http.js';
import { audit } from './orders.js';
import { getSetting, putSetting } from './pos.js';

// Status "Cancelled" chosen by hand: kept as a list of bill / advance numbers (no extra column needed).
const CANCEL_KEY = 'measure_cancelled';
const cancelledSet = async db => new Set(await getSetting(db, CANCEL_KEY, []));
async function markCancelled(db, ref, on) {
  const s = await cancelledSet(db); if (on) s.add(ref); else s.delete(ref);
  await putSetting(db, CANCEL_KEY, [...s].slice(-5000));
}



const DAY = "(s.created_at AT TIME ZONE 'Asia/Singapore')::date";
const EFFECTIVE = "CASE WHEN s.status = 'voided' THEN 'cancelled' ELSE s.tailoring_status END";

// Bills that carry stitching service lines with measurements, for the Measurements page. Each bill comes with those lines and their measurements.
export async function listMeasurementBills(db, { q = '', name = '', phone = '', status = 'all', from, to, limit = 300 }) {
  const w = [`s.channel = 'retail'`, `EXISTS (SELECT 1 FROM pos_sale_items i WHERE i.sale_id = s.id AND i.variant_snapshot ? 'measure')`], a = [];
  const add = v => { a.push(v); return '$' + a.length };
  const like = v => `%${String(v).trim().replace(/[\\%_]/g, m => '\\' + m)}%`;
  if (q.trim()) w.push(`s.invoice_no ILIKE ${add(like(q))}`);
  if (name.trim()) w.push(`s.customer_name ILIKE ${add(like(name))}`);
  if (phone.trim()) w.push(`regexp_replace(s.customer_phone, '\\D', '', 'g') LIKE ${add(`%${phone.replace(/\D/g, '')}%`)}`);
  if (from) w.push(`${DAY} >= ${add(from)}::date`);
  if (to) w.push(`${DAY} <= ${add(to)}::date`);
  const bills = await rows(db, `SELECT s.id, s.invoice_no AS "invoiceNo", s.customer_name AS "customerName", s.customer_phone AS "customerPhone", s.customer_address AS "customerAddress",
      s.bill_date::text AS "billDate", s.created_at AS "createdAt", ${EFFECTIVE} AS status, s.total_amount AS total, s.share_token AS "shareToken"
    FROM pos_sales s WHERE ${w.join(' AND ')} ORDER BY s.id DESC LIMIT ${Math.min(limit, 5000)}`, a);
  const gone = await cancelledSet(db);
  for (const b of bills) if (gone.has(b.invoiceNo)) { b.status = 'cancelled'; b.manualCancel = true }
  const counts = { all: bills.length, pending: 0, completed: 0, cancelled: 0 };
  for (const b of bills) counts[b.status]++;
  const shown = status === 'all' ? bills : bills.filter(b => b.status === status);
  if (shown.length) {
    const items = await rows(db, `SELECT i.sale_id AS "saleId", i.name_snapshot AS name, i.unit_price AS "unitPrice", i.quantity, i.line_total AS "lineTotal", i.variant_snapshot -> 'measure' AS measure
      FROM pos_sale_items i WHERE i.sale_id = ANY($1::int[]) AND i.variant_snapshot ? 'measure' ORDER BY i.id`, [shown.map(b => b.id)]);
    for (const b of shown) b.items = items.filter(i => i.saleId === b.id).map(({ saleId, ...i }) => i);
  }
  // Open advance orders (deposit taken, not yet billed) whose items carry measurements: listed too, tagged "Advance" (completed = ready for collection).
  const aw = [`a.status IN ('pending', 'ready')`, `EXISTS (SELECT 1 FROM jsonb_array_elements(a.items) e WHERE e ? 'measure')`], aa = [];
  const aadd = v => { aa.push(v); return '$' + aa.length };
  const ADAY = "(a.created_at AT TIME ZONE 'Asia/Singapore')::date";
  if (q.trim()) aw.push(`a.code ILIKE ${aadd(like(q))}`);
  if (name.trim()) aw.push(`a.customer_name ILIKE ${aadd(like(name))}`);
  if (phone.trim()) aw.push(`regexp_replace(a.customer_phone, '\\D', '', 'g') LIKE ${aadd(`%${phone.replace(/\D/g, '')}%`)}`);
  if (from) aw.push(`${ADAY} >= ${aadd(from)}::date`);
  if (to) aw.push(`${ADAY} <= ${aadd(to)}::date`);
  const adv = await rows(db, `SELECT a.code AS "invoiceNo", a.customer_name AS "customerName", a.customer_phone AS "customerPhone", a.customer_address AS "customerAddress",
      ${ADAY}::text AS "billDate", a.created_at AS "createdAt", a.total_amount AS total, a.status AS adv, a.items FROM pos_advances a WHERE ${aw.join(' AND ')} ORDER BY a.id DESC LIMIT ${Math.min(limit, 5000)}`, aa);
  const advances = adv.map(({ items: list, adv: st, ...x }) => ({ ...x, kind: 'advance', status: gone.has(x.invoiceNo) ? 'cancelled' : st === 'ready' ? 'completed' : 'pending', shareToken: null,
    items: (list || []).filter(i => i.measure).map(i => ({ name: i.name, unitPrice: i.price, quantity: i.qty, lineTotal: i.price * i.qty, measure: i.measure })) }));
  counts.all += advances.length; for (const a of advances) counts[a.status]++;
  const merged = [...shown.map(({ id, ...b }) => ({ ...b, kind: 'bill' })), ...advances.filter(a => status === 'all' || a.status === status)]
    .sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
  return { counts, bills: merged };
}

// Removes the measurements from a bill's lines or an open advance order's items. The bill / order itself is kept.
export async function deleteMeasurements(db, user, kind, ref) {
  if (kind === 'advance') {
    const a = await one(db, 'SELECT id FROM pos_advances WHERE code = $1', [ref]);
    if (!a) throw new HttpError(404, 'Advance order not found');
    await db.query(`UPDATE pos_advances SET items = (SELECT jsonb_agg(e - 'measure' ORDER BY n) FROM jsonb_array_elements(items) WITH ORDINALITY t(e, n)) WHERE id = $1`, [a.id]);
  } else {
    const s = await one(db, 'SELECT id FROM pos_sales WHERE invoice_no = $1', [ref]);
    if (!s) throw new HttpError(404, 'Invoice not found');
    await db.query(`UPDATE pos_sale_items SET variant_snapshot = variant_snapshot - 'measure' WHERE sale_id = $1`, [s.id]);
  }
  await audit(db, user.id, 'pos.measurements_deleted', kind === 'advance' ? 'pos_advance' : 'pos_sale', ref, {});
  return { ok: true };
}

export async function setTailoring(db, user, invoice, status, kind = 'bill') {
  if (status === 'cancelled') {
    const ok = kind === 'advance' ? await one(db, 'SELECT 1 FROM pos_advances WHERE code = $1', [invoice]) : await one(db, 'SELECT 1 FROM pos_sales WHERE invoice_no = $1', [invoice]);
    if (!ok) throw new HttpError(404, kind === 'advance' ? 'Advance order not found' : 'Invoice not found');
    await markCancelled(db, invoice, true);
    await audit(db, user.id, 'pos.tailoring', kind === 'advance' ? 'pos_advance' : 'pos_sale', invoice, { status });
    return { invoiceNo: invoice, status };
  }
  await markCancelled(db, invoice, false);
  if (kind === 'advance') {
    const a = await one(db, "SELECT id, status FROM pos_advances WHERE code = $1 AND finalized_invoice IS NULL", [invoice]);
    if (!a) throw new HttpError(404, 'Advance order not found');
    if (a.status === 'cancelled') throw new HttpError(409, 'A cancelled advance order cannot be changed', 'cancelled');
    await db.query('UPDATE pos_advances SET status = $2 WHERE id = $1', [a.id, status === 'completed' ? 'ready' : 'pending']);
    await audit(db, user.id, 'pos.tailoring', 'pos_advance', invoice, { status });
    return { invoiceNo: invoice, status };
  }
  const s = await one(db, 'SELECT id, status FROM pos_sales WHERE invoice_no = $1', [invoice]);
  if (!s) throw new HttpError(404, 'Invoice not found');
  if (s.status === 'voided') throw new HttpError(409, 'A cancelled bill cannot be changed', 'voided');
  await db.query('UPDATE pos_sales SET tailoring_status = $2 WHERE id = $1', [s.id, status]);
  await audit(db, user.id, 'pos.tailoring', 'pos_sale', invoice, { status });
  return { invoiceNo: invoice, status };
}

// Changes the promised (due) date of a stitching order: a bill (by invoice number) or an open advance order (by code).
export async function setDueDate(db, user, { kind, ref, due }) {
  if (kind === 'advance') {
    const a = await one(db, "SELECT id, items FROM pos_advances WHERE code = $1 AND status IN ('pending', 'ready')", [ref]);
    if (!a) throw new HttpError(404, 'Open advance order not found');
    const items = (a.items || []).map(i => i.measure ? { ...i, measure: { ...i.measure, dueDate: due } } : i);
    await db.query('UPDATE pos_advances SET delivery_date = $2::date, items = $3::jsonb WHERE id = $1', [a.id, due, JSON.stringify(items)]);
  } else {
    const s = await one(db, 'SELECT id, status FROM pos_sales WHERE invoice_no = $1', [ref]);
    if (!s) throw new HttpError(404, 'Invoice not found');
    if (s.status === 'voided') throw new HttpError(409, 'A cancelled bill cannot be changed', 'voided');
    await db.query("UPDATE pos_sale_items SET variant_snapshot = jsonb_set(variant_snapshot, '{measure,dueDate}', to_jsonb($2::text)) WHERE sale_id = $1 AND variant_snapshot ? 'measure'", [s.id, due]);
  }
  await audit(db, user.id, 'pos.stitch_due', kind === 'advance' ? 'pos_advance' : 'pos_sale', ref, { due });
  return { ref, due };
}

// ---------- Stitching dashboard / orders / reports ----------
// A "stitching order" is a retail bill with at least one stitching line, or an open advance order whose items carry measurements.
// Active = pending bills + open advance orders. Dates are Asia/Singapore days (YYYY-MM-DD).
const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date());
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10) };
const minDate = list => list.filter(Boolean).sort()[0] ?? null;

async function stitchRows(db) {
  const bills = await rows(db, `
    SELECT s.invoice_no AS "invoiceNo", s.customer_name AS "customerName", s.customer_phone AS "customerPhone", s.bill_date::text AS "billDate", s.created_at AS "createdAt", s.is_gst AS "isGst", s.share_token AS "shareToken",
           CASE WHEN s.status = 'voided' THEN 'cancelled' ELSE s.tailoring_status END AS status, s.total_amount AS total,
           json_agg(json_build_object('name', i.name_snapshot, 'qty', i.quantity, 'amount', i.line_total - i.discount_alloc, 'due', i.variant_snapshot -> 'measure' ->> 'dueDate') ORDER BY i.id) AS lines
    FROM pos_sales s JOIN pos_sale_items i ON i.sale_id = s.id
    WHERE s.channel = 'retail' AND i.variant_snapshot ? 'measure' GROUP BY s.id ORDER BY s.id DESC LIMIT 1000`);
  const adv = await rows(db, `SELECT code, customer_name AS "customerName", customer_phone AS "customerPhone", created_at::date::text AS "billDate", created_at AS "createdAt", total_amount AS total, deposit, delivery_date::text AS "deliveryDate", items
    FROM pos_advances WHERE status IN ('pending', 'ready') ORDER BY id DESC LIMIT 500`);
  const advances = adv.filter(a => (a.items || []).some(i => i.measure)).map(a => {
    const lines = a.items.filter(i => i.measure).map(i => ({ name: i.name, qty: i.qty, amount: i.price * i.qty, due: i.measure?.dueDate ?? null }));
    return { kind: 'advance', createdAt: a.createdAt, code: a.code, customerName: a.customerName, customerPhone: a.customerPhone, billDate: a.billDate, status: 'pending', total: a.total, balance: a.total - a.deposit, lines, due: minDate([...lines.map(l => l.due), a.deliveryDate]) };
  });
  const bs = bills.map(b => ({ kind: 'bill', ...b, due: minDate(b.lines.map(l => l.due)) }));
  return { bills: bs, advances };
}
const garments = o => o.lines.reduce((s, l) => s + l.qty, 0);
const value = o => o.lines.reduce((s, l) => s + l.amount, 0);
const brief = o => ({ kind: o.kind, ref: o.invoiceNo ?? o.code, shareToken: o.shareToken ?? null, customerName: o.customerName, customerPhone: o.customerPhone, billDate: o.billDate, time: o.createdAt ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(o.createdAt)) : null, due: o.due, status: o.status, total: o.total, balance: o.balance ?? 0, garments: garments(o), isGst: o.isGst ?? null, garmentNames: [...new Set(o.lines.map(l => l.name))].join(', ') });

export async function stitchingOrders(db, { q = '', name = '', phone = '', status = 'all', from, to, due = 'all', dueFrom, dueTo, kind = 'all', garment = '', gst = 'all', sort = 'new' }) {
  const { bills, advances } = await stitchRows(db); const today = istToday();
  const has = (v, t) => String(v ?? '').toLowerCase().includes(String(t).trim().toLowerCase());
  const digits = s => String(s ?? '').replace(/\D/g, '');
  const all = [...advances, ...bills].filter(o => (!q.trim() || has(o.invoiceNo ?? o.code, q)) && (!name.trim() || has(o.customerName, name)) && (!phone.trim() || digits(o.customerPhone).includes(digits(phone)))
    && (!from || o.billDate >= from) && (!to || o.billDate <= to)
    && (kind === 'all' || o.kind === kind) && (!garment.trim() || o.lines.some(l => has(l.name, garment))) && (gst === 'all' || (gst === 'gst' ? o.isGst === true : o.isGst === false))
    && (!dueFrom || (o.due && o.due >= dueFrom)) && (!dueTo || (o.due && o.due <= dueTo))
    && (due === 'all' || (due === 'none' ? !o.due : due === 'overdue' ? (o.due && o.due < today && ['pending'].includes(o.status)) : due === 'today' ? o.due === today : due === 'week' ? (o.due && o.due >= today && o.due <= addDays(today, 7)) : true)));
  const counts = { all: all.length, pending: all.filter(o => o.status === 'pending').length, completed: all.filter(o => o.status === 'completed').length, cancelled: all.filter(o => o.status === 'cancelled').length };
  const list = all.filter(o => status === 'all' || o.status === status);
  list.sort(sort === 'due' ? (a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') : sort === 'old' ? (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) : (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return { counts, orders: list.map(brief) };
}

export async function stitchingOverview(db, { from, to }) {
  const { bills, advances } = await stitchRows(db);
  const today = istToday(), soon = addDays(today, 7);
  const active = [...advances, ...bills.filter(b => b.status === 'pending')];
  const inPeriod = bills.filter(b => (!from || b.billDate >= from) && (!to || b.billDate <= to));
  const done = inPeriod.filter(b => b.status === 'completed');
  const revenue = done.reduce((s, b) => s + value(b), 0), gstRev = done.filter(b => b.isGst).reduce((s, b) => s + value(b), 0), gstBills = done.filter(b => b.isGst).length;
  const gar = done.reduce((s, b) => s + garments(b), 0);
  const byGarment = new Map(), byDay = new Map();
  for (const b of done) {
    byDay.set(b.billDate, (byDay.get(b.billDate) ?? 0) + value(b));
    for (const l of b.lines) { const g = byGarment.get(l.name) ?? { name: l.name, qty: 0, revenue: 0 }; g.qty += l.qty; g.revenue += l.amount; byGarment.set(l.name, g) }
  }
  const overdue = active.filter(o => o.due && o.due < today), dueToday = active.filter(o => o.due === today);
  return {
    from, to, today,
    activeOrders: active.length, dueToday: dueToday.length, overdue: overdue.length, completed: done.length,
    stitchingRevenue: revenue, gstRevenue: gstRev, nonGstRevenue: revenue - gstRev, gstBills, nonGstBills: done.length - gstBills, bills: done.length, garments: gar, averageGarment: gar ? Math.round(revenue / gar) : 0,
    openAdvances: advances.length, balanceToCollect: advances.reduce((s, a) => s + a.balance, 0),
    pendingValue: active.reduce((s, o) => s + value(o), 0), pendingOrders: active.length,
    dueSoon: active.filter(o => o.due && o.due >= today && o.due <= soon).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 12).map(brief),
    overdueList: overdue.sort((a, b) => a.due.localeCompare(b.due)).slice(0, 12).map(brief),
    recent: [...advances, ...bills].sort((a, b) => b.billDate.localeCompare(a.billDate)).slice(0, 8).map(brief),
    byGarment: [...byGarment.values()].sort((a, b) => b.revenue - a.revenue), byDay: [...byDay].sort().map(([day, amount]) => ({ day, amount })),
    byStatus: { pending: inPeriod.filter(b => b.status === 'pending').length + advances.length, completed: done.length, cancelled: inPeriod.filter(b => b.status === 'cancelled').length },
  };
}
