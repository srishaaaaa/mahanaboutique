import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../config.js';
import { createDb, migrate } from '../db/index.js';
import { seed } from '../db/seed.js';
import { createApp } from '../app.js';

const cfg = loadConfig({ NODE_ENV: 'test', JWT_SECRET: 'test-secret-test-secret-123456', PGLITE_DIR: 'memory', ADMIN_EMAIL: 'owner@test.dev', ADMIN_PASSWORD: 'OwnerPass123!' });
let db, server, base;
function client() {
  const jar = new Map();
  return async (method, path, body) => {
    const r = await fetch(base + path, { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dhanya', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, v] = kv.split('='); v ? jar.set(k, v) : jar.delete(k) }
    return { status: r.status, body: await r.json().catch(() => null) };
  };
}
before(async () => { db = await createDb(cfg); await migrate(db, () => {}); await seed(db, cfg, () => {}); server = createApp({ db, cfg, payments: {} }).listen(0); base = `http://localhost:${server.address().port}/api` });
after(async () => { server.close(); await db.close() });

const owner = async () => { const o = client(); await o('POST', '/auth/login', { email: 'owner@test.dev', password: 'OwnerPass123!' }); return o };

test('prices that include GST: the bill total is the sum of the prices, and the GST is taken out of them', async () => {
  const o = await owner();
  const s = (await o('POST', '/admin/pos/sales', { idempotencyKey: 'incl-key-00001', items: [{ name: 'Saree', price: 10900, qty: 2, taxRate: 9 }], isGst: true, gstInclusive: true, paymentMode: 'cash' })).body;
  assert.equal(s.total, 21800); assert.equal(s.tax, 1800); assert.equal(s.subtotal, 20000); assert.equal(s.taxInclusive, true); assert.equal(s.items[0].unitPrice, 10000);
});

test('split refund: the parts must add up, and each one leaves its own payment method', async () => {
  const o = await owner(); const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date());
  const s = (await o('POST', '/admin/pos/sales', { idempotencyKey: 'splitret-key-1', items: [{ name: 'Dupatta', price: 5000, qty: 2 }], isGst: false, paymentMode: 'cash' })).body;
  const rep = async () => (await o('GET', `/admin/pos/reports?from=${day}&to=${day}`)).body, before = await rep(), bal = (await o('GET', '/admin/pos/mode-balances')).body;
  const ret = split => o('POST', `/admin/pos/sales/${s.invoiceNo}/returns`, { items: [{ itemId: s.items[0].id, qty: 1 }], refundMode: 'split', refundSplit: split, approval: { approved: true } });
  assert.equal((await ret({ cash: 1000, upi: 1000 })).status, 400);
  const r = await ret({ cash: 2000, upi: 3000 }); assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.refundCash, 2000); assert.equal(r.body.refundUpi, 3000);
  const after = await rep(); assert.equal(before.cash - after.cash, 2000); assert.equal(before.upi - after.upi, 3000); assert.equal(after.byMethod.upi.refunded - before.byMethod.upi.refunded, 3000);
  const bal2 = (await o('GET', '/admin/pos/mode-balances')).body; assert.equal(bal.cash - bal2.cash, 2000);
});

test('advance order keeps its coupon: counted once at booking, freed on cancel', async () => {
  const o = await owner();
  await o('POST', '/admin/pos/coupons', { code: 'ADV10', discountType: 'percent', discountValue: 10 });
  const used = async () => (await o('GET', '/admin/pos/coupons')).body.find(c => c.code === 'ADV10').usedCount;
  const book = () => o('POST', '/admin/pos/advances', { items: [{ name: 'Gown', price: 20000, qty: 1 }], couponCode: 'ADV10', deposit: 5000, depositMode: 'cash', customerPhone: '91112222' });
  const a = await book(); assert.equal(a.status, 201, JSON.stringify(a.body)); assert.equal(a.body.total, 18000); assert.equal(a.body.couponCode, 'ADV10'); assert.equal(await used(), 1);
  const fin = await o('POST', `/admin/pos/advances/${a.body.code}/finalize`, { balanceMode: 'cash', cashReceived: 15000 });
  assert.equal(fin.status, 200, JSON.stringify(fin.body)); const sale = fin.body.sale || fin.body;
  assert.equal(sale.couponCode, 'ADV10'); assert.equal(sale.total, 18000); assert.equal(await used(), 1, 'not counted twice');
  const full = (await o('GET', `/admin/pos/sales/${sale.invoiceNo}`)).body, f = full.sale || full; assert.ok(f.advance.depositAt && f.advance.balanceAt); assert.equal(f.advance.balanceChange, 2000);
  const b = (await book()).body; assert.equal(await used(), 2); await o('PATCH', `/admin/pos/advances/${b.code}/status`, { status: 'cancelled' }); assert.equal(await used(), 1);
});

test('birthdays, subscribers, category codes, expense switches and measurement options', async () => {
  const o = await owner();
  const soon = new Date(Date.now() + 5 * 864e5), dob = `1990-${String(soon.getUTCMonth() + 1).padStart(2, '0')}-${String(soon.getUTCDate()).padStart(2, '0')}`;
  await o('POST', '/admin/pos/customers', { name: 'Bday Girl', phone: '98887777', dob });
  const list = (await o('GET', '/admin/pos/birthdays?days=30')).body; const g = list.find(x => x.name === 'Bday Girl'); assert.ok(g && g.daysAway >= 3 && g.daysAway <= 6);
  const offer = (await o('GET', '/admin/pos/birthday-offer')).body; assert.ok(offer.offers.length && offer.message.includes('{name}'));
  assert.equal((await o('PUT', '/admin/pos/birthday-offer', { ...offer, offers: [{ id: 'a', text: '15% off' }], selected: 'zzz' })).body.selected, 'a');
  await db.query("INSERT INTO newsletter_subscribers (email) VALUES ('fan@test.dev')");
  const sub = (await o('GET', '/admin/subscribers')).body.find(x => x.email === 'fan@test.dev'); assert.ok(sub);
  assert.equal((await o('DELETE', `/admin/subscribers/${sub.id}`)).status, 200); assert.equal((await o('DELETE', `/admin/subscribers/${sub.id}`)).status, 404);
  const tx = (await o('GET', '/admin/taxonomy')).body.categories, c = tx.find(x => x.products > 0), other = tx.find(x => x.id !== c.id);
  assert.equal((await o('PATCH', `/admin/categories/${c.id}`, { code: 'zq1' })).status, 200);
  assert.equal((await o('PATCH', `/admin/categories/${other.id}`, { code: 'ZQ1' })).status, 409);
  assert.equal((await o('GET', '/admin/pos/products?q=zq1')).body.length, c.products, 'the code lists the whole category');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date()); const exp = async () => (await o('GET', `/admin/pos/reports?from=${day}&to=${day}`)).body.expenses;
  const e0 = await exp(); await o('POST', '/admin/pos/expenses', { title: 'Rent', amount: 700, paymentMode: 'card' }); await o('POST', '/admin/pos/expenses', { title: 'Own', amount: 300, paymentMode: 'cash', subtract: false });
  assert.equal(await exp() - e0, 700, 'an expense marked "do not subtract" is left out');
  await o('PUT', '/admin/pos/expense-deduct', { modes: { cash: true, upi: true, card: false } }); assert.equal(await exp() - e0, 0);
  assert.equal((await o('GET', '/admin/pos/measure-options')).body, null);
  assert.deepEqual((await o('PUT', '/admin/pos/measure-options', { neck: ['Round', 'round ', 'Boat'], sleeve_type: [], sleeve_length: [] })).body.neck, ['Round', 'Boat']);
  assert.equal((await client()('GET', '/admin/subscribers')).status, 401);
});
