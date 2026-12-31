import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../config.js';
import { createDb, migrate } from '../db/index.js';
import { seed } from '../db/seed.js';
import { createApp } from '../app.js';

const cfg = loadConfig({ NODE_ENV: 'test', JWT_SECRET: 'test-secret-test-secret-123456', PGLITE_DIR: 'memory', ADMIN_EMAIL: 'owner@test.dev', ADMIN_PASSWORD: 'OwnerPass123!' });
let db, server, base;
const jar = new Map();
const call = async (method, path, body) => {
  const r = await fetch(base + path, { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dhanya', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
  for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, v] = kv.split('='); v ? jar.set(k, v) : jar.delete(k) }
  return { status: r.status, body: await r.json().catch(() => null) };
};
before(async () => { db = await createDb(cfg); await migrate(db, () => {}); await seed(db, cfg, () => {}); server = createApp({ db, cfg, payments: {} }).listen(0); base = `http://localhost:${server.address().port}/api` });
after(async () => { server.close(); await db.close() });

test('each size keeps its own low-stock alert (blank = the product level)', async () => {
  await call('POST', '/auth/login', { email: 'owner@test.dev', password: 'OwnerPass123!' });
  assert.equal((await call('POST', '/admin/products', { slug: 'lowv', name: 'lowv', price: 3000, gst_rate: 9, status: 'active', variants: [{ sku: 'LOWV-S', size: 'S', stock: 9, low_alert: 5 }, { sku: 'LOWV-M', size: 'M', stock: 9 }] })).status, 201);
  let p = (await call('GET', '/admin/pos/products?q=lowv')).body[0];
  assert.equal(p.variants.find(v => v.size === 'S').lowAlert, 5);
  assert.equal(p.variants.find(v => v.size === 'M').lowAlert, null);
  const M = p.variants.find(v => v.size === 'M').id;
  assert.equal((await call('PATCH', `/admin/pos/products/${p.id}/variants/${M}`, { lowAlert: 2 })).status, 200);
  assert.equal((await call('POST', `/admin/pos/products/${p.id}/variants`, { size: 'L', sku: 'LOWV-L', stock: 1, lowAlert: 7 })).status, 201);
  p = (await call('GET', '/admin/pos/products?q=lowv')).body[0];
  assert.equal(p.variants.find(v => v.size === 'M').lowAlert, 2);
  assert.equal(p.variants.find(v => v.size === 'L').lowAlert, 7);
  assert.equal((await call('PATCH', `/admin/pos/products/${p.id}/variants/${M}`, { lowAlert: null })).status, 200);
  assert.equal((await call('GET', '/admin/pos/products?q=lowv')).body[0].variants.find(v => v.size === 'M').lowAlert, null);
});
