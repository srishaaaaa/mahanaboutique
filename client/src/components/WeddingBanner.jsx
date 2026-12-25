import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/App';
import { useSiteText, noYear } from '../lib/siteText';
import { useReduced } from '../lib/hooks';
import '../hero-fashion.css';

// The model, anchored to the right edge: taken from the approved Mahana hero sample (hand on hip, blush saree),
// cleaned (nav bar and painted petals removed) and upscaled with Real-ESRGAN so it stays sharp on large screens.
const MODEL = {
  src: '/images/mahana-hero-model-1216.webp',
  srcSet: '/images/mahana-hero-model-1824.webp 1824w, /images/mahana-hero-model-1216.webp 1216w',
  // wide screens: about 56% of the width at most; stacked (phones, portrait tablets): the full width
  sizes: '(max-width: 899px) 100vw, (max-width: 1100px) and (orientation: portrait) 100vw, 58vw',
  w: 1824, h: 1882,
};
const PHONE_MODEL = '/images/mahana-hero-cut-720.webp 720w, /images/mahana-hero-cut-1024.webp 1024w'; // phones: the model cut out, standing on the florals
const PASTEL_BG = '/images/banner-bg.jpg'; // the boutique's watercolour florals (Admin -> Storefront images -> "Banner background")

const Ico = ({ children }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
// each promise: label, wide-screen icon, phone icon (a diamond and a globe on phones, like the phone mock-up)
const TRUST = [
  ['PREMIUM QUALITY', <Ico key="s"><path d="m12 3 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.3 9.3l6.1-.7Z" /></Ico>,
    <Ico key="sp"><path d="M6.5 4h11l3.5 5-9 11L3 9Z" /><path d="M3 9h18M9.5 4 8 9l4 11 4-11-1.5-5" /></Ico>],
  ['TRUSTED WORLDWIDE', <Ico key="t"><path d="M12 3 4.5 6v5.5c0 4.6 3.1 7.8 7.5 9.5 4.4-1.7 7.5-4.9 7.5-9.5V6Z" /><path d="m9 12 2.2 2.2L15.5 10" /></Ico>,
    <Ico key="tp"><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5S9.6 5.8 12 3.5Z" /></Ico>],
  ['TIMELESS DESIGNS', <Ico key="d"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" /></Ico>],
];

// Floating petals: left (%), size (px), fall time (s), start offset (s), sideways drift (px), spin (deg), opacity.
// Their lanes keep clear of the model's face (roughly 70-91% across).
const PETALS = [
  [3, 13, 17, -2, 90, 260, .75], [9, 9, 21, -11, 140, -200, .6], [15, 15, 19, -6, 70, 320, .8], [22, 8, 24, -15, 160, -280, .5],
  [29, 12, 18, -9, 110, 240, .7], [36, 10, 22, -3, 60, -300, .6], [43, 14, 20, -13, 120, 280, .75], [50, 9, 25, -7, 150, -240, .55],
  [57, 12, 19, -16, 80, 300, .7], [63, 8, 23, -4, 50, -260, .5], [93, 11, 20, -10, 40, 220, .65], [97, 9, 26, -18, 30, -320, .55],
];

// A small lotus for the line under the headline.
const Lotus = () => (
  <svg width="34" height="22" viewBox="0 0 34 22" fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" aria-hidden="true">
    <path d="M17 3c3 3 4.5 7 4.5 10.5S19.5 19 17 20c-2.5-1-4.5-3-4.5-6.5S14 6 17 3Z" />
    <path d="M12.6 9.5C9.5 9 6.5 10 4.5 12.5c2 4 6.5 7 12.5 7.5" /><path d="M21.4 9.5c3.1-.5 6.1.5 8.1 3-2 4-6.5 7-12.5 7.5" />
    <path d="M7 8.5C4.5 9 2.5 10.5 1.5 13c2 3 5 5 8.5 6" opacity=".7" /><path d="M27 8.5c2.5.5 4.5 2 5.5 4.5-2 3-5 5-8.5 6" opacity=".7" />
  </svg>
);

// Homepage opening section: the text on the left, the model large at the extreme right (cropped by the right and
// bottom edges, like a fashion campaign), soft petals drifting across the pastel florals. Wording: Admin -> Site text.
export default function WeddingBanner({ hero = false }) {
  const { site } = useApp();
  const t = useSiteText();
  const reduced = useReduced();
  const b = site.branding || {};
  const [splashDone, setSplashDone] = useState(false);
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

  return (
    <section className={`hf ${splashDone || reduced ? 'is-in' : ''}`} style={{ '--pastel': `url("${b.bannerBg || PASTEL_BG}")` }} aria-labelledby="wb-h" data-hero>
      <span className="hf-wash" aria-hidden="true" />
      {/* editorial layer (wide screens): side caption and an index line */}
      <span className="hf-side hf-side-l" aria-hidden="true">Sarees · Lehengas · Custom tailoring</span>
      <span className="hf-side hf-side-r" aria-hidden="true">1°18′ N — 103°51′ E · Singapore</span>
      <span className="hf-index" aria-hidden="true"><i>01</i><em />Scroll to discover</span>
      {/* wide screens: a soft arch behind the model and a quiet round stamp at the right */}
      <span className="hf-arch" aria-hidden="true" />
      <span className="hf-stamp" aria-hidden="true">
        <svg viewBox="0 0 120 120"><defs><path id="hf-st-top" d="M 18 60 A 42 42 0 0 1 102 60" /><path id="hf-st-bot" d="M 22 66 A 38 38 0 0 0 98 66" /></defs>
          <circle cx="60" cy="60" r="56" /><text><textPath href="#hf-st-top" startOffset="50%" textAnchor="middle">PREMIUM QUALITY</textPath></text>
          <text><textPath href="#hf-st-bot" startOffset="50%" textAnchor="middle">SINGAPORE</textPath></text>
          <path className="hf-st-star" d="M60 49c1.2 6.6 4.4 9.8 11 11-6.6 1.2-9.8 4.4-11 11-1.2-6.6-4.4-9.8-11-11 6.6-1.2 9.8-4.4 11-11Z" /></svg>
      </span>

      <figure className="hf-model"><span className="hf-arch-line" aria-hidden="true" />
        <picture>
          {/* phones and wide screens: the cut-out model standing on the florals (portrait tablets keep the photo) */}
          <source media="(max-width: 699px), (min-width: 1101px), (min-width: 900px) and (orientation: landscape)" srcSet={PHONE_MODEL} sizes="(max-width: 699px) 110vw, 46vw" />
          <img src={MODEL.src} srcSet={MODEL.srcSet} sizes={MODEL.sizes} width={MODEL.w} height={MODEL.h} fetchpriority="high" decoding="async"
            alt={t.bannerAlt || 'A model in a blush-pink embroidered saree'} />
        </picture>
      </figure>

      <span className="hf-petals" aria-hidden="true">
        {PETALS.map(([l, s, d, o, dx, r, a], i) => (
          <i key={i} style={{ left: l + '%', '--s': s + 'px', '--d': d + 's', '--o': o + 's', '--dx': dx + 'px', '--r': r + 'deg', '--a': a }}><b /></i>
        ))}
      </span>

      {/* phones: soft silk waves along the foot, navy over blush */}
      <svg className="hf-silk" viewBox="0 0 400 80" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 34C70 8 130 58 210 40s130-34 190-14v54H0Z" fill="#f0cfc3" opacity=".75" />
        <path d="M0 52c60-22 120 14 190 6s120-30 210-10v32H0Z" fill="#e7b8aa" opacity=".6" />
        <path d="M0 62c50-14 110 8 170 8 70 0 120-26 230-16v26H0Z" fill="#1f2a4e" opacity=".9" />
      </svg>
      <div className="hf-copy">
        <span className="hf-badge"><i aria-hidden="true" />{noYear(t.bannerEyebrow)}</span>
        <Title id="wb-h" className="hf-title">{lines.map((l, i) => <span key={i}>{l}</span>)}</Title>
        <span className="hf-orn" aria-hidden="true"><i /><Lotus /><i /></span>
        <p className="hf-desc">{t.bannerDesc}</p>
        {t.bannerSub && <p className="hf-sub">{t.bannerSub}</p>}
        <div className="hf-acts">
          <Link className="hf-btn" to="/shop" data-cursor="EXPLORE"><span>{t.bannerCta}</span><b aria-hidden="true">→</b></Link>
          <Link className="hf-link" to="/#enquiry" data-cursor="ENQUIRE">{t.bannerCta2}</Link>
        </div>
        <span className="hf-scroll" aria-hidden="true"><i />Scroll to discover <b>↓</b></span>
        <ul className="hf-trust">{TRUST.map(([label, icon, phoneIcon]) => <li key={label}><span className="hf-ic">{icon}</span><span className="hf-ic-p">{phoneIcon || icon}</span><span>{label}</span></li>)}</ul>
      </div>
    </section>
  );
}
