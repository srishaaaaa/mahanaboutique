import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useApp } from '../context/App';
import { Magnetic, Reveal } from '../components/Motion';
import FeaturedCollections from '../components/FeaturedCollections';
import Ticker from '../components/Ticker';
import FlagShelf from '../components/FlagShelf';
import WeddingBanner from '../components/WeddingBanner';
import CategoryCircles from '../components/CategoryCircles';
import CustomerReviews from '../components/CustomerReviews';
import EnquirySection from '../components/EnquirySection';
import InstagramStrip from '../components/InstagramStrip';
import StoreLocationMap from '../components/StoreLocationMap';
import ServiceHighlights from '../components/ServiceHighlights';
import HomeFx from '../components/HomeFx';
import * as Phone from '../components/PhoneHome';
import { useMedia } from '../lib/hooks';
import { Eyebrow, Divider } from '../components/NightParts';
import { useSiteText } from '../lib/siteText';
import { scrollToEl } from '../components/SmoothScroll';
import { brand, media } from '../config/content';

// Shop Story: the boutique's story beside a photograph, on a deep navy panel. The wording lives in config/content.js.
function Story() {
  const { site } = useApp();
  const t = useSiteText();
  const b = site.branding || {};
  return (
    <section className="d-story3" id="story" aria-labelledby="story-h">
      <Reveal className="d-story3-card">
        <img className="d-story3-img" style={{ objectPosition: '50% 30%' }} src="/images/story-saree.jpg" alt="A woman in a navy silk saree with a wide gold zari border, a pink rose in her hair" loading="lazy" width="736" height="920" />
        <svg className="d-story3-arch" viewBox="0 0 400 520" fill="none" stroke="currentColor" strokeWidth="1.1" aria-hidden="true">
          <path d="M40 520V230c0-26 14-40 32-46 8-20 22-30 42-28 10-20 28-28 46-24 8-16 22-22 40-22s32 6 40 22c18-4 36 4 46 24 20-2 34 8 42 28 18 6 32 20 32 46v290" />
          <path d="M72 520V240c0-20 10-30 26-36 6-16 18-22 34-20 8-16 22-22 38-18 6-12 18-18 30-18s24 6 30 18c16-4 30 2 38 18 16-2 28 4 34 20 16 6 26 16 26 36v280" opacity=".55" />
        </svg>
        <div className="d-story3-panel">
          <span className="d-story3-logo"><b>MAHANA BOUTIQUE & TAILORS</b></span>
          <h2 id="story-h" className="d-story3-h">{t.storyTitle}</h2><span className="d-story3-orn" aria-hidden="true"><i /></span>
          {t.story.map((p, i) => <p key={i} className="d-story3-p">{p}</p>)}
          <Magnetic><Link to="/about" className="d-story3-link" data-cursor="DISCOVER">Discover more <span aria-hidden="true">→</span></Link></Magnetic>
        </div>
      </Reveal>
    </section>
  );
}

function Details() {
  if (!media.details.length) return null; // appears only when genuine close-up photography is configured
  return (
    <section className="nx nx-details" aria-labelledby="det-h">
      <div className="nx-in">
        <Reveal className="nx-head center"><Eyebrow>A WORLD OF DETAILS</Eyebrow><h2 id="det-h" className="nx-h">Texture, thread, finish.</h2><Divider /></Reveal>
        <div className="nd-grid">{media.details.map((d, i) => <Reveal key={d.src} delay={i * 0.06}><img src={d.src} alt={d.alt} loading="lazy" /></Reveal>)}</div>
      </div>
    </section>
  );
}

// Order: hero → ticker → trending → editorial → categories → reviews →
// Instagram reels → shop story → live map → enquiries/contact → footer.
export default function Home() {
  const { hash } = useLocation();
  const phone = useMedia('(max-width: 699px)'); // phones get their own sections (components/PhoneHome.jsx)

  // "Shop Story" and "Contact" in the menu are in-page links: scroll to them once the page has transitioned in.
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => scrollToEl(document.getElementById(hash.slice(1))), 650);
    return () => clearTimeout(t);
  }, [hash]);

  if (phone) return (
    <div className="home d-home">
      <WeddingBanner hero />
      <Phone.PhoneBanner />
      <Ticker />
      <Phone.FeaturedCollections />
      <Phone.BestSellers />
      <Phone.EditorialSection />
      <Phone.CategoryCircles />
      <Details />
      <Phone.ServiceHighlights />
      <Story />
      <CustomerReviews />
      <InstagramStrip />
      <Phone.StoreLocationMap />
      <Phone.EnquirySection />
    </div>
  );
  return (
    <div className="home">
      <HomeFx />
      <WeddingBanner hero />
      <Ticker />
      <FeaturedCollections />
      <FlagShelf flag="best" id="best-sellers" />
      <CategoryCircles />
      <Details />
      <ServiceHighlights />
      <Story />
      <CustomerReviews />
      <InstagramStrip />
      <StoreLocationMap />
      <EnquirySection />
    </div>
  );
}
