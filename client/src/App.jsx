import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useApp } from './context/App';
import FloatingNavbar from './components/FloatingNavbar';
import { NAV } from './components/AdminShell';
import { useAccess } from './lib/access';
import LuxuryFooter from './components/LuxuryFooter';
import ReloadSplash from './components/ReloadSplash';
import ErrorBoundary from './components/ErrorBoundary';
import Toasts from './components/Toasts';
import StoreClosed from './components/StoreClosed';
import CartDrawer from './components/CartDrawer';
import SearchOverlay from './components/SearchOverlay';
import { GalleryPage, ReelsPage } from './components/InstagramStrip';
import QuickView from './components/QuickView';
import PageTransition from './components/PageTransition';
import Home from './pages/Home';
import SmoothScroll from './components/SmoothScroll';
import { Shop, Collections, CollectionPage, Search } from './pages/Browse';
import Product from './pages/Product';
import { Wishlist, CartPage, Checkout, Auth } from './pages/Shopping';
import { Account } from './pages/Account';
import { About, Journal, NotFound, Policy } from './pages/Static';
import { BRAND, setSeo, storeLd } from './lib/seo';

// Mahana POS is admin-only and code-split: public visitors never download it.
// Each lazy element is created once at module level (never inside render).
const lazyEl = (load, name) => { const C = lazy(() => load().then(m => ({ default: name ? m[name] : m.default }))); return <Suspense fallback={null}><C /></Suspense> };
const store = () => import('./pages/AdminStore'), media = () => import('./pages/AdminMedia'), more = () => import('./pages/AdminMore');
const A = {
  pos: lazyEl(() => import('./pages/AdminPos')), invoice: lazyEl(() => import('./pages/InvoicePage')), coupon: lazyEl(() => import('./pages/CouponCard')),
  orders: lazyEl(store, 'AdminOrders'), reviews: lazyEl(store, 'AdminReviews'), users: lazyEl(store, 'AdminUsers'),
  categories: lazyEl(more, 'AdminCategories'), reels: lazyEl(more, 'AdminReels'),
  trending: lazyEl(media, 'AdminTrending'), enquiries: lazyEl(media, 'AdminEnquiries'), subscribers: lazyEl(media, 'AdminSubscribers'), sample: lazyEl(media, 'AdminSample'),
};

// /admin opens Online orders for owners and admins, and the first page a staff member is allowed to see (Settings → Staff permissions).
function AdminHome() {
  const { user, authReady } = useApp();
  const access = useAccess(user);
  if (!authReady) return null;
  if (!user) return <Navigate to="/login?next=/admin" replace />;
  if (user.role === 'customer') return <Navigate to="/account" replace />;
  if (['owner', 'admin'].includes(user.role)) return <Navigate to="/admin/orders" replace />;
  if (!access.loaded) return null;
  const first = NAV.flatMap(g => g.items.map(i => i[0])).find(p => access.can(p));
  return <Navigate to={first || '/account'} replace />;
}

// Admin: once the first admin page is up, fetch the code of every other admin page in the background, so moving between panels is instant.
let adminWarm = false;
function warmAdmin() {
  if (adminWarm) return; adminWarm = true;
  const go = () => [store, media, more, () => import('./pages/AdminPos'), () => import('./pages/InvoicePage')].reduce((p, f) => p.then(() => f()).catch(() => {}), Promise.resolve());
  (window.requestIdleCallback || (f => setTimeout(f, 1200)))(go, { timeout: 2500 });
}

const POLICY = { '/privacy': 'Privacy Policy', '/terms': 'Terms and Conditions', '/shipping-returns': 'Shipping and Returns' };

export default function App() {
  const { entered, enter, setBagOpen, setSearchOpen, setMenuOpen, setQuick, site: siteData, user } = useApp();
  const location = useLocation();
  useEffect(() => { if (location.pathname === '/admin' || location.pathname.startsWith('/admin/')) warmAdmin() }, [location.pathname]);
  const bare = location.pathname.startsWith('/invoice/') || location.pathname.startsWith('/coupon/'); // invoice / job card pages are clean documents: no site header, footer, intro or overlays

  const admin = location.pathname === '/admin' || location.pathname.startsWith('/admin/'); // the admin panel has its own sidebar: no website menu, footer or intro
  const site = !bare && !admin;
  // Website switched off in Admin → Settings: customers see the "not currently taking orders" page; staff still see the site (with a red strip) and sign-in stays open.
  const staffUser = !!user && user.role !== 'customer';
  const closed = site && !!siteData?.flags?.ordersOff && !staffUser && !['/login', '/register'].includes(location.pathname);
  // The name splash is the only loading screen: it shows when the homepage is opened or refreshed, nowhere else.
  const [splash] = useState(() => location.pathname === '/');

  // Private pages (bag, checkout, account, sign-in, admin, invoices, coupons) are never indexed; public pages set their own tags.
  useEffect(() => {
    const p = location.pathname;
    const name = p.startsWith('/admin') ? 'Admin' : p.startsWith('/invoice/') ? 'Invoice' : p.startsWith('/coupon/') ? 'Coupon'
      : { '/cart': 'Your Bag', '/checkout': 'Checkout', '/account': 'My Account', '/wishlist': 'Wishlist', '/login': 'Sign In', '/register': 'Create Account' }[p];
    if (name && !p.startsWith('/invoice/')) setSeo({ title: `${name} | ${BRAND}`, noindex: true });
    else if (POLICY[p]) setSeo({ path: p, title: `${POLICY[p]} | ${BRAND}` });
    else if (p === '/') setSeo({ path: '/', jsonLd: storeLd(siteData) });
    else if (p === '/about' || p === '/gallery' || p === '/reels') setSeo({ path: p, title: { '/about': `About Us | ${BRAND}`, '/gallery': `Gallery | ${BRAND}`, '/reels': `Reels | ${BRAND}` }[p],
      description: { '/about': `About ${BRAND}: an Indian wear boutique and tailoring studio in Singapore, making and altering garments to measure.`, '/gallery': `Photos of sarees, lehengas and tailored outfits from ${BRAND}, Singapore.`, '/reels': `Short videos of new arrivals and tailoring at ${BRAND}, Singapore.` }[p] });
    else if (p.startsWith('/invoice/')) setSeo({ title: document.title, noindex: true }); // the invoice page names itself
  }, [location.pathname, siteData?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Overlays never outlive a navigation.
  useEffect(() => { setBagOpen(false); setSearchOpen(false); setMenuOpen(false); setQuick(null) }, [location.pathname]); // eslint-disable-line

  if (closed) return <><StoreClosed /><Toasts /></>;
  return (
    <>
      {site && staffUser && siteData?.flags?.ordersOff && <div className="sc-bar" role="status">Website is OFF: customers see "We are not currently taking orders".<a href="/admin/billing/settings">Turn it on</a></div>}
      <a className="skip-link" href="#main">Skip to content</a>
      {splash && location.pathname === '/' && <ReloadSplash />}
      {site && <FloatingNavbar />}
      {site && <SmoothScroll />}
      <ErrorBoundary key={location.pathname}><PageTransition>
        <Routes location={location}>
          <Route path="/" element={<Home />} />
          <Route path="/shop" element={<Shop />} />
          <Route path="/collections" element={<Collections />} />
          <Route path="/collections/:slug" element={<CollectionPage />} />
          <Route path="/product/:slug" element={<Product />} />
          <Route path="/search" element={<Search />} />
          <Route path="/wishlist" element={<Wishlist />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/login" element={<Auth mode="login" />} />
          <Route path="/register" element={<Auth mode="register" />} />
          <Route path="/account" element={<Account />} />
          <Route path="/admin" element={<AdminHome />} />
          <Route path="/admin/staff" element={<Navigate to="/admin" replace />} />
          <Route path="/admin/orders" element={A.orders} />
          <Route path="/admin/reviews" element={A.reviews} />
          <Route path="/admin/users" element={A.users} />
          <Route path="/admin/categories" element={A.categories} />
          <Route path="/admin/reels" element={A.reels} />
          <Route path="/admin/settings" element={<Navigate to="/admin/billing/settings" replace />} />
          <Route path="/admin/products" element={<Navigate to="/admin/billing/inventory" replace />} />
          <Route path="/admin/storefront" element={<Navigate to="/admin/categories" replace />} />
          <Route path="/admin/trending" element={A.trending} />
          <Route path="/admin/site-text" element={<Navigate to="/admin/orders" replace />} />
          <Route path="/admin/subscribers" element={A.subscribers} />
          <Route path="/admin/delivery" element={<Navigate to="/admin/billing/delivery" replace />} />
          <Route path="/admin/enquiries" element={A.enquiries} />
          <Route path="/admin/sample" element={A.sample} />
          <Route path="/invoice/:token" element={A.invoice} />
          <Route path="/coupon/:code" element={A.coupon} />
          <Route path="/admin/stitching/*" element={<Navigate to="/admin/billing/measurements" replace />} />
          <Route path="/admin/billing" element={A.pos} />
          <Route path="/admin/billing/:tab" element={A.pos} />
          <Route path="/about" element={<About />} />
          <Route path="/gallery" element={<GalleryPage />} />
          <Route path="/reels" element={<ReelsPage />} />
          <Route path="/journal" element={<Journal />} />
          <Route path="/privacy" element={<Policy slug="privacy" title="Privacy policy" />} />
          <Route path="/terms" element={<Policy slug="terms" title="Terms and conditions" />} />
          <Route path="/shipping-returns" element={<Policy slug="shipping-returns" title="Shipping and returns" />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </PageTransition></ErrorBoundary>
      {site && <><LuxuryFooter />
      <CartDrawer /><SearchOverlay /><QuickView /></>}
      {!bare && <Toasts />}
    </>
  );
}
