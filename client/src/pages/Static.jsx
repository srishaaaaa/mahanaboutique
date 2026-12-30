import { useEffect, useState } from 'react';
import { POLICY_DEFAULTS } from '../lib/policyDefaults';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { brand, media } from '../config/content';
import { useApp } from '../context/App';
import { Reveal } from '../components/Motion';
import { Emblem } from '../components/Wordmark';
import { ProductMedia } from '../components/ProductCard3D';
import ServiceHighlights from '../components/ServiceHighlights';
import { useSiteText } from '../lib/siteText';
import { BRAND, useSeo } from '../lib/seo';
import StoreLocationMap from '../components/StoreLocationMap';

export function About() {
  const { catalog } = useApp();
  const t = useSiteText();
  const cats = catalog.categories;
  const total = cats.reduce((s, c) => s + c.product_count, 0);
  const steps = [
    ['01', 'Browse', 'Filter by category, size, colour, price and fabric.'],
    ['02', 'Choose your size', 'Every size shows live availability, so what you see is what can be yours.'],
    ['03', 'Pay securely', 'Checkout is calculated on our server and paid through HitPay (PayNow and cards). An order is only confirmed once payment is verified.'],
    ['04', 'Track it', 'Sign in to see your orders, keep a wishlist and find your bag waiting on any device.'],
  ];
  return (
    <div className="about2">
      <header className="ab-hero">
        <div className="ab-hero-copy">
          <p className="eyebrow">OUR STORY</p>
          <h1>{String(t.aboutTitle).split('\n').map((l, i, a) => <span key={i}>{l}{i < a.length - 1 && <br />}</span>)}</h1>
          <p className="ab-lead">{t.aboutLead}</p>
          <p className="ab-sub">{t.aboutSub}</p>
          <div className="ab-cta"><Link className="btn solid pill" to="/shop" data-cursor="SHOP">EXPLORE COLLECTION</Link></div>
        </div>
        <div className="ab-photo ab-photo-full">
          <picture><source srcSet="/images/about-saree.webp" type="image/webp" /><img src="/images/about-saree.jpg" width="736" height="1070" alt="A woman in a royal blue silk saree with gold zari border and pearl earrings" /></picture>
          {total > 0 && <span className="ab-chip c1"><b>{total}</b> pieces</span>}
        </div>
      </header>

      <section className="ab-stats" aria-label="MAHANA at a glance">
        {[[total || '—', 'Pieces in the collection'], [cats.length || '—', 'Categories, from sarees to couple combos'], ['Singapore', 'Delivered island-wide']].map(([n, l]) => (
          <Reveal key={l} className="ab-stat"><strong>{n}</strong><span>{l}</span></Reveal>
        ))}
      </section>

      {cats.length > 0 && (
        <section className="ab-make" aria-labelledby="ab-make-h">
          <Reveal className="sec-head"><p className="eyebrow">WHAT WE OFFER</p><h2 id="ab-make-h">EVERYTHING SHE WEARS, UNDER ONE ROOF.</h2></Reveal>
          <ul className="ab-cats">
            {cats.map((c, i) => (
              <Reveal as="li" key={c.slug} delay={(i % 5) * 0.05}>
                <Link to={`/shop?category=${c.slug}`} className="ab-cat" data-cursor="VIEW">
                  <span className="ab-cat-img"><ProductMedia p={{ slug: c.slug, name: c.name, image: c.image_url }} view={i % 4} /></span>
                  <span className="ab-cat-t"><strong>{c.name}</strong><span>{c.product_count} {c.product_count === 1 ? 'piece' : 'pieces'}</span></span>
                </Link>
              </Reveal>
            ))}
          </ul>
        </section>
      )}

      <section className="ab-steps" aria-labelledby="ab-steps-h">
        <Reveal className="sec-head"><p className="eyebrow">HOW IT WORKS</p><h2 id="ab-steps-h">FROM FIRST LOOK TO YOUR DOORSTEP.</h2></Reveal>
        <ol className="ab-steps-grid">
          {steps.map(([n, t, d], i) => <Reveal as="li" key={n} delay={i * 0.07} className="ab-step"><span>{n}</span><h3>{t}</h3><p>{d}</p></Reveal>)}
        </ol>
      </section>

      <section className="ab-traits" aria-labelledby="ab-traits-h">
        <Reveal className="sec-head"><p className="eyebrow">THE MAHANA FEELING</p><h2 id="ab-traits-h">SIX WORDS WE DESIGN BY.</h2></Reveal>
        <ul>{brand.personality.map((t, i) => <Reveal as="li" key={t} delay={i * 0.05}>{t}</Reveal>)}</ul>
      </section>

      <ServiceHighlights />
      <StoreLocationMap />
      <section className="ab-end"><Reveal><h2>FIND YOUR NEXT FAVOURITE.</h2><Link className="btn solid pill" to="/shop" data-cursor="SHOP">SHOP ALL PIECES</Link></Reveal></section>
    </div>
  );
}

export function Journal() {
  useSeo({ title: `Journal | ${BRAND}`, noindex: true }); // empty for now: kept out of search results
  return (
    <div className="about">
      <header className="cat-hero"><div className="cat-hero-in"><p className="eyebrow">JOURNAL</p><h1 className="serif">Stories and styling.</h1></div></header>
      <div className="empty"><p className="serif big">No stories have been published yet.</p><p className="muted">Editorial articles will appear here once the boutique publishes them.</p><Link className="btn dark" to="/shop">EXPLORE THE COLLECTION</Link></div>
    </div>
  );
}

export function NotFound() {
  useSeo({ title: `Page not found | ${BRAND}`, noindex: true });
  return <div className="empty page-pad"><p className="eyebrow">404</p><h1 className="serif big">This corner of the world does not exist.</h1><Link className="btn dark" to="/">RETURN HOME</Link></div>;
}

// Policy text: the store's own text from the admin, or the standard wording (lib/policyDefaults.js) until it saves one.
// "## " lines become headings, "- " lines become bullet points, blank lines split paragraphs
function PolicyBody({ text }) {
  return <div className="policy-body">{String(text || '').split(/\n{2,}/).map((blk, i) => {
    const lines = blk.split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length) return null;
    const out = [];
    if (lines[0].startsWith('## ')) out.push(<h2 key="h">{lines.shift().slice(3)}</h2>);
    const bullets = lines.filter(l => l.startsWith('- ')), rest = lines.filter(l => !l.startsWith('- '));
    if (rest.length) out.push(<p key="p">{rest.join(' ')}</p>);
    if (bullets.length) out.push(<ul key="u">{bullets.map((b, k) => <li key={k}>{b.slice(2)}</li>)}</ul>);
    return <section key={i}>{out}</section>;
  })}</div>;
}

export function Policy({ slug, title }) {
  const [state, setState] = useState({ s: 'loading' });
  useEffect(() => {
    let dead = false; setState({ s: 'loading' });
    api('/pages/' + slug).then(d => !dead && setState({ s: 'ready', ...d })).catch(e => !dead && setState({ s: e.status === 404 ? 'missing' : 'error' }));
    return () => { dead = true };
  }, [slug]);
  return (
    <div className="policy">
      <p className="eyebrow">POLICIES</p>
      <h1 className="serif">{state.title || title}</h1>
      {state.s === 'loading' && <p className="muted">Loading…</p>}
      {state.s !== 'loading' && <PolicyBody text={String(state.body || '').trim() || POLICY_DEFAULTS[slug]} />}
    </div>
  );
}
