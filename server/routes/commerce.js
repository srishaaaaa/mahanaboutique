import { Router } from 'express';
import express from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { one } from '../db/index.js';
import { HttpError, wrap } from '../lib/http.js';
import { resolveCart } from '../lib/cart.js';
import { loadRules, activeRegions } from '../lib/delivery.js';
import { syncWebOrders } from '../lib/webSales.js';
import { birthday, shareBirthday } from '../lib/customerBirthday.js';
import { readSetting } from './settings.js';
import { createPendingOrder, markPaid, ordersForUser, releaseOrder, releaseExpired } from '../lib/orders.js';

const address = z.object({
  name: z.string().trim().min(1).max(100), phone: z.string().trim().min(8).max(20),
  line1: z.string().trim().min(3).max(200), line2: z.string().trim().max(200).optional(),
  city: z.string().trim().max(80).default('Singapore').transform(v => v || 'Singapore'), state: z.string().trim().max(80).default(''), pin: z.string().regex(/^\d{6}$/, 'Postal code must be 6 digits'), regionId: z.string().trim().max(40).optional(),
});

// Where HitPay sends the customer back to: SITE_URL when set, else this request's own origin, else the dev client.
function returnUrl(cfg, req) {
  if (cfg.SITE_URL) return cfg.SITE_URL.replace(/\/$/, '');
  const origin = req.get('origin');
  if (origin && /^https?:\/\//.test(origin) && new URL(origin).host === req.get('host')) return origin;
  return cfg.CLIENT_ORIGIN.replace(/\/$/, '');
}

export function commerceRoutes(ctx) {
  const { db, cfg, auth, payments } = ctx;
  const r = Router();
  const limiter = rateLimit({ windowMs: 60_000, limit: cfg.NODE_ENV === 'test' ? 1000 : 20, standardHeaders: true, legacyHeaders: false });

  // Delivery copy the owner writes in the admin (landing page line, product-page lines, the shipping note) and the regions customers can pick.
  r.get('/delivery-info', wrap(async (_req, res) => {
    const rules = await loadRules(db);
    res.set('Cache-Control', 'public, max-age=60').json({ landingText: rules.landingText || '', productLines: rules.productLines || [], note: rules.note || '', freeOver: rules.freeOver || null, regions: activeRegions(rules).map(x => ({ id: x.id, name: x.name })) });
  }));

  // Builds the order from the SERVER cart. The browser never submits prices or totals.
  r.post('/checkout', limiter, auth.optional, wrap(async (req, res) => {
    const d = z.object({ email: z.string().trim().email().max(254), address, birthday: birthday.optional() }).parse(req.body);
    if ((await readSetting(db, 'flags'))?.ordersOff) throw new HttpError(503, 'We are not currently taking orders. Please check back soon.', 'orders_off');
    await releaseExpired(db).catch(() => {});
    const cart = await resolveCart(ctx, req, res);
    if (!cart) throw new HttpError(400, 'Your bag is empty', 'empty_cart');
    const order = await createPendingOrder(ctx, { cartId: cart.id, user: req.user, email: d.email, address: d.address });
    // optional date of birth: kept on the account and in the shop's customer list. It must never stop an order.
    if (d.birthday && req.user) {
      try {
        const previous = (await one(db, "SELECT to_char(birthday, 'YYYY-MM-DD') AS b FROM profiles WHERE id = $1", [req.user.id]))?.b ?? null;
        await db.query('UPDATE profiles SET birthday = $2, updated_at = now() WHERE id = $1', [req.user.id, d.birthday]);
        await shareBirthday(db, { userId: req.user.id, name: d.address.name, phone: d.address.phone, dob: d.birthday, previous });
      } catch (e) { console.error('birthday not saved', e.message) }
    }
    try {
      const po = await payments.createOrder({ amount: order.total_amount, currency: order.currency, receipt: order.order_number, email: d.email, returnUrl: returnUrl(cfg, req) });
      await db.query(`INSERT INTO payments (order_id, provider, provider_order_id, amount, currency) VALUES ($1,$2,$3,$4,$5)`,
        [order.id, payments.name, po.providerOrderId, order.total_amount, order.currency]);
      res.json({ orderNumber: order.order_number, total: order.total_amount, currency: order.currency, provider: payments.name, providerOrderId: po.providerOrderId, redirectUrl: po.redirectUrl, testMode: payments.testMode });
    } catch (e) {
      await releaseOrder(db, order.order_number, 'failed').catch(() => {}); // give the stock back immediately
      throw e;
    }
  }));

  // Client-side success is never trusted: the server confirms the payment with the provider itself.
  r.post('/payments/verify', limiter, auth.optional, wrap(async (req, res) => {
    const paid = await payments.confirm(req.body ?? {});
    if (!paid) return res.json({ ok: false, pending: true }); // e.g. a PayNow transfer still clearing: the webhook finishes it
    const result = await markPaid(db, { provider: payments.name, providerOrderId: paid.providerOrderId, providerPaymentId: paid.providerPaymentId });
    await syncWebOrders(db, { force: true }).catch(e => console.error('invoice for order failed', e.message)); // the paid order becomes an online bill with an invoice
    let invoice = null;
    if (result.status === 'paid') {
      invoice = await one(db, 'SELECT s.share_token AS "invoiceToken", s.invoice_no AS "invoiceNo" FROM pos_sales s JOIN orders o ON o.id = s.web_order_id WHERE o.order_number = $1', [result.orderNumber]).catch(() => null);
      const cart = await resolveCart(ctx, req, res);
      if (cart) await db.query('DELETE FROM cart_items WHERE cart_id = $1', [cart.id]);
    }
    res.json({ ok: result.status === 'paid', ...result, ...(invoice || {}) });
  }));

  r.get('/orders', auth.required, wrap(async (req, res) => {
    let list = await ordersForUser(db, req.user.id);
    // a paid order whose invoice step failed gets its invoice now, so "Download invoice" is always there
    if (list.some(o => o.payment_status === 'paid' && !o.invoiceToken)) {
      await syncWebOrders(db, { force: true }).catch(e => console.error('invoice for order failed', e.message));
      list = await ordersForUser(db, req.user.id);
    }
    res.json(list);
  }));
  r.get('/orders/:number', auth.required, wrap(async (req, res) => {
    const o = (await ordersForUser(db, req.user.id)).find(x => x.order_number === req.params.number);
    if (!o) throw new HttpError(404, 'Order not found'); // other customers' orders are indistinguishable from missing ones
    res.json(o);
  }));
  return r;
}

// Webhook gets the raw body so the signature can be verified exactly as the provider sent it.
export function webhookRoute({ db, payments }) {
  const r = Router();
  r.post('/payments/webhook', express.raw({ type: '*/*', limit: '1mb' }), wrap(async (req, res) => {
    const ev = payments.parseWebhook(req.body, req.get('hitpay-signature'));
    if (ev?.type === 'captured') { await markPaid(db, { provider: payments.name, providerOrderId: ev.providerOrderId, providerPaymentId: ev.providerPaymentId }); await syncWebOrders(db, { force: true }).catch(e => console.error('invoice for order failed', e.message)) }
    if (ev?.type === 'failed') {
      const o = await one(db, `SELECT o.order_number FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.provider = $1 AND p.provider_order_id = $2`, [payments.name, ev.providerOrderId]);
      if (o) await releaseOrder(db, o.order_number, 'failed');
    }
    res.json({ ok: true });
  }));
  return r;
}
