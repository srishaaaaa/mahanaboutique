import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useApp } from '../context/App';
import { useReduced } from '../lib/hooks';
import { usePointerVars } from '../lib/usePointerVars';
import { api, apiRetry } from '../lib/api';
import { inr } from '../lib/format';
import { telLink, waLink } from '../lib/contact';
import { useSiteText } from '../lib/siteText';
import { Magnetic, Reveal } from './Motion';
import { ProductMedia } from './ProductCard3D';
import EditorialTypography from './hero/EditorialTypography';
import { Emblem } from './Wordmark';
import { openState } from './StoreLocationMap';

// The home page on phones: the sections of the reference shop, in its order and sizes. Wording, photos and picks
// come from the same admin screens as the wide home page. Styles: phonehome.css (class names start with d-).

const rise = d => ({ initial: { opacity: 0, y: 24 }, transition: { duration: 0.9, delay: d, ease: [0.22, 1, 0.36, 1] } });

// The same photograph as the wide-screen banner (Admin → Storefront images → Banner model).
const HERO_FALLBACK = '/images/banner-model.webp';

function HeroPhoto({ src, alt, pos }) {
  const [ok, setOk] = useState(false);
  return <img src={src} alt={alt} fetchpriority="high" decoding="async" className={ok ? 'is-in' : ''} style={{ objectPosition: pos || '50% 18%' }} onLoad={() => setOk(true)} ref={el => { if (el && el.complete && el.naturalWidth && !ok) setOk(true) }} />;
}

function BoutiqueHero() {
  const { entered, site } = useApp();
  const reduced = useReduced();
  const ref = useRef();
  usePointerVars(ref, !reduced);
  const show = entered; // entrance waits for the intro to finish
  const b = site.branding || {};
  const t = useSiteText();
  const lines = String(t.bannerTitle).split("\n");
  const anim = d => ({ ...rise(d), animate: show ? { opacity: 1, y: 0 } : undefined });

  return (
    <section ref={ref} className="d-bh" data-hero aria-label="MAHANA BOUTIQUE & TAILORS">
      <span className="d-bh-petals" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</span>
      <div className="d-bh-wrap">

        <div className="d-bh-panel">
          <motion.p className="d-bh-pill" {...anim(0.1)}><i aria-hidden="true" />{t.bannerEyebrow}</motion.p>
          <div className="d-bh-headline">
            <EditorialTypography lines={lines} show={show} className="d-bh-h" label={lines.join(" ")} />
            <i className="d-bh-spark s1" aria-hidden="true" /><i className="d-bh-spark s2" aria-hidden="true" />
          </div>
          <div className="d-bh-row">
          <div className="d-bh-col">
          <motion.p className="d-bh-desc" {...anim(0.7)}>{t.bannerDesc}</motion.p>
          <motion.div className="d-bh-cta" {...anim(0.9)}>
            <Magnetic strength={0.2}><Link className="d-bh-btn" to="/shop" data-cursor="EXPLORE"><span>{t.bannerCta}</span><b aria-hidden="true"><i>→</i></b></Link></Magnetic>
            <Link className="d-bh-link" to="/#enquiry" data-cursor="ENQUIRE">{t.bannerCta2}</Link>
          </motion.div>
          </div>

          </div>
          <ul className="d-bh-feats">
            <li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.3l-5.2 2.8 1-5.8L3.5 9.2l5.9-.9z" /></svg>Premium Quality</li>
            <li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d="M2.5 6.5h11v9h-11zM13.5 9.5h4.2l3 3.2v2.8h-7.2" /><circle cx="7" cy="17" r="1.8" /><circle cx="17" cy="17" r="1.8" /></svg>Trusted Worldwide</li>
            <li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.4 3.1 8 7.5 9.5 4.4-1.5 7.5-5.1 7.5-9.5V6z" /><path d="m9 12 2.2 2.2L15.5 10" /></svg>Timeless Designs</li>
          </ul>
          <div className="d-bh-tint" aria-hidden="true" />
        </div>

        <motion.figure className="d-bh-model has-photo" initial={{ opacity: 0, y: 40 }} animate={show ? { opacity: 1, y: 0 } : undefined} transition={{ duration: 1.1, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}>
          <span className={`d-bh-arch ${site.status === 'loading' ? 'skel' : ''}`}>
            {site.status === 'loading' ? null : <HeroPhoto src={b.bannerModel || HERO_FALLBACK} alt={t.bannerAlt} pos={b.bannerModel ? b.bannerModelPos : '50% 0%'} />}
          </span>
        </motion.figure>
      </div>
    </section>
  );
}

// "Shop now" banner under the hero.
function PhoneBanner() {
  return (
    <section className="d-phx" aria-label="Shop now">
      <Link to="/shop" className="d-phx-banner"><span className="d-phx-bt">Elegance in<br />every drape</span><span className="d-phx-bb">SHOP NOW <span aria-hidden="true">→</span></span></Link>
    </section>
  );
}

const LIMIT = 4;

function Item({ p, i }) {
  const { addToBag, setQuick, toast, wish, toggleWish, site } = useApp();
  const [busy, setBusy] = useState(false);
  const out = p.stock < 1, liked = wish.includes(p.slug);
  const enquire = waLink(site.store?.whatsapp || site.store?.phone, `Hello MAHANA BOUTIQUE & TAILORS, I would like to enquire about "${p.name}" (${inr(p.price)}).`);
  // One purchasable variant adds straight to the bag; otherwise the size picker (quick view) opens first.
  const add = async () => {
    if (!p.single_variant) return setQuick(p);
    setBusy(true);
    if (await addToBag({ variantId: p.single_variant })) toast(`${p.name} added to your bag.`);
    setBusy(false);
  };
  return (
    <li className={`d-cu-item cu-${i}`}>
      <div className="d-cu-photo">
        <Link to={`/product/${p.slug}`} data-cursor="VIEW" aria-label={`${p.name}, ${inr(p.price)}`}><ProductMedia p={p} priority={i < 3} /></Link>
        <button className={`d-cu-heart ${liked ? 'on' : ''}`} onClick={() => toggleWish(p.slug, p.name)} aria-pressed={liked} aria-label={liked ? `Remove ${p.name} from wishlist` : `Save ${p.name} to wishlist`}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill={liked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.3A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.6c0 5.7-7.5 10.3-7.5 10.3Z" /></svg>
        </button>
        {out && <span className="d-cu-out">SOLD OUT</span>}
      </div>
      <div className="d-cu-meta">
        <Link to={`/product/${p.slug}`} className="d-cu-name">{p.name}</Link>
        {p.material && <span className="d-cu-mat">{p.material}</span>}
        <div className="d-cu-row">
          {!out
            ? <button className="d-cu-pill" onClick={add} disabled={busy} aria-label={p.single_variant ? `Add ${p.name} to bag for ${inr(p.price)}` : `Choose a size for ${p.name}, ${inr(p.price)}`}><b aria-hidden="true">+</b> {inr(p.price)}</button>
            : <span className="d-cu-pill off">{inr(p.price)}</span>}
          {enquire && <a className="d-cu-enq" href={enquire} target="_blank" rel="noopener noreferrer" aria-label={`Enquire about ${p.name} on WhatsApp`}>ENQUIRE</a>}
        </div>
      </div>
    </li>
  );
}

// Trending collections: only the products the admin picked (Admin → Storefront images → Homepage picks → Trending collections), in that order.
// Until something is picked, the products flagged as featured are shown.
function FeaturedCollections() {
  const { catalog, loadCatalog, site } = useApp();
  const t = useSiteText();
  const picks = site.homepage?.trending;
  const key = (picks || []).join(',');
  const [picked, setPicked] = useState(null);

  useEffect(() => {
    if (!key) { setPicked(null); return }
    let dead = false;
    apiRetry(`/products?slugs=${encodeURIComponent(key)}&limit=48`).then(d => {
      if (dead) return;
      const by = Object.fromEntries(d.items.map(p => [p.slug, p]));
      setPicked(key.split(',').map(s => by[s]).filter(Boolean));
    }).catch(() => !dead && setPicked(null));
    return () => { dead = true };
  }, [key]);

  const waiting = site.status === 'loading' || (key && picked === null);
  const items = waiting ? [] : (key ? picked : catalog.featured).slice(0, LIMIT);

  return (
    <section className="d-cu" id="collection" aria-labelledby="edit-h">
      <div className="d-cu-in">
        <Reveal className="d-cu-head">
          <div>
            <p className="d-cu-label"><i aria-hidden="true" />{t.trendingEyebrow}</p>
            <h2 id="edit-h">{t.trendingTitle}</h2>
            <p className="d-cu-sub">{t.trendingSub}</p>
          </div>
          <Link className="d-cu-all" to="/shop?category=sarees" data-cursor="VIEW">VIEW ALL →</Link>
        </Reveal>

        {items.length > 0 && (
          <motion.ul key={key || 'featured'} className="d-cu-grid" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
            {items.map((p, i) => <Item key={p.id} p={p} i={i} />)}
          </motion.ul>
        )}
        {catalog.status === 'error' && <p className="d-cu-empty">The collection could not be loaded right now. <button className="btn pill" onClick={loadCatalog}>TRY AGAIN</button></p>}
        {!waiting && catalog.status === 'ready' && !items.length && <p className="d-cu-empty">New arrivals are being prepared. Please return soon.</p>}
      </div>
    </section>
  );
}

// Best Sellers section on the home page, right after Trending collections.
function BestSellers() {
  const t = useSiteText();
  const [items, setItems] = useState([]);
  // Flagged pieces first (Admin → Inventory → Edit product), else the top sellers; a new shop with neither still shows its newest pieces here.
  useEffect(() => {
    let dead = false;
    apiRetry('/products?flag=best&limit=4')
      .then(d => d.items.length ? d : apiRetry('/products?sort=newest&limit=4'))
      .then(d => !dead && setItems(d.items)).catch(() => {});
    return () => { dead = true };
  }, []);
  if (!items.length) return null;
  return (
    <section className="d-cu" id="best-sellers" aria-labelledby="best-h">
      <div className="d-cu-in">
        <Reveal className="d-cu-head">
          <div><p className="d-cu-label"><i aria-hidden="true" />{t.bestEyebrow}</p><h2 id="best-h">{t.bestTitle}</h2><p className="d-cu-sub">{t.bestSub}</p></div>
          <Link className="d-cu-all" to="/shop?flag=best" data-cursor="VIEW">VIEW ALL →</Link>
        </Reveal>
        <ul className="d-cu-grid">{items.map((p, i) => <Item key={p.id} p={p} i={i} />)}</ul>
      </div>
    </section>
  );
}

// Asymmetric editorial band: a tall photograph beside a carefully set text block.
function EditorialSection() {
  const { site } = useApp();
  const b = site.branding || {};
  return (
    <section className="d-ed" aria-labelledby="ed-h">
      <div className="d-ed-in">
        <Reveal className="d-ed-photo">
          <img src={b.editorialImage || '/images/hero-side-1.jpg'} style={b.editorialPos ? { objectPosition: b.editorialPos } : undefined} alt={b.editorialAlt || 'A model in a crimson Banarasi saree with a gold border'} loading="lazy" />
        </Reveal>
        <Reveal className="d-ed-copy" delay={0.1}>
          <p className="d-ed-label"><i aria-hidden="true" />MAHANA BOUTIQUE &amp; TAILORS</p>
          <h2 id="ed-h">TRADITION,<br />WOVEN INTO<br />EVERY THREAD.</h2>
          <p className="d-ed-p">Sarees, lehengas, salwar suits and custom tailoring from Mahana Boutique &amp; Tailors. Explore styles, colours and designs for every occasion.</p>
          <hr />
          <ul className="d-ed-facts"><li><strong>ALL KINDS</strong><span>of sarees</span></li><li><strong>EVERY</strong><span>occasion</span></li></ul>
          <div className="d-ed-cta"><Link className="d-bh-btn" to="/shop?category=sarees" data-cursor="SHOP"><span>BROWSE SAREES</span><b aria-hidden="true"><i>→</i></b></Link><Link className="d-bh-link" to="/#enquiry" data-cursor="ENQUIRE">ENQUIRE NOW</Link></div>
        </Reveal>
      </div>
    </section>
  );
}

const CAT_SORTS = { pieces: ['Most pieces', (a, b) => b.product_count - a.product_count], az: ['A to Z', (a, b) => a.name.localeCompare(b.name)] };

// Featured categories as tall photo cards with a label plate. Built from the real categories: the photo is the
// category cover from Admin → Storefront images, else the lead product's photo, else a generated placeholder.
function CategoryCircles() {
  const { catalog, site } = useApp();
  const chosen = site.homepage?.categories || [];
  const [sort, setSort] = useState('pieces');
  const [all, setAll] = useState(false);
  const live = catalog.categories.filter(c => c.product_count > 0);
  const cats = chosen.length ? chosen.map(s => live.find(c => c.slug === s)).filter(Boolean) : live.sort(CAT_SORTS[sort][1]);
  if (!cats.length) return null;
  const shown = all ? cats : cats.slice(0, 4);
  return (
    <section className="d-cc" aria-labelledby="cc-h">
      <div className="d-cc-bar">
        <Reveal><h2 id="cc-h" className="d-cc-title">FEATURED CATEGORIES</h2></Reveal>
        {!chosen.length && <label className="d-cc-sort"><span className="sr">Sort categories</span>
          <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort categories">{Object.entries(CAT_SORTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>}
      </div>
      <ul className="d-cc-grid">
        {shown.map((c, i) => (
          <Reveal as="li" key={c.slug} delay={(i % 4) * 0.07}>
            <Link to={`/shop?category=${c.slug}`} className="d-cc-card" data-cursor="VIEW" aria-label={`${c.name}, ${c.product_count} pieces`}>
              <span className="d-cc-photo"><ProductMedia p={{ slug: c.slug, name: c.name, image: c.image_url || c.cover_image, image_pos: c.image_pos }} view={i % 4} /></span>
              <span className="d-cc-go" aria-hidden="true">↗</span>
              <span className="d-cc-plate"><strong>{c.name}</strong><em>{c.product_count} {c.product_count === 1 ? 'piece' : 'pieces'}</em></span>
            </Link>
          </Reveal>
        ))}
      </ul>
      {cats.length > 4 && <div className="d-cc-more"><button className="btn dark pill" onClick={() => setAll(v => !v)}>{all ? 'SHOW FEWER' : `VIEW ALL ${cats.length} CATEGORIES`}</button></div>}
    </section>
  );
}

const I = ({ children }) => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const Shield = () => <I><path d="M12 3 5 6v5c0 4.4 2.8 8.2 7 10 4.2-1.8 7-5.6 7-10V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></I>;
const Truck = () => <I><path d="M3 6h11v10H3z" /><path d="M14 9h4l3 3v4h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></I>;
const Clock = () => <I><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></I>;
const User = () => <I><circle cx="12" cy="8.5" r="3.6" /><path d="M5 20c.9-3.6 3.8-5.2 7-5.2s6.1 1.6 7 5.2" /></I>;

// Only statements that are true of how this store works. Shipping figures come from the database.
function ServiceHighlights() {
  const [dinfo, setDinfo] = useState(null);
  useEffect(() => { api('/delivery-info').then(setDinfo).catch(() => {}) }, []);
  const shipText = dinfo?.landingText || 'Careful packing and delivery to your door, anywhere in Singapore. Shipping is shown in your bag before you pay.';
  const items = [
    [<Shield key="s" />, 'Secure payment', 'Pay safely online. Your payment is confirmed before your order is placed.'],
    [<Truck key="t" />, 'Delivery across Singapore', shipText],
    [<Clock key="c" />, 'Kept aside for you', 'Your pieces are set aside while you check out, so they are still there when you pay.'],
    [<User key="u" />, 'Saved for you', 'Sign in to keep your bag and wishlist with you on every device.'],
  ];
  return (
    <section className="d-svc" aria-label="Why shop with MAHANA">
      <ul className="d-svc-grid">
        {items.map(([icon, title, body], i) => (
          <Reveal as="li" key={title} delay={i * 0.07} className="d-svc-item">
            <span className="d-svc-ico">{icon}</span>
            <h3>{title}</h3>
            <p>{body}</p>
          </Reveal>
        ))}
      </ul>
    </section>
  );
}

// Boutique location, hours and contact from the admin-managed store settings. If nothing has been configured,
// a tasteful placeholder is shown instead of a made-up pin.
function StoreLocationMap() {
  const { site, loadSite } = useApp();
  const { store, map } = site;
  const state = useMemo(() => openState(store), [store]);
  if (site.status === 'loading') return null;
  if (site.status === 'error') return (
    <section className="d-studio ivory-sec" aria-labelledby="st-h"><div className="d-studio-card"><div className="d-studio-info">
      <p className="eyebrow">VISIT US</p><h2 id="st-h" className="serif">OUR<br />BOUTIQUE</h2>
      <p role="alert" className="muted">The boutique location could not be loaded right now.</p>
      <button className="btn solid pill" onClick={loadSite}>TRY AGAIN</button></div><div className="d-studio-map"><div className="d-map-placeholder" aria-hidden="true"><Emblem size={120} /></div></div></div></section>
  );
  const configured = !!map;
  const lines = store?.address?.length ? store.address : null;
  const tel = store?.phone && `tel:${store.phone.replace(/[^+\d]/g, '')}`;
  return (
    <section className="d-studio ivory-sec" aria-labelledby="st-h">
      <div className="d-studio-card">
        <Reveal className="d-studio-info">
          <p className="eyebrow">VISIT US</p>
          <h2 id="st-h" className="serif">OUR<br />BOUTIQUE</h2>
          <p className="d-studio-lead">Experience {store?.name || 'MAHANA'} in person. Explore the collections, meet our stylists and discover exclusive pieces.</p>
          {configured ? (
            <>
              {lines && <p className="d-studio-row"><Ico><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.4" /></Ico><span><strong>{lines[0]}</strong>{lines.length > 1 && <span>{lines.slice(1).join(', ')}</span>}</span></p>}
              {store.hours && <p className="d-studio-row"><Ico><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Ico><span><strong>{store.hours.label}</strong>{state && <span className={state.open ? 'is-open' : ''}>{state.text}</span>}</span></p>}
              <div className="d-studio-cta">
                <a className="btn solid pill" href={map.directionsUrl} target="_blank" rel="noopener noreferrer" data-cursor="GO">GET DIRECTIONS →</a>
                {tel ? <a className="btn pill" href={tel}><Ico><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" /></Ico> CALL STORE</a>
                  : store.email ? <a className="btn pill" href={`mailto:${store.email}`}>EMAIL US</a> : null}
              </div>
            </>
          ) : (
            <>
              <p className="muted">Our boutique location and opening hours will be shared here soon.</p>
              {store?.email && <a className="btn pill" href={`mailto:${store.email}`}>CONTACT US</a>}
            </>
          )}
        </Reveal>
        <div className="d-studio-map">
          {configured
            ? <iframe title={`Map showing ${store.name}`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen src={map.embedUrl} />
            : <div className="d-map-placeholder" role="img" aria-label="Boutique location to be announced"><Emblem size={120} /><span className="eyebrow">Location to be announced</span></div>}
          {configured && <svg className="d-map-pin" width="42" height="56" viewBox="0 0 40 54" aria-hidden="true"><path d="M20 0C9 0 0 8.7 0 19.5 0 33 20 54 20 54s20-21 20-34.5C40 8.7 31 0 20 0Z" fill="#1c284f" /><circle cx="20" cy="19.5" r="7" fill="#F5F0E8" /></svg>}
          {configured && <div className="d-map-here" aria-hidden="true"><span>SHOP IS HERE</span></div>}
          {configured && <a className="d-map-open" href={map.placeUrl || map.directionsUrl} target="_blank" rel="noopener noreferrer">OPEN IN MAPS ↗</a>}
          {configured && (
            <div className="d-map-card">
              <div className="d-map-card-top">
                <span className="d-pin-badge" aria-hidden="true"><Ico><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.4" /></Ico></span>
                <div><strong>{store.name}</strong><span className="muted small">{lines ? lines[lines.length - 1].split(',').slice(-3, -1).join(',').trim() || lines[lines.length - 1] : 'Tap for directions'}</span></div>
                {state && <span className={`d-status ${state.open ? 'open' : ''}`}><i aria-hidden="true" />{state.open ? 'OPEN' : 'CLOSED'}</span>}
              </div>
              <div className="d-map-card-bot"><span className="small">{state?.text || (lines ? lines[0] : '')}</span><a href={map.directionsUrl} target="_blank" rel="noopener noreferrer">DIRECTIONS →</a></div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

const Ico = ({ children }) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const EMPTY = { name: '', business: '', phone: '', email: '', interest: '', quantity: '', message: '', website: '' };

// Enquiries. Submissions are saved to the database for staff to follow up (Admin → Enquiries).
// The WhatsApp button is an alternative that opens a prefilled message; nothing is sent until the visitor sends it.
function EnquirySection() {
  const { site } = useApp();
  const t = useSiteText();
  const { store, social, map } = site;
  const [f, setF] = useState(EMPTY);
  const [state, setState] = useState({ s: 'idle', msg: '' });
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const wa = waLink(store?.whatsapp || store?.phone, `Hello MAHANA BOUTIQUE & TAILORS, I would like to enquire${f.interest ? ` (${f.interest})` : ''}.${f.name ? ` — ${f.name}` : ''}`);
  const tel = telLink(store?.phone), ig = social?.instagram?.url;

  async function submit(e) {
    e.preventDefault(); setState({ s: 'busy', msg: '' });
    try {
      await api('/enquiries', { method: 'POST', body: { kind: 'retail', ...f, business: '', quantity: '' } });
      setState({ s: 'ok', msg: `Thank you${f.name ? ', ' + f.name.split(' ')[0] : ''}. Your enquiry has been recorded and we will contact you on ${f.phone}.` }); setF(EMPTY);
    } catch (err) {
      setState({ s: 'error', msg: err.issues?.[0]?.message || (err.message === 'Validation failed' ? 'Please check the highlighted details.' : err.message) });
    }
  }

  return (
    <section className="d-eq" id="enquiry" aria-labelledby="eq-h">
      <div className="d-eq-in">
        <Reveal className="d-eq-info" id="contact">
          <p className="d-eq-label"><i aria-hidden="true" />{t.contactEyebrow}</p>
          <h2 id="eq-h">{String(t.contactTitle).split('\n').map((l, i, a) => <span key={i}>{l}{i < a.length - 1 && <br />}</span>)}</h2>
          <p className="d-eq-p">{t.contactSub}</p>
          <ul className="d-eq-links">
            {tel && <li><a href={tel}><Ico><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" /></Ico><span><b>Call</b>{store.phone}</span></a></li>}
            {wa && <li><a href={wa} target="_blank" rel="noopener noreferrer"><Ico><path d="M3 21l1.6-4.6A8.5 8.5 0 1 1 8 19.6z" /><path d="M9 9.5c.4 2 2.5 4 4.7 4.8l1.3-1.3-1.8-1-.9.7a4 4 0 0 1-1.9-1.9l.7-.9-1-1.8z" /></Ico><span><b>WhatsApp</b>Chat with us</span></a></li>}
            {store?.email && <li><a href={`mailto:${store.email}`}><Ico><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></Ico><span><b>Email</b>{store.email}</span></a></li>}
            {ig && <li><a href={ig} target="_blank" rel="noopener noreferrer"><Ico><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4.2" /></Ico><span><b>Instagram</b>@{social.instagram.handle || 'follow us'}</span></a></li>}
            {map && <li><a href={map.directionsUrl} target="_blank" rel="noopener noreferrer"><Ico><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.4" /></Ico><span><b>Visit</b>{store?.address?.length ? store.address.join(', ') : 'Get directions'}</span></a></li>}
          </ul>
        </Reveal>

        <Reveal className="d-eq-card" delay={0.1}>
          <form onSubmit={submit} noValidate>
            <div className="d-eq-grid">
              <label className="d-eq-f"><span>Your name *</span><input required value={f.name} onChange={set('name')} autoComplete="name" /></label>
              <label className="d-eq-f"><span>Phone *</span><input required type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" /></label>
              <label className="d-eq-f"><span>Email</span><input type="email" value={f.email} onChange={set('email')} autoComplete="email" /></label>
              <label className="d-eq-f"><span>Which saree are you looking for?</span><input value={f.interest} onChange={set('interest')} placeholder="e.g. silk, cotton, bridal" /></label>
              <label className="d-eq-f wide"><span>Message</span><textarea rows="3" value={f.message} onChange={set('message')} /></label>
              <label className="d-eq-hp" aria-hidden="true">Website<input tabIndex="-1" autoComplete="off" value={f.website} onChange={set('website')} /></label>
            </div>
            {state.msg && <p role={state.s === 'error' ? 'alert' : 'status'} className={`d-eq-msg ${state.s}`}>{state.msg}</p>}
            <div className="d-eq-actions">
              <button className="d-bh-btn" disabled={state.s === 'busy'}><span>{state.s === 'busy' ? 'SENDING…' : 'SEND ENQUIRY'}</span><b aria-hidden="true"><i>→</i></b></button>
              {wa && <a className="d-bh-link" href={wa} target="_blank" rel="noopener noreferrer">OR CONTINUE ON WHATSAPP</a>}
            </div>
          </form>
        </Reveal>
      </div>
    </section>
  );
}

export { BoutiqueHero, PhoneBanner, FeaturedCollections, BestSellers, EditorialSection, CategoryCircles, ServiceHighlights, StoreLocationMap, EnquirySection };
