import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { makeAuth, csrfGuard } from './lib/auth.js';
import { errorHandler, HttpError } from './lib/http.js';
import { createHitpayProvider } from './lib/hitpay.js';
import authRoutes from './routes/auth.js';
import catalogRoutes from './routes/catalog.js';
import adminRoutes from './routes/admin.js';
import easyparcelAdmin, { easyparcelPublic } from './routes/easyparcel.js';
import settingsRoutes from './routes/settings.js';
import { enquiryAdmin, enquiryRoutes } from './routes/enquiries.js';
import sampleAdmin from './routes/sample.js';
import posRoutes from './routes/pos.js';
import barcodeRoutes from './routes/barcodes.js';
import invoicePublic from './routes/invoice.js';
import stitchingRoutes from './routes/stitching.js';
import { mediaAdmin, mediaPublic } from './routes/media.js';
import { cartRoutes, wishlistRoutes, newsletterRoutes, reviewRoutes } from './routes/shopper.js';
import { commerceRoutes, webhookRoute } from './routes/commerce.js';
import { collectionPage, notFoundPage, productPage, sitemap } from './lib/seo.js';
import { wrap } from './lib/http.js';

// `payments` is injectable so tests (and future providers) can supply their own implementation.
export function createApp({ db, cfg, payments = createHitpayProvider(cfg) }) {
  const app = express();
  const ctx = { db, cfg, payments, auth: makeAuth({ db, cfg }) };
  if (cfg.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.disable('x-powered-by');
  // Pages for search engines and link previews (Vercel sends these URLs here, see vercel.json). They return the website's own
  // HTML, so they sit before helmet: its API-style Content-Security-Policy would block the site's scripts and fonts.
  app.get('/sitemap.xml', wrap((req, res) => sitemap(db, req, res)));
  app.get('/product/:slug', wrap((req, res) => productPage(db, req, res)));
  app.get('/collections/:slug', wrap((req, res) => collectionPage(db, req, res)));
  app.get(/^\/(?!api(\/|$)).*/, wrap((req, res) => notFoundPage(req, res))); // any other page Vercel did not serve itself: a real 404
  app.use(helmet());
  app.use(cors({ origin: cfg.CLIENT_ORIGIN, credentials: true, allowedHeaders: ['Content-Type', 'X-Requested-With'] }));

  app.use('/api', webhookRoute(ctx)); // before body parsing: needs the raw bytes
  app.use(express.json({ limit: '100kb' }), cookieParser());
  app.use('/api', easyparcelPublic(ctx)); // EasyParcel's return address and tracking webhook cannot send our CSRF header
  app.use('/api', csrfGuard());
  // Invoice and coupon links are private to the customer they were sent to: never indexed.
  app.use('/api', (req, res, next) => { if (/^\/(invoice|coupon)\//.test(req.path)) res.set('X-Robots-Tag', 'noindex, nofollow'); next() });

  // Public, non-personal catalogue reads are cached at the CDN edge: after the first visitor, everyone gets them in milliseconds,
  // and a slightly stale copy is served instantly while a fresh one is fetched in the background. Nothing user-specific is listed here.
  // Kept for 5 minutes at the edge, then a stale copy is served instantly (up to a day) while one fresh read runs in the background,
  // so the database is asked at most about once per 5 minutes per page, however many people visit. This is what keeps the
  // database's monthly compute and transfer allowance from running out (it did once, in Nov 2026, with a 30-second cache).
  // 30 minutes at the CDN: visitors are answered from Vercel's copy, so the database can sleep (free-plan compute hours)
  const PUBLIC_CACHE = 'public, max-age=0, s-maxage=1800, stale-while-revalidate=86400';
  const PUBLIC_READS = /^\/(store|categories|collections(\/[a-z0-9-]+)?|products(\/[a-z0-9-]+)?|reviews)$/;
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' && PUBLIC_READS.test(req.path)) res.set('Cache-Control', '_' in req.query ? 'no-store' : PUBLIC_CACHE); // ?_= means "fresh please" (staff, or right after a change)
    next();
  });

  // Health + a quick configuration check (no secrets): shows which schema is read and whether the boutique location is set.
  // Uptime checkers call this often, so it does not touch the database (that would keep it awake all day); add ?db=1 to check the database too.
  app.get('/api/health', async (req, res) => {
    let storeConfigured = null;
    if (req.query.db === '1') try { const r = await db.query("SELECT value FROM store_settings WHERE key = 'store'"); storeConfigured = !!(r.rows[0]?.value?.address?.length || r.rows[0]?.value?.location) } catch { storeConfigured = 'unreadable' }
    res.json({ ok: true, db: db.kind, schema: db.kind === 'postgres' ? cfg.DB_SCHEMA : null, storeConfigured });
  });
  app.use('/api/auth', authRoutes(ctx));
  app.use('/api', catalogRoutes(ctx));
  app.use('/api/cart', cartRoutes(ctx));
  app.use('/api/wishlist', wishlistRoutes(ctx));
  app.use('/api/reviews', reviewRoutes(ctx));
  app.use('/api/newsletter', newsletterRoutes(ctx));
  app.use('/api', settingsRoutes(ctx));
  app.use('/api', commerceRoutes(ctx));
  app.use('/api', mediaPublic(ctx));
  app.use('/api', enquiryRoutes(ctx));
  app.use('/api/admin', easyparcelAdmin(ctx));
  app.use('/api/admin', adminRoutes(ctx));
  app.use('/api/admin', mediaAdmin(ctx));
  app.use('/api/admin', enquiryAdmin(ctx));
  app.use('/api/admin', sampleAdmin(ctx));
  app.use('/api/admin/pos/barcodes', barcodeRoutes(ctx));
  app.use('/api/admin', posRoutes(ctx));
  app.use('/api/admin', stitchingRoutes(ctx)); // Stitching Studio: staff only
  app.use('/api', invoicePublic(ctx));
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));
  app.use(errorHandler());
  return app;
}
