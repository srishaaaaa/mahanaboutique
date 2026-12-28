import { Link } from 'react-router-dom';
import { useApp } from '../context/App';
import { telLink, waLink } from '../lib/contact';

// Shown to customers in place of the website while Admin → Settings → Website is switched off.
export default function StoreClosed() {
  const { site } = useApp();
  const s = site.store || {}, msg = site.flags?.offMessage;
  const ig = site.social?.instagram?.url;
  return (
    <main id="main" className="sc-page">
      <div className="sc-card">
        <img className="sc-logo" src={site.branding?.logo || '/logo.png'} alt={s.name || 'Mahana Boutique & Tailors'} onError={e => { e.currentTarget.style.display = 'none' }} />
        <p className="sc-eye">{s.name || 'Mahana Boutique & Tailors'}</p>
        <h1 className="sc-h">We are not currently taking orders</h1>
        <p className="sc-p">{msg || 'Our online store is resting for a little while. Please check back soon, or reach us directly below.'}</p>
        <div className="sc-acts">
          {(s.whatsapp || s.phone) && <a className="sc-btn" href={waLink(s.whatsapp || s.phone, 'Hello Mahana Boutique & Tailors')} target="_blank" rel="noopener noreferrer">WhatsApp us</a>}
          {s.phone && <a className="sc-btn ghost" href={telLink(s.phone)}>Call {s.phone}</a>}
          {ig && <a className="sc-btn ghost" href={ig} target="_blank" rel="noopener noreferrer">Instagram</a>}
        </div>
        {s.address?.length > 0 && <p className="sc-addr">{s.address.join(', ')}</p>}
        <Link className="sc-staff" to="/login">Staff sign in</Link>
      </div>
    </main>
  );
}
