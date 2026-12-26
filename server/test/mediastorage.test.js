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

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
async function upload(cookie, body, type) {
  const r = await fetch(base + '/admin/media', { method: 'POST', body, headers: { 'Content-Type': type, 'X-Requested-With': 'dhanya', Cookie: cookie } });
  return { status: r.status, body: await r.json().catch(() => null) };
}

test('media storage: size limits, usage, and cleanup keeps every file still in use', async () => {
  const r0 = await fetch(base + '/auth/login', { method: 'POST', body: JSON.stringify({ email: 'owner@test.dev', password: 'OwnerPass123!' }), headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dhanya' } });
  const cookie = r0.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const o = client(); await o('POST', '/auth/login', { email: 'owner@test.dev', password: 'OwnerPass123!' });

  const big = Buffer.concat([PNG, Buffer.alloc(420 * 1024, 2)]);
  assert.equal((await upload(cookie, big, 'image/png')).status, 413, 'photos over 400 KB are refused');

  const keep = (await upload(cookie, PNG, 'image/png')).body; // used by a category cover
  const drop = (await upload(cookie, PNG, 'image/png')).body; // nothing uses it
  const reel = (await upload(cookie, PNG, 'image/png')).body; // used inside site settings JSON
  await db.query("UPDATE categories SET image_url = $1 WHERE id = (SELECT MIN(id) FROM categories)", [keep.url]);
  await db.query("INSERT INTO store_settings (key, value) VALUES ('test_reels', $1) ON CONFLICT (key) DO UPDATE SET value = $1", [JSON.stringify({ posts: [{ video: reel.url }] })]);
  await db.query("UPDATE media_files SET created_at = now() - interval '2 hours'");
  const fresh = (await upload(cookie, PNG, 'image/png')).body; // just uploaded: kept even though unused

  const u = (await o('GET', '/admin/media/usage')).body;
  assert.equal(u.unusedFiles, 1, 'only the old unused file counts as unused');
  assert.ok(u.usedBytes > 0 && u.limitBytes >= u.usedBytes);
  const c = (await o('POST', '/admin/media/cleanup')).body;
  assert.equal(c.deleted, 1);
  const left = (await db.query('SELECT id FROM media_files ORDER BY id')).rows.map(r => r.id);
  assert.ok(left.includes(keep.id) && left.includes(reel.id) && left.includes(fresh.id), 'files in use and fresh uploads stay');
  assert.ok(!left.includes(drop.id), 'the unused file is gone');
});
