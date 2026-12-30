import { useEffect } from 'react';

// Per-page <head> tags for search engines and link previews. The server writes the same tags into product and category pages
// (server/lib/seo.js), so crawlers that do not run JavaScript still see them. index.html carries the homepage's own tags.
export const SITE = 'https://mahanaboutique.vercel.app'; // the one canonical domain (server/lib/seo.js uses the same)
export const BRAND = 'Mahana Boutique & Tailors';
export const DEFAULT_TITLE = 'Mahana Boutique & Tailors | Indian Wear & Tailoring in Singapore';
export const DEFAULT_DESC = 'Mahana Boutique & Tailors in Singapore: sarees, lehengas, salwar suits, kurtas and blouses, with custom tailoring and alterations. Shop online or visit us at Tessensohn Road.';
export const SHARE_IMAGE = SITE + '/images/og-share.jpg';

export const abs = u => !u ? SHARE_IMAGE : /^https?:\/\//.test(u) ? u : SITE + (u.startsWith('/') ? u : '/' + u);
export const clip = (s, n = 158) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t };

function tag(sel, make) {
  let el = document.head.querySelector(sel);
  if (!el) { el = make(); document.head.appendChild(el) }
  return el;
}
const meta = (attr, key, value) => {
  const el = tag(`meta[${attr}="${key}"]`, () => { const m = document.createElement('meta'); m.setAttribute(attr, key); return m });
  if (value == null || value === '') el.remove(); else el.setAttribute('content', value);
};

// path: the canonical path (and query) of the page, e.g. '/shop?category=sarees'. Omit for pages that must not be indexed.
export function setSeo({ title, description, path, image, imageAlt, type = 'website', noindex = false, jsonLd } = {}) {
  const t = title || DEFAULT_TITLE, d = clip(description || DEFAULT_DESC);
  document.title = t;
  meta('name', 'description', d);
  meta('name', 'robots', noindex ? 'noindex,follow' : 'index,follow');
  const canon = !noindex && path != null ? SITE + path : null;
  const link = document.head.querySelector('link[rel="canonical"]');
  if (canon) tag('link[rel="canonical"]', () => { const l = document.createElement('link'); l.rel = 'canonical'; return l }).href = canon;
  else link?.remove();
  meta('property', 'og:title', t); meta('property', 'og:description', d); meta('property', 'og:type', type);
  meta('property', 'og:url', canon); meta('property', 'og:image', abs(image)); meta('property', 'og:image:alt', imageAlt || t);
  const own = !image; meta('property', 'og:image:width', own ? '1200' : null); meta('property', 'og:image:height', own ? '630' : null);
  meta('name', 'twitter:card', 'summary_large_image'); meta('name', 'twitter:title', t); meta('name', 'twitter:description', d); meta('name', 'twitter:image', abs(image));
  document.head.querySelectorAll('script[type="application/ld+json"]').forEach(s => s.remove());
  for (const data of [].concat(jsonLd || [])) {
    const s = document.createElement('script'); s.type = 'application/ld+json'; s.textContent = JSON.stringify(data); document.head.appendChild(s);
  }
}

// Call from a page component; re-applies whenever the values change.
export function useSeo(opts) {
  const key = JSON.stringify(opts);
  useEffect(() => { setSeo(opts) }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ---- structured data ----
// The boutique itself (homepage), from the store settings: name, address, phone, hours and social links.
export function storeLd(site) {
  const s = site?.store || {}, h = s.hours, days = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  const addr = s.address?.length ? s.address : ['1 Tessensohn Rd, #01-03', 'Singapore 217701'];
  const post = (addr.join(' ').match(/\b(\d{6})\b/) || [])[1] || '217701';
  const same = [site?.social?.instagram?.url, ...(site?.social?.links || []).map(l => l.url)].filter(Boolean);
  return {
    '@context': 'https://schema.org', '@type': 'ClothingStore', name: s.name || BRAND, url: SITE + '/', logo: SITE + '/icon-512.png', image: SHARE_IMAGE,
    description: DEFAULT_DESC, telephone: s.phone || '+65 6979 1072', priceRange: '$$', currenciesAccepted: 'SGD',
    address: { '@type': 'PostalAddress', streetAddress: addr[0], addressLocality: 'Singapore', postalCode: post, addressCountry: 'SG' },
    ...(s.location && { geo: { '@type': 'GeoCoordinates', latitude: s.location.lat, longitude: s.location.lng } }),
    ...(h?.open && h?.close && { openingHours: `${(h.days || [0, 1, 2, 3, 4, 5, 6]).map(d => days[d]).join(',')} ${h.open}-${h.close}` }),
    ...(same.length && { sameAs: same }), areaServed: { '@type': 'Country', name: 'Singapore' },
  };
}
export const breadcrumbs = items => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })),
});

const dollars = cents => (Number(cents || 0) / 100).toFixed(2);
// Product with an SGD price and stock availability. No ratings or reviews: the shop's sample reviews must never reach search results.
export function productLd(p) {
  const prices = (p.variants?.length ? p.variants.map(v => Number(v.price)) : [Number(p.price)]).filter(n => n > 0);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const inStock = (p.variants?.length ? p.variants.some(v => v.stock > 0) : p.stock > 0);
  const url = `${SITE}/product/${p.slug}`;
  const offer = lo === hi || !prices.length
    ? { '@type': 'Offer', price: dollars(lo || p.price), priceCurrency: 'SGD' }
    : { '@type': 'AggregateOffer', lowPrice: dollars(lo), highPrice: dollars(hi), offerCount: prices.length, priceCurrency: 'SGD' };
  const images = (p.images?.length ? p.images.map(i => i.url) : [p.image]).filter(Boolean).map(abs);
  return {
    '@context': 'https://schema.org', '@type': 'Product', name: p.name, url,
    ...(images.length && { image: images }),
    description: clip(p.description || `${p.name} from ${BRAND}.`, 500),
    ...(p.variants?.[0]?.sku && { sku: p.variants[0].sku }),
    ...(p.category && { category: p.category }),
    ...(p.material && { material: p.material }),
    brand: { '@type': 'Brand', name: BRAND },
    offers: { ...offer, url, itemCondition: 'https://schema.org/NewCondition', availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', seller: { '@type': 'Organization', name: BRAND } },
  };
}
