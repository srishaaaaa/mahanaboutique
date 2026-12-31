import { Router } from 'express';
import { z } from 'zod';
import { one, rows } from '../db/index.js';
import { HttpError, wrap } from '../lib/http.js';
import { audit } from '../lib/orders.js';
import { hasCostColumns, hasVariantCost, hasWeightColumns } from '../lib/cost.js';
import { createReturn, getReturn } from '../lib/returns.js';
import { editSale, PHONE_SQL } from '../lib/pos.js';
import { capFlags } from '../lib/catalog.js';
import { loadRules } from '../lib/delivery.js';
import { syncWebOrders } from '../lib/webSales.js';
import { listMeasurementBills, setTailoring, stitchingOrders, stitchingOverview, deleteMeasurements, setDueDate } from '../lib/measurements.js';
import { modeBalances, expenseDeduct, birthdays, stockMovements, adjustStock, createAdvance, finalizeAdvance, getAdvance, listAdvances, setAdvanceStatus, setAdvanceDelivery, shopInfo, couponProblem, couponAccessProblem, createSale, getSale, getSetting, listCustomers, listExpenses, listProducts, listSales, normPhone, putSetting, report, searchVariants, voidSale } from '../lib/pos.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const paise = z.number().int().min(0).max(100_000_000);
const text = n => z.string().trim().max(n);
const channel = z.enum(['retail', 'wholesale']).default('retail');
const gstFilter = z.enum(['all', 'gst', 'nongst']).default('all');
const payFilter = z.enum(['all', 'cash', 'upi', 'card', 'split']).default('all');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date());

// Stitching measurements on a service line (Billing → Add service → Measurements). Sizes are in cm.
const cm = z.number().min(0).max(500);
const measure = z.object({
  frontNeck: text(60).optional(), backNeck: text(60).optional(), sleeveType: text(40).optional(), sleeveLength: text(40).optional(), dueDate: date.optional(),
  cm: z.object({ front_neck: cm, back_neck: cm, shoulder: cm, sleeve_length: cm, arm_hole_curve: cm, shoulder_to_waist: cm, chest: cm, waist: cm, blouse_length: cm, side_cut: cm, front_cut: cm, back_cut: cm }).partial().default({}),
  remarks: z.array(text(200).min(1)).max(20).default([]),
});
const item = z.union([
  z.object({ variantId: z.number().int().positive(), qty: z.number().int().min(1).max(999), taxRate: z.number().int().min(0).max(28).optional(), measure: measure.optional() }),
  // free-text line (retail "Item name / description", services, and every wholesale line): cashier-entered price, no stock
  z.object({ name: text(160).min(1), sku: text(60).optional(), price: paise, qty: z.number().int().min(1).max(99999), taxRate: z.number().int().min(0).max(28).default(0), measure: measure.optional() }),
]);
const saleBody = z.object({
  idempotencyKey: z.string().min(8).max(80),
  channel,
  source: z.enum(['offline', 'online']).default('offline'),
  billDate: date.optional(),
  items: z.array(item).min(1).max(100),
  customerName: text(120).default(''),
  customerPhone: text(20).regex(/^[0-9+\-\s]*$/, 'Phone may only contain digits').default(''),
  customerAddress: text(300).default(''),
  customerDob: date.optional(),
  isGst: z.boolean().default(true), gstInclusive: z.boolean().default(false), // true: the prices already contain GST
  gstRate: z.number().int().min(0).max(28).optional(), // flat GST % for the whole bill; omitted = each item's own rate
  discountType: z.enum(['percent', 'fixed']).default('fixed'),
  discountValue: paise.default(0),
  couponCode: text(40).optional(),
  deliveryFee: paise.default(0),
  paymentMode: z.enum(['cash', 'upi', 'card', 'split']),
  cashTendered: paise.optional(),
  payments: z.object({ cash: paise.default(0), upi: paise.default(0), card: paise.default(0) }).default({}),
  paymentRef: text(80).optional(),
  notes: text(500).optional(),
});
const settingsBody = z.object({
  gstin: text(15).regex(/^([0-9A-Za-z-]{8,15})?$/, 'Enter a valid GST registration number').default(''), // Singapore GST Reg. No. (e.g. M90312345A)
  showGstRetail: z.boolean().default(false),
  showGstWholesale: z.boolean().default(false),
  deliveryPresets: z.array(z.object({ name: text(60).min(1), fee: paise })).max(20).default([]),
  state: text(60).default('Singapore'),
  terms: text(600).default('Custom-stitched and altered garments are made to order and are non-returnable.'),
  // Shop details printed on POS bills. Blank means "use the website's store details".
  shopName: text(80).default(''), shopAddress: text(400).default(''), shopPhone: text(30).default(''), shopEmail: text(120).default(''),
  ownerName: text(80).default(''), ownerPhone: text(30).default(''), whatsapp: text(30).default(''), city: text(80).default(''), hours: text(120).default(''), shopNameTamil: text(80).default(''), instagram: text(60).default(''),
  accent: z.string().regex(/^(#[0-9a-fA-F]{6})?$/, 'Pick a colour').default(''), // one accent colour for the POS; blank = the default
});
const couponBody = z.object({
  code: text(40).regex(/^[A-Za-z0-9_-]{3,40}$/, 'Use 3-40 letters, digits, - or _'),
  discountType: z.enum(['percent', 'fixed']), discountValue: z.number().int().min(1).max(100_000_000),
  minOrder: paise.default(0), expiresOn: date.nullable().default(null), usageLimit: z.number().int().min(1).nullable().default(null),
  sentOnly: z.boolean().default(false),
}).refine(c => c.discountType !== 'percent' || c.discountValue <= 100, { message: 'Percent discount cannot exceed 100', path: ['discountValue'] });
const wsItem = z.object({ code: text(60).min(1), company: text(120).default(''), colour: text(60).default('') });
const customerBody = z.object({ name: text(120).default(''), phone: text(20).regex(/^[0-9+\-\s]*$/, 'Phone may only contain digits'), dob: date.nullable().default(null), notes: text(300).nullable().default(null) });
const expenseBody = z.object({ title: text(120).min(1), category: text(60).default('General'), amount: z.number().int().min(1).max(100_000_000), paymentMode: z.enum(['cash', 'upi', 'card']).default('cash'), notes: text(300).nullable().default(null), date: date.optional(), subtract: z.boolean().optional() });
const productPatch = z.object({ name: text(160).min(1), price: paise, costPrice: paise.optional(), weightGrams: z.number().int().min(0).max(100_000).optional(), taxRate: z.number().int().min(0).max(28), categorySlug: text(80).nullable().default(null), status: z.enum(['draft', 'active', 'archived']),
  description: text(4000).optional(), material: text(80).optional(), featured: z.boolean().optional(), collections: z.array(text(120).min(1)).max(50).optional(), lowAlert: z.number().int().min(0).max(100000).optional(), newArrival: z.boolean().optional(), bestSeller: z.boolean().optional() });
const variantPatch = z.object({ size: text(40).min(1), color: text(40).min(1), sku: text(80).min(1), price: paise.nullable(), cost: paise.nullable(), weight: z.number().int().min(0).max(100_000).nullable(), active: z.boolean(), lowAlert: z.number().int().min(0).max(100_000).nullable() }).partial();
const variantBody = z.object({ size: text(40).min(1), color: text(40).default('Default'), sku: text(80).min(1), stock: z.number().int().min(0).max(1_000_000).default(0), lowAlert: z.number().int().min(0).max(100_000).nullable().optional() });
const colourBody = z.object({ color: text(40).min(1), price: paise.nullable().default(null),
  sizes: z.array(z.object({ size: text(40).min(1), stock: z.number().int().min(0).max(1_000_000).default(0), sku: text(80).optional() })).min(1).max(30) });
const slugify = x => String(x).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const stockBody = z.object({ variantId: z.number().int().positive(), type: z.enum(['restock', 'return', 'loss', 'reconcile']), qty: z.number().int().min(0).max(1_000_000), note: text(100).optional() })
  .refine(b => b.type === 'reconcile' || b.qty >= 1, { message: 'Enter a quantity of at least 1', path: ['qty'] });
const advanceBody = z.object({
  items: z.array(item).min(1).max(100), customerDob: date.optional(),
  customerName: text(120).default(''), customerPhone: text(20).regex(/^[0-9+\-\s]*$/, 'Phone may only contain digits').default(''), customerAddress: text(300).default(''),
  isGst: z.boolean().default(false), gstRate: z.number().int().min(0).max(28).optional(), gstInclusive: z.boolean().default(false), couponCode: text(40).optional(),
  discountType: z.enum(['percent', 'fixed']).default('fixed'), discountValue: paise.default(0), deliveryFee: paise.default(0),
  deposit: paise, depositMode: z.enum(['cash', 'upi', 'card', 'split']).default('cash'), depositSplit: z.object({ cash: paise.default(0), upi: paise.default(0), card: paise.default(0) }).optional(), deliveryDate: date.nullable().optional(), notes: text(500).optional(),
});
const id = z.coerce.number().int().positive();

const SETTINGS_DEFAULT = settingsBody.parse({});
const DEFAULT_BDAY = { offers: [{ id: 'o1', text: '10% off on your next purchase' }], selected: 'o1',
  message: 'Hi {name}! 🎂 Happy Birthday!\n\nHere\'s a special treat from {shop}:\n🎁 {offer}\n\nVisit us in store or call {phone}.\nFollow us on Instagram @{instagram}\n\n– {shop}' };
const bdayBody = z.object({ offers: z.array(z.object({ id: text(20).min(1), text: text(120).min(1) })).max(20), selected: text(20).default(''), message: text(1000).min(1) });
const DEFAULT_EXPENSE_CATEGORIES = ['Electricity', 'Marketing', 'Miscellaneous', 'Packing', 'Rent', 'Repairs & Maintenance', 'Salaries', 'Stationery', 'Tea & Snacks', 'Transport'];

// Mahana POS API. Roles are enforced here on the server (and re-read from the database on every request by auth.role):
// owner/admin/cashier may bill and look things up; only owner/admin may void bills, view reports and manage coupons, settings,
// customers' edits, expenses, products and the wholesale catalogue; inventory staff may also adjust stock.
export default function pos({ db, auth }) {
  const r = Router();
  const biller = auth.role('owner', 'admin', 'cashier');
  const manager = auth.role('owner', 'admin');
  const stockers = auth.role('owner', 'admin', 'inventory');

  r.get('/pos/shop', biller, wrap(async (_req, res) => res.json(await shopInfo(db))));
  r.get('/pos/settings', manager, wrap(async (_req, res) => res.json({ ...SETTINGS_DEFAULT, ...(await getSetting(db, 'invoice', {})) })));
  r.put('/pos/settings', manager, wrap(async (req, res) => {
    const v = settingsBody.parse(req.body);
    await putSetting(db, 'invoice', v); await audit(db, req.user.id, 'pos.settings', 'pos_settings', 'invoice');
    res.json(v);
  }));

  // ---- retail catalogue (billing search) ----
  r.get('/pos/catalog', biller, wrap(async (req, res) => {
    const { q, limit } = z.object({ q: text(80).default(''), limit: z.coerce.number().int().min(1).max(300).default(40) }).parse(req.query);
    res.json(await searchVariants(db, q, limit));
  }));

  // ---- sales ----
  r.post('/pos/sales', biller, wrap(async (req, res) => {
    const sale = await createSale(db, req.user, saleBody.parse(req.body));
    res.status(sale.duplicate ? 200 : 201).json(sale);
  }));
  r.get('/pos/sales', biller, wrap(async (req, res) => {
    const f = z.object({ q: text(80).default(''), name: text(80).default(''), phone: text(20).default(''), source: z.enum(['all', 'offline', 'online']).default('all'), from: date.optional(), to: date.optional(), channel, gst: gstFilter, payment: z.enum(['all', 'cash', 'upi', 'card', 'split']).default('all') }).parse(req.query);
    // Cashiers only see today's bills; owner/admin can search the full history.
    await syncWebOrders(db).catch(() => {});
    if (req.user.role === 'cashier') f.from = f.to = today();
    res.json(await listSales(db, f));
  }));
  r.get('/pos/sales/:invoice', biller, wrap(async (req, res) => {
    const sale = await getSale(db, req.params.invoice);
    if (!sale) throw new HttpError(404, 'Invoice not found');
    res.json(sale);
  }));
  // Return invoice (credit note): items brought back against a completed bill. Owner/admin only; stock goes back and the refund is recorded.
  // Measurements page: bills with stitching lines, their measurements and the work status.
  r.get('/pos/measurements', biller, wrap(async (req, res) => {
    const f = z.object({ q: text(80).default(''), name: text(80).default(''), phone: text(20).default(''), status: z.enum(['all', 'pending', 'completed', 'cancelled']).default('all'), from: date.optional(), to: date.optional() }).parse(req.query);
    res.json(await listMeasurementBills(db, f));
  }));
  // Delete the measurements of one bill or open advance order (the bill / order stays). Owner / admin only.
  r.delete('/pos/measurements/:kind/:ref', manager, wrap(async (req, res) => {
    const kind = z.enum(['bill', 'advance']).parse(req.params.kind);
    res.json(await deleteMeasurements(db, req.user, kind, String(req.params.ref).slice(0, 40)));
  }));
  // Stitching pages: orders (bills with stitching lines + open advance orders) and the dashboard / reports overview.
  r.get('/pos/stitching/orders', biller, wrap(async (req, res) => {
    const f = z.object({ q: text(80).default(''), name: text(80).default(''), phone: text(20).default(''), status: z.enum(['all', 'pending', 'completed', 'cancelled']).default('all'), from: date.optional(), to: date.optional(),
      due: z.enum(['all', 'overdue', 'today', 'week', 'none']).default('all'), dueFrom: date.optional(), dueTo: date.optional(), kind: z.enum(['all', 'bill', 'advance']).default('all'), garment: text(60).default(''), gst: z.enum(['all', 'gst', 'nongst']).default('all'), sort: z.enum(['new', 'old', 'due']).default('new') }).parse(req.query);
    res.json(await stitchingOrders(db, f));
  }));
  r.patch('/pos/stitching/due', biller, wrap(async (req, res) => {
    const d = z.object({ kind: z.enum(['bill', 'advance']), ref: text(40).min(1), due: date }).parse(req.body);
    res.json(await setDueDate(db, req.user, d));
  }));
  // Measurement options (Measurements → Options): the exact lists offered in the measurement window. null = the built-in lists.
  const optList = z.array(text(60).min(1)).max(80);
  const optBody = z.object({ neck: optList, sleeve_type: optList, sleeve_length: optList });
  r.get('/pos/measure-options', biller, wrap(async (_req, res) => res.json(await getSetting(db, 'measure_options', null))));
  r.put('/pos/measure-options', biller, wrap(async (req, res) => {
    const v = optBody.parse(req.body);
    const clean = l => { const m = new Map(); for (const x of l) { const t = x.trim(); if (t && !m.has(t.toLowerCase())) m.set(t.toLowerCase(), t) } return [...m.values()] };
    const out = { neck: clean(v.neck), sleeve_type: clean(v.sleeve_type), sleeve_length: clean(v.sleeve_length) };
    await putSetting(db, 'measure_options', out); await audit(db, req.user.id, 'pos.measure_options', 'pos_settings', 'measure_options', { neck: out.neck.length });
    res.json(out);
  }));
  // Alert settings (POS Settings → Alerts): the stitching due-date alert.
  const ALERTS = { stitchDue: true, daysBefore: 2, popup: true, banner: true };
  const loadAlerts = async () => ({ ...ALERTS, ...(await getSetting(db, 'alerts', {})) });
  r.get('/pos/alert-settings', biller, wrap(async (_req, res) => res.json(await loadAlerts())));
  r.put('/pos/alert-settings', manager, wrap(async (req, res) => {
    const v = z.object({ stitchDue: z.boolean(), daysBefore: z.number().int().min(0).max(30), popup: z.boolean(), banner: z.boolean() }).parse(req.body);
    await putSetting(db, 'alerts', v); await audit(db, req.user.id, 'pos.alert_settings', 'pos_settings', 'alerts', v); res.json(v);
  }));
  r.get('/pos/stitching/overview', biller, wrap(async (req, res) => {
    const f = z.object({ from: date.optional(), to: date.optional() }).parse(req.query);
    const out = await stitchingOverview(db, f), al = await loadAlerts();
    const lim = new Date(out.today + 'T00:00:00Z'); lim.setUTCDate(lim.getUTCDate() + al.daysBefore); const lead = lim.toISOString().slice(0, 10);
    out.alerts = { ...al, dueSoonCount: out.dueSoon.filter(o => o.due > out.today && o.due <= lead && o.status === 'pending').length };
    res.json(out);
  }));
  // Best Sellers shelf: flag / unflag one product (the shelf keeps the 10 newest flagged pieces).
  r.patch('/pos/products/:id/best-seller', manager, wrap(async (req, res) => {
    const { value } = z.object({ value: z.boolean() }).parse(req.body);
    const u = await db.query('UPDATE products SET best_seller = $2, updated_at = now() WHERE id = $1 RETURNING id', [id.parse(req.params.id), value]);
    if (!u.rows.length) throw new HttpError(404, 'Product not found');
    await capFlags(db); res.json({ ok: true });
  }));
  r.patch('/pos/sales/:invoice/tailoring', biller, wrap(async (req, res) => {
    const { status, kind } = z.object({ status: z.enum(['pending', 'completed', 'cancelled']), kind: z.enum(['bill', 'advance']).default('bill') }).parse(req.body);
    res.json(await setTailoring(db, req.user, String(req.params.invoice), status, kind));
  }));
  // Edit an issued bill (owner/admin): customer details, date, note, items (change / remove / add from inventory), GST, discount and delivery; stock and totals follow.
  r.patch('/pos/sales/:invoice', manager, wrap(async (req, res) => {
    const d = z.object({ customerName: text(120).optional(), customerPhone: text(20).optional(), customerAddress: text(300).optional(), billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), notes: text(300).optional(),
      items: z.array(z.object({ id: z.number().int(), quantity: z.number().int().min(0).max(9999), unitPrice: z.number().int().min(0).optional(), taxRate: z.number().int().min(0).max(28).optional() })).max(100).optional(),
      billing: z.object({ isGst: z.boolean().optional(), gstRate: z.number().int().min(0).max(28).nullable().optional(), gstInclusive: z.boolean().optional(), discountType: z.enum(['percent', 'fixed']).optional(), discountValue: z.number().int().min(0).optional(), deliveryFee: z.number().int().min(0).optional() }).optional(),
      addItems: z.array(z.object({ variantId: z.number().int().positive(), qty: z.number().int().min(1).max(999) })).max(50).optional(), // new lines from inventory
      payment: z.object({ mode: z.enum(['cash', 'upi', 'card', 'split']), split: z.object({ cash: z.number().int().min(0).nullable().optional(), upi: z.number().int().min(0).nullable().optional(), card: z.number().int().min(0).nullable().optional() }).optional() }).optional() }).parse(req.body);
    res.json(await editSale(db, req.user, req.params.invoice, d));
  }));
  r.post('/pos/sales/:invoice/returns', biller, wrap(async (req, res) => {
    const b = z.object({ items: z.array(z.object({ itemId: id, qty: z.number().int().min(1).max(10000), restock: z.boolean().default(true) })).min(1).max(100), reason: text(300).default(''), refundMode: z.enum(['cash', 'upi', 'card', 'split']).default('cash'), refundSplit: z.object({ cash: paise.default(0), upi: paise.default(0), card: paise.default(0) }).optional(), approval: z.object({ self: z.boolean().optional(), approved: z.boolean().optional(), adminPassword: z.string().max(200).optional(), email: text(200).optional(), password: z.string().max(200).optional() }).default({}) }).parse(req.body);
    res.status(201).json(await createReturn(db, req.user, String(req.params.invoice), b));
  }));
  r.get('/pos/returns/:no', biller, wrap(async (req, res) => { const x = await getReturn(db, String(req.params.no)); if (!x) throw new HttpError(404, 'Return not found'); res.json(x) }));
  r.post('/pos/sales/:invoice/void', manager, wrap(async (req, res) => {
    const { reason } = z.object({ reason: text(200).min(3, 'Give a reason') }).parse(req.body);
    res.json(await voidSale(db, req.user, req.params.invoice, reason));
  }));
  r.get('/pos/reports', manager, wrap(async (req, res) => {
    const { from, to, channel: ch, gst, source, payment } = z.object({ from: date, to: date, channel, gst: gstFilter, source: z.enum(['all', 'offline', 'online']).default('all'), payment: z.enum(['all', 'cash', 'upi', 'card', 'split']).default('all') }).parse(req.query);
    if (from > to) throw new HttpError(400, 'From date is after To date');
    await syncWebOrders(db).catch(() => {}); // website orders count as online bills
    res.json(await report(db, from, to, ch, gst, source, payment));
  }));

  // ---- advance orders (deposit now, bill on collection) ----
  r.post('/pos/advances', biller, wrap(async (req, res) => res.status(201).json(await createAdvance(db, req.user, advanceBody.parse(req.body)))));
  r.get('/pos/advances', biller, wrap(async (req, res) => res.json(await listAdvances(db, z.object({ status: z.enum(['all', 'pending', 'ready', 'completed', 'cancelled']).default('all'), q: text(80).default('') }).parse(req.query)))));
  r.get('/pos/advances/:code', biller, wrap(async (req, res) => {
    const a = await getAdvance(db, req.params.code);
    if (!a) throw new HttpError(404, 'Advance order not found');
    res.json(a);
  }));
  r.patch('/pos/advances/:code/delivery', biller, wrap(async (req, res) => {
    const { date: d } = z.object({ date: date.nullable() }).parse(req.body);
    res.json(await setAdvanceDelivery(db, req.user, req.params.code, d));
  }));
  r.patch('/pos/advances/:code/status', biller, wrap(async (req, res) => {
    const { status } = z.object({ status: z.enum(['pending', 'ready', 'cancelled']) }).parse(req.body);
    if (status === 'cancelled' && !['owner', 'admin'].includes(req.user.role)) throw new HttpError(403, 'Only an owner or admin can cancel an advance order');
    res.json(await setAdvanceStatus(db, req.user, req.params.code, status));
  }));
  r.post('/pos/advances/:code/finalize', biller, wrap(async (req, res) => {
    const d = z.object({ balanceMode: z.enum(['cash', 'upi', 'card', 'split']).default('cash'), balanceSplit: z.object({ cash: paise.default(0), upi: paise.default(0), card: paise.default(0) }).optional(), paymentRef: text(80).optional(), cashReceived: paise.optional() }).parse(req.body);
    res.json(await finalizeAdvance(db, req.user, req.params.code, d));
  }));

  // ---- coupons ----
  r.get('/pos/coupons', manager, wrap(async (_req, res) => res.json(await rows(db, `
    SELECT id, code, discount_type AS "discountType", discount_value AS "discountValue", min_order AS "minOrder", expires_on::text AS "expiresOn",
           usage_limit AS "usageLimit", used_count AS "usedCount", active, sent_only AS "sentOnly",
           (SELECT COUNT(*) FROM pos_coupon_sends x WHERE x.coupon_id = pos_coupons.id)::int AS "sentCount" FROM pos_coupons ORDER BY id DESC`))));
  // Spreadsheet export (CSV opens in Excel).
  r.get('/pos/coupons/export', manager, wrap(async (_req, res) => {
    const list = await rows(db, `SELECT code, discount_type, discount_value, min_order, expires_on::text AS expires, usage_limit, used_count, active, sent_only FROM pos_coupons ORDER BY id DESC`);
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['Code,Discount,Minimum order ($),Expires,Usage limit,Used,Status,Only sent customers',
      ...list.map(c => [c.code, c.discount_type === 'percent' ? `${c.discount_value}%` : (c.discount_value / 100).toFixed(2), (c.min_order / 100).toFixed(2), c.expires || 'No expiry', c.usage_limit ?? 'Unlimited', c.used_count, c.active ? 'Active' : 'Inactive', c.sent_only ? 'Yes' : 'No'].map(q).join(','))].join('\r\n');
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="coupons.csv"' }).send('\ufeff' + csv);
  }));
  // Customers a coupon can be sent to, and whether it was already sent to each.
  r.get('/pos/coupons/:id/recipients', manager, wrap(async (req, res) => {
    const c = await one(db, 'SELECT id FROM pos_coupons WHERE id = $1', [id.parse(req.params.id)]);
    if (!c) throw new HttpError(404, 'Coupon not found');
    res.json(await rows(db, `SELECT cu.id, cu.name, cu.phone, EXISTS (SELECT 1 FROM pos_coupon_sends s WHERE s.coupon_id = $1 AND s.phone = cu.phone) AS sent
      FROM pos_customers cu WHERE cu.phone <> '' ORDER BY cu.name`, [c.id]));
  }));
  // Record that a coupon was sent (or shared) to a customer. "Only for this customer" limits the coupon to the phones it was sent to.
  r.post('/pos/coupons/:id/sends', manager, wrap(async (req, res) => {
    const b = z.object({ phone: text(20).regex(/^[0-9+\-\s]+$/, 'Enter a valid phone number'), name: text(120).default(''), onlyThis: z.boolean().default(false) }).parse(req.body);
    const p = normPhone(b.phone); if (!p) throw new HttpError(400, 'Enter a valid phone number');
    const cid = id.parse(req.params.id);
    if (!(await one(db, 'SELECT 1 AS x FROM pos_coupons WHERE id = $1', [cid]))) throw new HttpError(404, 'Coupon not found');
    await db.query('INSERT INTO pos_coupon_sends (coupon_id, phone, name) VALUES ($1,$2,$3) ON CONFLICT (coupon_id, phone) DO UPDATE SET sent_at = now(), name = COALESCE(NULLIF(EXCLUDED.name, \'\'), pos_coupon_sends.name)', [cid, p, b.name]);
    if (b.onlyThis) await db.query('UPDATE pos_coupons SET sent_only = true WHERE id = $1', [cid]);
    await audit(db, req.user.id, 'pos.coupon.send', 'pos_coupon', cid, { phone: p });
    res.json({ ok: true });
  }));
  // Cashiers can validate a code at the till; the final check is repeated inside the sale transaction.
  r.get('/pos/coupons/check', biller, wrap(async (req, res) => {
    const q = z.object({ code: text(40).min(1), subtotal: z.coerce.number().int().min(0), phone: text(20).default('') }).parse(req.query);
    const c = await one(db, 'SELECT * FROM pos_coupons WHERE upper(code) = upper($1)', [q.code]);
    const problem = couponProblem(c, q.subtotal) ?? await couponAccessProblem(db, c, q.phone);
    if (problem) throw new HttpError(400, problem, 'bad_coupon');
    res.json({ code: c.code, discountType: c.discount_type, discountValue: c.discount_value });
  }));
  r.post('/pos/coupons', manager, wrap(async (req, res) => {
    const c = couponBody.parse(req.body);
    const row = await one(db, `INSERT INTO pos_coupons (code, discount_type, discount_value, min_order, expires_on, usage_limit, sent_only) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [c.code, c.discountType, c.discountValue, c.minOrder, c.expiresOn, c.usageLimit, c.sentOnly]).catch(e => { if (e.code === '23505') throw new HttpError(409, 'That coupon code already exists'); throw e });
    await audit(db, req.user.id, 'pos.coupon.create', 'pos_coupon', row.id, { code: c.code });
    res.status(201).json({ id: row.id });
  }));
  r.patch('/pos/coupons/:id', manager, wrap(async (req, res) => {
    const cid = id.parse(req.params.id);
    if ('discountType' in req.body) { // full edit (the code itself never changes)
      const c = couponBody.parse({ ...req.body, code: req.body.code ?? 'KEEP-IT' });
      const u = await db.query('UPDATE pos_coupons SET discount_type = $2, discount_value = $3, min_order = $4, expires_on = $5, usage_limit = $6, sent_only = $7 WHERE id = $1 RETURNING id',
        [cid, c.discountType, c.discountValue, c.minOrder, c.expiresOn, c.usageLimit, c.sentOnly]);
      if (!u.rows.length) throw new HttpError(404, 'Coupon not found');
      return res.json({ ok: true });
    }
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    const u = await db.query('UPDATE pos_coupons SET active = $2 WHERE id = $1 RETURNING id', [cid, active]);
    if (!u.rows.length) throw new HttpError(404, 'Coupon not found');
    res.json({ ok: true });
  }));
  r.delete('/pos/coupons/:id', manager, wrap(async (req, res) => {
    const d = await db.query('DELETE FROM pos_coupons WHERE id = $1 RETURNING code', [id.parse(req.params.id)]);
    if (!d.rows.length) throw new HttpError(404, 'Coupon not found');
    await audit(db, req.user.id, 'pos.coupon.delete', 'pos_coupon', req.params.id, { code: d.rows[0].code });
    res.json({ ok: true });
  }));

  // ---- customers (name, mobile, date of birth) ----
  r.get('/pos/customers', biller, wrap(async (req, res) => res.json(await listCustomers(db, z.object({ q: text(80).default('') }).parse(req.query).q))));
  r.get('/pos/customers/lookup', biller, wrap(async (req, res) => {
    const { phone } = z.object({ phone: text(20) }).parse(req.query);
    const p = normPhone(phone);
    res.json(p ? (await one(db, `SELECT c.id, c.name, c.phone, c.dob::text AS dob, COALESCE((SELECT s.customer_address FROM pos_sales s WHERE ${PHONE_SQL('s.customer_phone')} = c.phone AND s.customer_address <> '' ORDER BY s.id DESC LIMIT 1), '') AS address FROM pos_customers c WHERE c.phone = $1`, [p])) : null);
  }));
  // Quick flag switch used by the Trending page: add / remove a product from New Arrivals or Best Sellers (each keeps the 10 newest).
  r.put('/pos/products/:id/flags', manager, wrap(async (req, res) => {
    const d = z.object({ newArrival: z.boolean().optional(), bestSeller: z.boolean().optional() }).parse(req.body);
    await db.query('UPDATE products SET new_arrival = COALESCE($2, new_arrival), best_seller = COALESCE($3, best_seller), updated_at = now() WHERE id = $1', [id.parse(req.params.id), d.newArrival ?? null, d.bestSeller ?? null]);
    await capFlags(db); res.json({ ok: true });
  }));
  // "Complete the look": up to 4 suggested products per product, in order.
  r.get('/pos/products/:id/suggested', manager, wrap(async (req, res) => res.json(await rows(db, `SELECT p.id, p.slug, p.name, p.status, (SELECT image_url FROM product_images WHERE product_id = p.id ORDER BY display_order, id LIMIT 1) AS image, (SELECT c.name FROM categories c WHERE c.id = p.category_id) AS category
      FROM product_suggestions ps JOIN products p ON p.id = ps.suggested_id WHERE ps.product_id = $1 ORDER BY ps.position`, [id.parse(req.params.id)]))));
  r.put('/pos/products/:id/suggested', manager, wrap(async (req, res) => {
    const pid = id.parse(req.params.id), { slugs } = z.object({ slugs: z.array(z.string().max(160)).max(4) }).parse(req.body);
    await db.tx(async t => {
      await t.query('DELETE FROM product_suggestions WHERE product_id = $1', [pid]);
      for (const [i, s] of slugs.entries()) await t.query('INSERT INTO product_suggestions (product_id, suggested_id, position) SELECT $1, id, $3 FROM products WHERE slug = $2 AND id <> $1 ON CONFLICT DO NOTHING', [pid, s, i]);
    });
    res.json({ ok: true });
  }));
  // Delivery rules: distance bands from the shop's postal code, free-delivery threshold, optional cheaper tiers for bigger orders.
  // Stitching designs: extra front / back neck designs the owner adds (name + optional picture); they appear next to the built-in ones when measurements are taken.
  const designList = z.array(z.object({ id: text(40).min(1), name: text(40).min(1), image: text(500).nullable().default(null) })).max(60).default([]);
  r.get('/pos/stitch-designs', biller, wrap(async (_req, res) => { const v = await getSetting(db, 'stitch_designs', {}); res.json({ front: v.front || [], back: v.back || [], sleeveTypes: v.sleeveTypes || [], sleeveLengths: v.sleeveLengths || [] }) }));
  r.put('/pos/stitch-designs', manager, wrap(async (req, res) => {
    const opt = z.array(text(30).min(1)).max(30).default([]);
    const v = z.object({ front: designList, back: designList, sleeveTypes: opt, sleeveLengths: opt }).parse(req.body);
    await putSetting(db, 'stitch_designs', v); await audit(db, req.user.id, 'pos.stitch_designs', 'pos_settings', 'stitch_designs'); res.json(v);
  }));
  r.get('/pos/delivery-rules', manager, wrap(async (_req, res) => res.json(await loadRules(db))));
  r.put('/pos/delivery-rules', manager, wrap(async (req, res) => {
    const tier = z.object({ minGrams: z.number().int().min(0).max(1_000_000), maxGrams: z.number().int().min(1).max(1_000_000).nullable(), fee: paise });
    const region = z.object({ id: text(40).min(1), name: text(60).min(1), active: z.boolean().default(true), tiers: z.array(tier).min(1).max(12) });
    const v = z.object({ enabled: z.boolean(), note: text(300).default(''), landingText: text(500).default(''), productLines: z.array(text(300).min(1)).max(20).default([]),
      freeOver: paise, defaultWeightGrams: z.number().int().min(0).max(100_000).default(500), regions: z.array(region).min(1).max(20) }).parse(req.body);
    for (const r of v.regions) for (const t of r.tiers) if (t.maxGrams != null && t.maxGrams <= t.minGrams) throw new HttpError(400, `${r.name}: a tier's "up to" weight must be above its "from" weight`);
    if (new Set(v.regions.map(r => r.id)).size !== v.regions.length) throw new HttpError(400, 'Each delivery region needs its own id');
    await putSetting(db, 'delivery_rules', v); await audit(db, req.user.id, 'pos.delivery_rules', 'pos_settings', 'delivery_rules'); res.json(v);
  }));
  // Everything one customer has done: bills, advance orders and stitching lines, newest first.
  r.get('/pos/customers/:id/history', biller, wrap(async (req, res) => {
    const c = await one(db, 'SELECT id, name, phone, dob::text AS dob, notes FROM pos_customers WHERE id = $1', [id.parse(req.params.id)]);
    if (!c) throw new HttpError(404, 'Customer not found');
    const sales = await rows(db, `SELECT s.invoice_no AS "invoiceNo", s.total_amount AS total, s.payment_mode AS "paymentMode", s.status, s.is_gst AS "isGst", s.created_at AS "createdAt", s.bill_date::text AS "billDate", s.share_token AS "shareToken", s.customer_address AS address,
        (SELECT COALESCE(string_agg(i.name_snapshot || ' ×' || i.quantity, ', '), '') FROM pos_sale_items i WHERE i.sale_id = s.id) AS items,
        EXISTS (SELECT 1 FROM pos_sale_items i WHERE i.sale_id = s.id AND i.variant_snapshot ? 'measure') AS stitching
      FROM pos_sales s WHERE ${PHONE_SQL('s.customer_phone')} = $1 ORDER BY s.id DESC LIMIT 500`, [c.phone]);
    const advances = await rows(db, `SELECT a.code, a.status, a.total_amount AS total, a.deposit, a.delivery_date::text AS "deliveryDate", a.finalized_invoice AS "invoiceNo", a.created_at AS "createdAt"
      FROM pos_advances a WHERE ${PHONE_SQL('a.customer_phone')} = $1 ORDER BY a.id DESC LIMIT 200`, [c.phone]);
    const done = sales.filter(x => x.status === 'completed');
    res.json({ customer: c, invoices: sales, stitching: sales.filter(x => x.stitching), address: sales.find(x => x.address)?.address || '', sales, advances, totals: { advances: advances.length, bills: done.length, spent: done.reduce((t, x) => t + x.total, 0), stitching: done.filter(x => x.stitching).length, openAdvances: advances.filter(a => ['pending', 'ready'].includes(a.status)).length } });
  }));
  const dupCustomer = e => { if (e.code === '23505') throw new HttpError(409, 'A customer with that mobile number already exists'); throw e };
  r.post('/pos/customers', biller, wrap(async (req, res) => {
    const c = customerBody.parse(req.body); const p = normPhone(c.phone);
    if (!p) throw new HttpError(400, 'Enter a valid mobile number');
    const row = await one(db, 'INSERT INTO pos_customers (name, phone, dob, notes) VALUES ($1,$2,$3,$4) RETURNING id', [c.name, p, c.dob, c.notes]).catch(dupCustomer);
    res.status(201).json({ id: row.id });
  }));
  r.patch('/pos/customers/:id', manager, wrap(async (req, res) => {
    const c = customerBody.parse(req.body); const p = normPhone(c.phone);
    if (!p) throw new HttpError(400, 'Enter a valid mobile number');
    const row = await one(db, 'UPDATE pos_customers SET name = $2, phone = $3, dob = $4, notes = $5, updated_at = now() WHERE id = $1 RETURNING id', [id.parse(req.params.id), c.name, p, c.dob, c.notes]).catch(dupCustomer);
    if (!row) throw new HttpError(404, 'Customer not found');
    res.json({ ok: true });
  }));
  r.delete('/pos/customers/:id', manager, wrap(async (req, res) => {
    const d = await db.query('DELETE FROM pos_customers WHERE id = $1 RETURNING id', [id.parse(req.params.id)]);
    if (!d.rows.length) throw new HttpError(404, 'Customer not found');
    res.json({ ok: true });
  }));

  r.get('/pos/birthday-offer', manager, wrap(async (_req, res) => res.json({ ...DEFAULT_BDAY, ...(await getSetting(db, 'birthday_offer', {})) })));
  r.put('/pos/birthday-offer', manager, wrap(async (req, res) => {
    const v = bdayBody.parse(req.body); if (v.selected && !v.offers.some(o => o.id === v.selected)) v.selected = v.offers[0]?.id ?? '';
    await putSetting(db, 'birthday_offer', v); await audit(db, req.user.id, 'pos.birthday_offer', 'pos_settings', 'birthday_offer'); res.json(v);
  }));
  r.get('/pos/birthdays', manager, wrap(async (req, res) => {
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(366).default(30) }).parse(req.query);
    res.json(await birthdays(db, days));
  }));

  r.get('/pos/stock/movements', stockers, wrap(async (req, res) => {
    const f = z.object({ from: date.default(() => today()), to: date.default(() => today()), q: text(80).default(''), type: z.enum(['all', 'opening', 'intake', 'sale', 'online', 'restock', 'loss', 'count', 'manual']).default('all') }).parse(req.query);
    res.json(await stockMovements(db, f));
  }));

  // ---- inventory: products with variants, stock adjustments (new products use the existing POST /admin/products) ----
  r.get('/pos/categories', biller, wrap(async (_req, res) => res.json(await rows(db, 'SELECT id, name, slug FROM categories WHERE active ORDER BY display_order, name'))));
  r.get('/pos/products', biller, wrap(async (req, res) => res.json(await listProducts(db, z.object({ q: text(80).default('') }).parse(req.query).q))));
  r.get('/pos/products/:id', biller, wrap(async (req, res) => {
    const p = (await listProducts(db, '', id.parse(req.params.id)))[0];
    if (!p) throw new HttpError(404, 'Product not found');
    res.json(p);
  }));
  r.patch('/pos/products/:id', manager, wrap(async (req, res) => {
    const d = productPatch.parse(req.body);
    const cat = d.categorySlug ? await one(db, 'SELECT id FROM categories WHERE slug = $1', [d.categorySlug]) : null;
    if (d.categorySlug && !cat) throw new HttpError(400, 'Unknown category');
    const u = await db.query('UPDATE products SET name = $2, base_price = $3, tax_rate = $4, category_id = $5, status = $6, updated_at = now() WHERE id = $1 RETURNING id', [id.parse(req.params.id), d.name, d.price, d.taxRate, cat?.id ?? null, d.status]);
    if (!u.rows.length) throw new HttpError(404, 'Product not found');
    if (d.weightGrams !== undefined && await hasWeightColumns(db)) await db.query('UPDATE products SET weight_grams = $2 WHERE id = $1', [id.parse(req.params.id), d.weightGrams]);
    if (d.costPrice !== undefined) {
      if (await hasCostColumns(db)) await db.query('UPDATE products SET cost_price = $2 WHERE id = $1', [id.parse(req.params.id), d.costPrice]);
      else if (d.costPrice > 0) throw new HttpError(409, 'Cost prices need a one-time database update first (migration 019).', 'cost_not_ready');
    }
    const pid = id.parse(req.params.id);
    if (d.lowAlert !== undefined) await db.query('UPDATE products SET low_stock_alert = $2 WHERE id = $1', [pid, d.lowAlert]);
    if (d.newArrival !== undefined || d.bestSeller !== undefined) { await db.query('UPDATE products SET new_arrival = COALESCE($2, new_arrival), best_seller = COALESCE($3, best_seller), updated_at = now() WHERE id = $1', [pid, d.newArrival ?? null, d.bestSeller ?? null]); await capFlags(db) }
    if (d.description !== undefined || d.material !== undefined || d.featured !== undefined)
      await db.query(`UPDATE products SET description = COALESCE($2, description), material = CASE WHEN $3::text IS NULL THEN material ELSE NULLIF($3, '') END, featured = COALESCE($4, featured) WHERE id = $1`,
        [pid, d.description ?? null, d.material ?? null, d.featured ?? null]);
    // Collections this piece belongs to: added at the end of a new collection, kept in place in ones it was already in.
    if (d.collections) await db.tx(async t => {
      const ids = (await rows(t, 'SELECT id FROM collections WHERE slug = ANY($1)', [d.collections])).map(r => r.id);
      await t.query('DELETE FROM collection_products WHERE product_id = $1 AND NOT (collection_id = ANY($2::int[]))', [pid, ids]);
      for (const c of ids) await t.query(`INSERT INTO collection_products (collection_id, product_id, display_order)
        SELECT $1, $2, COALESCE(MAX(display_order), -1) + 1 FROM collection_products WHERE collection_id = $1 ON CONFLICT (collection_id, product_id) DO NOTHING`, [c, pid]);
    });
    await audit(db, req.user.id, 'pos.product.edit', 'product', req.params.id, { name: d.name });
    res.json({ ok: true });
  }));
  // One size / colour row: rename it, change its SKU or its own price (null = the product price), hide or show it.
  r.patch('/pos/products/:id/variants/:vid', manager, wrap(async (req, res) => {
    const d = variantPatch.parse(req.body); const pid = id.parse(req.params.id), vid = id.parse(req.params.vid);
    const u = await db.query(`UPDATE product_variants SET size = COALESCE($3, size), color = COALESCE($4, color), sku = COALESCE($5, sku),
        price_override = CASE WHEN $6 THEN $7::int ELSE price_override END, active = COALESCE($8, active) WHERE id = $2 AND product_id = $1 RETURNING id`,
      [pid, vid, d.size ?? null, d.color ?? null, d.sku ?? null, d.price !== undefined, d.price ?? null, d.active ?? null])
      .catch(e => { if (e.code === '23505') throw new HttpError(409, 'That SKU or size/colour already exists for this product'); throw e });
    if (d.weight !== undefined && u.rows?.length !== 0 && await hasWeightColumns(db)) await db.query('UPDATE product_variants SET weight_grams = $3 WHERE id = $2 AND product_id = $1', [pid, vid, d.weight]);
    if (d.lowAlert !== undefined && u.rows?.length !== 0) await db.query('UPDATE product_variants SET low_stock_alert = $3 WHERE id = $2 AND product_id = $1', [pid, vid, d.lowAlert]);
    if (d.cost !== undefined && u.rows?.length !== 0 && await hasVariantCost(db)) await db.query('UPDATE product_variants SET cost_override = $3 WHERE id = $2 AND product_id = $1', [pid, vid, d.cost]);
    if (!u.rows.length) throw new HttpError(404, 'Size not found');
    await audit(db, req.user.id, 'pos.variant.edit', 'product', pid, { variant: vid, ...d });
    res.json({ ok: true });
  }));
  r.delete('/pos/products/:id/variants/:vid', manager, wrap(async (req, res) => {
    const pid = id.parse(req.params.id), vid = id.parse(req.params.vid);
    const n = await one(db, 'SELECT COUNT(*)::int AS n FROM product_variants WHERE product_id = $1', [pid]);
    if (n.n <= 1) throw new HttpError(400, 'A product needs at least one size. Add another before removing this one.', 'last_variant');
    const d = await db.query('DELETE FROM product_variants WHERE id = $2 AND product_id = $1 RETURNING sku', [pid, vid]);
    if (!d.rows.length) throw new HttpError(404, 'Size not found');
    await audit(db, req.user.id, 'pos.variant.delete', 'product', pid, { sku: d.rows[0].sku });
    res.json({ ok: true });
  }));
  r.post('/pos/products/:id/variants', manager, wrap(async (req, res) => {
    const v = variantBody.parse(req.body); const pid = id.parse(req.params.id);
    const out = await db.tx(async t => {
      if (!(await one(t, 'SELECT 1 AS x FROM products WHERE id = $1', [pid]))) throw new HttpError(404, 'Product not found');
      const row = await one(t, 'INSERT INTO product_variants (product_id, sku, size, color, stock_quantity) VALUES ($1,$2,$3,$4,$5) RETURNING id', [pid, v.sku, v.size, v.color, v.stock]);
      if (v.lowAlert != null) await t.query('UPDATE product_variants SET low_stock_alert = $2 WHERE id = $1', [row.id, v.lowAlert]);
      if (v.stock) await t.query('INSERT INTO inventory_movements (variant_id, quantity_change, reason) VALUES ($1,$2,$3)', [row.id, v.stock, 'initial_stock']);
      await audit(t, req.user.id, 'pos.variant.add', 'product', pid, { sku: v.sku });
      return row;
    }).catch(e => { if (e.code === '23505') throw new HttpError(409, 'That SKU or size/colour already exists for this product'); throw e });
    res.status(201).json(out);
  }));
  // A colour option = one new variant per size, all in one transaction, optionally with its own price.
  r.post('/pos/products/:id/colours', manager, wrap(async (req, res) => {
    const d = colourBody.parse(req.body); const pid = id.parse(req.params.id);
    if (new Set(d.sizes.map(x => x.size.toLowerCase())).size !== d.sizes.length) throw new HttpError(400, 'Each size can only be listed once');
    const out = await db.tx(async t => {
      const p = await one(t, 'SELECT slug FROM products WHERE id = $1', [pid]);
      if (!p) throw new HttpError(404, 'Product not found');
      if (await one(t, 'SELECT 1 AS x FROM product_variants WHERE product_id = $1 AND lower(color) = lower($2)', [pid, d.color])) throw new HttpError(409, 'That colour already exists on this product');
      for (const s of d.sizes) {
        const sku = (s.sku || `${p.slug}-${slugify(d.color)}-${slugify(s.size)}`).toUpperCase();
        const v = await one(t, 'INSERT INTO product_variants (product_id, sku, size, color, price_override, stock_quantity) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [pid, sku, s.size, d.color, d.price, s.stock]);
        if (s.stock) await t.query('INSERT INTO inventory_movements (variant_id, quantity_change, reason) VALUES ($1,$2,$3)', [v.id, s.stock, 'initial_stock']);
      }
      await audit(t, req.user.id, 'pos.colour.add', 'product', pid, { color: d.color, sizes: d.sizes.length });
      return { created: d.sizes.length };
    }).catch(e => { if (e.code === '23505') throw new HttpError(409, 'A SKU for that colour / size already exists'); throw e });
    res.status(201).json(out);
  }));
  r.delete('/pos/products/:id/colours', manager, wrap(async (req, res) => {
    const { color } = z.object({ color: text(40).min(1) }).parse(req.query); const pid = id.parse(req.params.id);
    await db.tx(async t => {
      const all = await rows(t, 'SELECT id, color FROM product_variants WHERE product_id = $1', [pid]);
      const mine = all.filter(v => v.color.toLowerCase() === color.toLowerCase());
      if (!mine.length) throw new HttpError(404, 'Colour not found');
      if (mine.length === all.length) throw new HttpError(400, 'A product needs at least one colour — add another before removing this one', 'last_colour');
      await t.query('DELETE FROM product_variants WHERE product_id = $1 AND lower(color) = lower($2)', [pid, color]);
      await t.query('UPDATE product_images SET color = NULL WHERE product_id = $1 AND lower(color) = lower($2)', [pid, color]);
      await audit(t, req.user.id, 'pos.colour.remove', 'product', pid, { color });
    });
    res.json({ ok: true });
  }));
  r.post('/pos/stock', stockers, wrap(async (req, res) => res.json(await adjustStock(db, req.user, stockBody.parse(req.body)))));

  // ---- expenses (money out, subtracted in analytics) ----
  // Which expenses analytics subtracts: payment modes switched on, and expenses not marked "do not subtract".
  const setSkip = async (expId, skip) => { const d = await expenseDeduct(db); const set = new Set(d.skip); skip ? set.add(Number(expId)) : set.delete(Number(expId)); await putSetting(db, 'expense_deduct', { ...d, skip: [...set] }) };
  r.get('/pos/expense-deduct', manager, wrap(async (_req, res) => res.json(await expenseDeduct(db))));
  r.put('/pos/expense-deduct', manager, wrap(async (req, res) => {
    const { modes } = z.object({ modes: z.object({ cash: z.boolean(), upi: z.boolean(), card: z.boolean() }) }).parse(req.body);
    const d = await expenseDeduct(db); await putSetting(db, 'expense_deduct', { ...d, modes });
    await audit(db, req.user.id, 'pos.expense_deduct', 'pos_settings', 'expense_deduct', { modes }); res.json(await expenseDeduct(db));
  }));
  // What is left in cash / PayNow / card, for the "not enough in cash" note on the expense form. Takings, so analytics access is needed.
  r.get('/pos/mode-balances', manager, wrap(async (_req, res) => res.json(await modeBalances(db))));
  r.get('/pos/expenses', manager, wrap(async (req, res) => {
    const { from, to } = z.object({ from: date, to: date }).parse(req.query);
    res.json(await listExpenses(db, from, to));
  }));
  r.post('/pos/expenses', manager, wrap(async (req, res) => {
    const e = expenseBody.parse(req.body);
    if (e.date && e.date > today()) throw new HttpError(400, 'Expense date cannot be in the future');
    const row = await one(db, 'INSERT INTO pos_expenses (title, category, amount, payment_mode, notes, expense_date, created_by) VALUES ($1,$2,$3,$4,$5,COALESCE($6::date, (now() AT TIME ZONE \'Asia/Singapore\')::date),$7) RETURNING id',
      [e.title, e.category, e.amount, e.paymentMode, e.notes, e.date ?? null, req.user.id]);
    if (e.subtract === false) await setSkip(row.id, true);
    await audit(db, req.user.id, 'pos.expense.create', 'pos_expense', row.id, { amount: e.amount });
    res.status(201).json({ id: row.id });
  }));
  // expense categories live in the POS settings (no database change needed). Existing expenses keep the name they were saved with.
  const catName = z.object({ name: text(60).min(1) });
  const loadCats = async () => { const c = await getSetting(db, 'expense_categories', null); return Array.isArray(c) ? c : DEFAULT_EXPENSE_CATEGORIES };
  r.get('/pos/expense-categories', manager, wrap(async (_req, res) => res.json(await loadCats())));
  r.post('/pos/expense-categories', manager, wrap(async (req, res) => {
    const { name } = catName.parse(req.body); const cats = await loadCats();
    if (cats.some(c => c.toLowerCase() === name.toLowerCase())) throw new HttpError(409, 'That category already exists');
    if (cats.length >= 60) throw new HttpError(400, 'You can keep up to 60 categories');
    const next = [...cats, name].sort((a, b) => a.localeCompare(b)); await putSetting(db, 'expense_categories', next);
    await audit(db, req.user.id, 'pos.expense_category.add', 'pos_settings', name); res.status(201).json(next);
  }));
  r.delete('/pos/expense-categories', manager, wrap(async (req, res) => {
    const { name } = catName.parse(req.query); const cats = await loadCats();
    if (!cats.includes(name)) throw new HttpError(404, 'Category not found');
    const next = cats.filter(c => c !== name); await putSetting(db, 'expense_categories', next);
    await audit(db, req.user.id, 'pos.expense_category.remove', 'pos_settings', name); res.json(next);
  }));
  r.patch('/pos/expenses/:id', manager, wrap(async (req, res) => {
    const e = expenseBody.parse(req.body); const xid = id.parse(req.params.id);
    if (e.date && e.date > today()) throw new HttpError(400, 'Expense date cannot be in the future');
    const row = await one(db, 'UPDATE pos_expenses SET title = $2, category = $3, amount = $4, payment_mode = $5, notes = $6, expense_date = COALESCE($7::date, expense_date) WHERE id = $1 RETURNING id', [xid, e.title, e.category, e.amount, e.paymentMode, e.notes, e.date ?? null]);
    if (!row) throw new HttpError(404, 'Expense not found');
    if (e.subtract !== undefined) await setSkip(xid, !e.subtract);
    await audit(db, req.user.id, 'pos.expense.update', 'pos_expense', xid, { amount: e.amount });
    res.json({ id: xid });
  }));
  r.delete('/pos/expenses/:id', manager, wrap(async (req, res) => {
    const d = await db.query('DELETE FROM pos_expenses WHERE id = $1 RETURNING id', [id.parse(req.params.id)]);
    if (!d.rows.length) throw new HttpError(404, 'Expense not found');
    await audit(db, req.user.id, 'pos.expense.delete', 'pos_expense', req.params.id);
    res.json({ ok: true });
  }));

  // ---- wholesale catalogue ----
  r.get('/pos/ws/items', biller, wrap(async (req, res) => {
    const { q } = z.object({ q: text(80).default('') }).parse(req.query);
    const like = `%${q.replace(/[\\%_]/g, m => '\\' + m)}%`;
    res.json(await rows(db, `SELECT id, code, company, colour FROM pos_ws_items WHERE $1 = '' OR code ILIKE $2 OR company ILIKE $2 OR colour ILIKE $2 ORDER BY upper(code), id LIMIT 500`, [q.trim(), like]));
  }));
  const dup = e => { if (e.code === '23505') throw new HttpError(409, 'That code / company / colour already exists'); throw e };
  r.post('/pos/ws/items', manager, wrap(async (req, res) => {
    const d = wsItem.parse(req.body);
    res.status(201).json(await one(db, 'INSERT INTO pos_ws_items (code, company, colour) VALUES ($1,$2,$3) RETURNING id, code, company, colour', [d.code, d.company, d.colour]).catch(dup));
  }));
  r.patch('/pos/ws/items/:id', manager, wrap(async (req, res) => {
    const d = wsItem.parse(req.body);
    const row = await one(db, 'UPDATE pos_ws_items SET code = $2, company = $3, colour = $4 WHERE id = $1 RETURNING id, code, company, colour', [id.parse(req.params.id), d.code, d.company, d.colour]).catch(dup);
    if (!row) throw new HttpError(404, 'Item not found');
    res.json(row);
  }));
  r.delete('/pos/ws/items/:id', manager, wrap(async (req, res) => {
    const d = await db.query('DELETE FROM pos_ws_items WHERE id = $1 RETURNING id', [id.parse(req.params.id)]);
    if (!d.rows.length) throw new HttpError(404, 'Item not found');
    res.json({ ok: true });
  }));

  return r;
}
