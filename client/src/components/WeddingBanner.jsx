import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useScroll, useTransform } from 'framer-motion';
import { useApp } from '../context/App';
import { useSiteText } from '../lib/siteText';
import { useReduced, useMedia } from '../lib/hooks';
import { openState } from './StoreLocationMap';
import '../hero-gif.css';

// The campaign film "Mahana Boutique: Elegance in Motion" (9 frames, 250 ms each, endless loop).
// The original GIF is 551 x 309; mahana-hero-1920/1280.webp are the same nine frames upscaled 4x with Real-ESRGAN
// (x4plus) and resized, so the film stays sharp edge to edge. Browsers without animated WebP get the original GIF.
// With "reduce motion" switched on, the first frame is shown still.
const FILM = {
  webp: '/images/mahana-hero-1920.webp 1920w, /images/mahana-hero-1280.webp 1280w',
  gif: '/images/mahana-hero.gif', still: '/images/mahana-hero-still.webp', w: 1920, h: 1077,
  // phones show the film's right-hand 296 of 551 px across the screen, so the whole film is about 186vw wide there
  sizes: '(max-width: 899px) 186vw, 100vw',
};
const PASTEL_BG = '/images/banner-bg.jpg'; // the boutique's watercolour florals (Admin -> Storefront images -> "Banner background")

const Ico = ({ children }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const TRUST = [
  ['PREMIUM QUALITY', <Ico key="s"><path d="m12 3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.3 9.3l6.1-.7Z" /></Ico>],
  ['TRUSTED WORLDWIDE', <Ico key="t"><path d="M3 6h11v10H3z" /><path d="M14 10h4l3 3v3h-7" /><circle cx="7" cy="17.5" r="1.7" /><circle cx="17" cy="17.5" r="1.7" /></Ico>],
  ['TIMELESS DESIGNS', <Ico key="d"><path d="M12 3 4.5 6v5.5c0 4.6 3.1 7.8 7.5 9.5 4.4-1.7 7.5-4.9 7.5-9.5V6Z" /><path d="m9 12 2.2 2.2L15.5 10" /></Ico>],
];
const CARDS = [['Sarees', '/shop?category=sarees'], ['Lehengas', '/shop?category=lehengas'], ['Made to measure', '/shop']];

// A small watercolour-style sprig in blush and dusty blue, used sparingly as an accent.
const Sprig = ({ className }) => (
  <svg className={className} viewBox="0 0 120 60" fill="none" aria-hidden="true">
    <path d="M4 52C30 40 52 30 70 26s34-2 46 2" stroke="#c9897a" strokeWidth="1.1" strokeLinecap="round" />
    <path d="M30 41c-2-8 2-14 9-16-1 8-4 13-9 16Z" fill="#f0b7a8" opacity=".85" /><path d="M48 33c0-9 5-14 12-15-2 8-6 12-12 15Z" fill="#9fb3d6" opacity=".75" />
    <path d="M66 27c3-7 9-10 15-9-3 6-8 9-15 9Z" fill="#f3c6b8" opacity=".9" /><path d="M86 26c4-6 10-8 16-6-4 5-9 7-16 6Z" fill="#b9c7e2" opacity=".7" />
    <circle cx="112" cy="29" r="4.5" fill="#efa999" opacity=".85" /><circle cx="112" cy="29" r="1.6" fill="#c98a5e" />
  </svg>
);

// One <picture> for the film.
function Film({ className, alt = '' }) {
  return (
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcSet={FILM.still} type="image/webp" />
      <source srcSet={FILM.webp} sizes={FILM.sizes} type="image/webp" />
      <img className={className} src={FILM.gif} alt={alt} width={FILM.w} height={FILM.h} decoding="async" fetchpriority="high" />
    </picture>
  );
}

// Homepage opening section: the campaign film edge to edge at its own proportions (its Mahana lettering at the
// left, the model at the right), melting at its foot into the boutique's pastel cream and blush. The buttons sit
// where film and pastel meet; on short screens they float at the bottom of the window until the page reaches them.
// On phones the film is framed on the model and the headline is set as text. Wording: Admin -> Site text.
export default function WeddingBanner({ hero = false }) {
  const { site } = useApp();
  const t = useSiteText();
  const reduced = useReduced();
  const stacked = useMedia('(max-width: 899px), (max-width: 1100px) and (orientation: portrait)');
  const b = site.branding || {};
  const root = useRef(null);
  const [splashDone, setSplashDone] = useState(false);
  const store = site.store; const state = openState(store); const line1 = store?.address?.[0];
  const Title = hero ? 'h1' : 'h2'; // as the opening section its title is the page's main heading
  const lines = String(t.bannerTitle || '').split('\n');

  // The homepage opens with the name splash (.rs): the entrance plays as it fades, so it is seen.
  useEffect(() => {
    const done = () => { const sp = document.querySelector('.rs'); return !sp || sp.classList.contains('is-out') };
    if (done()) { setSplashDone(true); return }
    const mo = new MutationObserver(() => { if (done()) { setSplashDone(true); mo.disconnect() } });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    const id = setTimeout(() => setSplashDone(true), 3500);
    return () => { mo.disconnect(); clearTimeout(id) };
  }, []);

  // Scroll: the film eases back into a soft-cornered frame on the pastel ground; the content fades as it leaves.
  const { scrollYProgress: p } = useScroll({ target: root, offset: ['start start', 'end start'] });
  const still = v => (reduced ? [v, v] : null);
  const filmScale = useTransform(p, [0, 0.8], still(1) || (stacked ? [1, 0.95] : [1, 0.9]));
  const filmRadius = useTransform(p, [0, 0.5], still(0) || [0, stacked ? 22 : 34]);
  const fade = useTransform(p, [0.55, 0.95], still(1) || [1, 0]);

  return (
    <section ref={root} className={`hg ${splashDone || reduced ? 'is-in' : ''}`} style={{ position: 'relative', '--pastel': `url("${b.bannerBg || PASTEL_BG}")` }} aria-labelledby="wb-h" data-hero>
      <motion.div className="hg-stage" style={{ scale: filmScale, borderRadius: filmRadius }}>
        <div className="hg-frame">
          <Film className="hg-film" alt={t.bannerAlt || 'Mahana Boutique & Tailors: a model in a blush-pink embroidered saree'} />
        </div>
      </motion.div>

      {/* the two calls to action: at the join of film and pastel, floating at the window's foot until reached */}
      <motion.div className="hg-acts" style={{ opacity: stacked ? 1 : fade }}>
        <Link className="hg-btn" to="/shop" data-cursor="EXPLORE"><span>{t.bannerCta}</span><b aria-hidden="true">→</b></Link>
        <Link className="hg-link" to="/#enquiry" data-cursor="ENQUIRE">{t.bannerCta2}</Link>
      </motion.div>

      <motion.div className="hg-bar" style={{ opacity: stacked ? 1 : fade }}>
        <div className="hg-copy">
          <span className="hg-eyebrow"><Sprig className="hg-sprig" />{t.bannerEyebrow}</span>
          {/* Wide screens: the film carries the headline, so there it is kept for search engines and screen readers only. */}
          <Title id="wb-h" className="hg-title">{lines.map((l, i) => <span key={i}>{l}{i < lines.length - 1 ? ' ' : ''}</span>)}</Title>
          <p className="hg-desc">{t.bannerDesc}</p>
        </div>
        <div className="hg-meta">
          <nav className="hg-cards" aria-label="Shop by">
            <small>SHOP</small>{CARDS.map(([h, to]) => <Link key={h} to={to} className="hg-card">{h}</Link>)}
          </nav>
          <ul className="hg-trust">{TRUST.map(([label, icon]) => <li key={label}>{icon}<span>{label}</span></li>)}</ul>
          {store && (state || line1) && (
            <Link to="/#map" className="hg-visit" data-cursor="VISIT" aria-label="Visit the boutique">
              {state && <b className={state.open ? 'open' : ''}><i aria-hidden="true" />{state.text}</b>}
              {line1 && <span>{line1}</span>}
              {store.phone && <span>{store.phone}</span>}
              <em>Directions →</em>
            </Link>
          )}
        </div>
      </motion.div>
    </section>
  );
}
