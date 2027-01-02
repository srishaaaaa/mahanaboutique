import { useEffect, useState } from 'react';
import TrendingBoard from '../components/TrendingBoard';
import ExportCsv from '../components/ExportCsv';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAccess } from '../lib/access';
import { RATIO, api, uploadImage } from '../lib/api';
import { useApp } from '../context/App';
import AdminShell, { Icon, TitleActions } from '../components/AdminShell';
import { FocusImage } from '../components/ProductPhotos';
import { Chips, PeriodFilter, inPeriod, istDay, usePeriod } from '../components/PeriodFilter';
import StaffOnly from '../components/StaffOnly';
import { shortMessage, useShop } from '../lib/waMessage';

// Guards admin screens: signed in AND staff. (The API enforces the role too; this only avoids a dead page.)
function useStaff() {
  const { user, authReady } = useApp(); const access = useAccess(user); const here = useLocation().pathname.replace(/\/$/, '');
  if (!authReady) return 'loading';
  if (!user) return 'login';
  if (['owner', 'admin'].includes(user.role)) return 'ok';
  if (!['cashier', 'inventory'].includes(user.role)) return 'denied';
  return !access.loaded ? 'loading' : access.can(here) ? 'ok' : 'denied';
}
function Gate({ state, children }) {
  if (state === 'loading') return <div className="page-pad"><p className="muted">Loading…</p></div>;
  if (state === 'login') return <Navigate to="/login" replace />;
  if (state === 'denied') return <StaffOnly />;
  return children;
}

// One single-image slot (hero model / story photo): preview, upload, reset.

// Which products are "Trending now" (up to 4, in order).

// Admin → Trending: just the four "Trending collections" pieces on the homepage.
export function AdminTrending() {
  const state = useStaff();
  return (
    <Gate state={state}>
      <AdminShell title="Trending collections" sub="Trending collections and Best Sellers shown on the homepage">
        <div className="adm"><TrendingBoard /></div>
      </AdminShell>
    </Gate>
  );
}

// Category cover photos (shown on the website). Lives on the Categories page.
export function CategoryCovers() {
  const { loadSite, loadCatalog, toast } = useApp();
  const [cats, setCats] = useState([]); const [cols, setCols] = useState([]); const [busy, setBusy] = useState(''); const [err, setErr] = useState();
  useEffect(() => { api('/admin/categories').then(setCats).catch(() => {}); api('/admin/collections').then(setCols).catch(() => {}) }, []);
  const refresh = () => { loadSite(); loadCatalog() };
  const run = async (key, fn, ok) => { setBusy(key); setErr(); try { await fn(); toast(ok); refresh() } catch (e) { setErr(e.message) } finally { setBusy('') } };
  const setCover = (kind, id) => async file => run(`${kind}${id}`, async () => { const up = await uploadImage(file, RATIO.cover); await api(`/admin/${kind}/${id}/image`, { method: 'PUT', body: { url: up.url } }); (kind === 'categories' ? setCats : setCols)(l => l.map(x => x.id === id ? { ...x, image: up.url } : x)) }, 'Cover updated.');
  const saveCoverFocus = (kind, id, pos) => run(`${kind}${id}`, async () => { await api(`/admin/${kind}/${id}/focus`, { method: 'PUT', body: { pos } }); (kind === 'categories' ? setCats : setCols)(l => l.map(x => x.id === id ? { ...x, pos } : x)) }, pos ? 'Position saved.' : 'Position reset.');
  const clearCover = (kind, id) => run(`${kind}${id}`, async () => { await api(`/admin/${kind}/${id}/image`, { method: 'PUT', body: { url: null } }); (kind === 'categories' ? setCats : setCols)(l => l.map(x => x.id === id ? { ...x, image: null } : x)) }, 'Cover removed.');
  return (
    <>
      {err && <p role="alert" className="err">{err}</p>}
        {[['Category covers', 'categories', cats]].map(([title, kind, rows]) => (
          <section key={kind} className="adm-block">
            <h2 className="serif adm-h2">{title}</h2>
            <p className="muted small">Click a photo on the part that must stay visible (a face, the zari border). The website frames the photo around that point.</p>
            <ul className="adm-covers">{rows.map(c => (
              <li key={c.id}>
                <div className="adm-cover">{(c.image || c.fallback) ? <FocusImage src={c.image || c.fallback} alt="" x={c.pos ? parseInt(c.pos, 10) : null} y={c.pos ? parseInt(c.pos.split('% ')[1], 10) : null} onPick={(x, y) => saveCoverFocus(kind, c.id, `${x}% ${y}%`)} /> : <i>Generated placeholder</i>}</div>
                <b>{c.name}</b>
                {!c.image && c.fallback && <span className="muted small">Showing a product photo</span>}
                {c.pos && <button className="link-u small" onClick={() => saveCoverFocus(kind, c.id, null)}>Reset position</button>}
                <div className="adm-act">
                  <label className="btn dark pill adm-file">{busy === `${kind}${c.id}` ? '…' : c.image ? 'REPLACE' : 'UPLOAD'}<input type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={e => { const f = e.target.files[0]; e.target.value = ''; f && setCover(kind, c.id)(f) }} /></label>
                  {c.image && <button className="danger" onClick={() => clearCover(kind, c.id)}>Remove</button>}
                </div>
              </li>))}</ul>
          </section>
        ))}
    </>
  );
}

export function AdminSubscribers() {
  const state = useStaff();
  const [rows, setRows] = useState(null); const [err, setErr] = useState(); const [q, setQ] = useState('');
  useEffect(() => { if (state === 'ok') api('/admin/subscribers').then(setRows).catch(e => setErr(e.message)) }, [state]);
  const remove = async s => { if (!confirm(`Remove ${s.email} from the list?`)) return; try { await api('/admin/subscribers/' + s.id, { method: 'DELETE' }); setRows(r => r.filter(x => x.id !== s.id)) } catch (e) { setErr(e.message) } };
  const day = d => new Date(d).toLocaleDateString('en-SG', { day: '2-digit', month: 'short', year: 'numeric' });
  const shown = (rows || []).filter(s => s.email.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Gate state={state}>
      <AdminShell title="Subscribers" sub="Emails left in the website footer. Export them to send your newsletter, and remove anyone who asks to stop.">
      <div className="adm">
        {err && <p role="alert" className="err">{err}</p>}
        <TitleActions><ExportCsv name="subscribers" header={['Email', 'Subscribed on']} rows={shown.map(s => [s.email, s.consented_at ? istDay(s.consented_at) : ''])} /></TitleActions>
        <section className="dpos-card sub-card">
          <div className="sub-top"><b>{rows ? `${rows.length} ${rows.length === 1 ? 'subscriber' : 'subscribers'}` : 'Loading…'}</b><input className="sub-q" value={q} onChange={e => setQ(e.target.value)} placeholder="Search email…" aria-label="Search email" /></div>
          {rows && !shown.length ? <p className="muted sub-none">{rows.length ? 'No email matches.' : 'Nobody has subscribed yet.'}</p> : shown.length > 0 && (
            <div className="dpos-tw"><table><thead><tr><th>Email</th><th>Subscribed on</th><th className="r">Remove</th></tr></thead>
              <tbody>{shown.map(s => <tr key={s.id}><td><a href={'mailto:' + s.email}><b>{s.email}</b></a></td><td>{day(s.consented_at)}</td>
                <td className="r"><span className="dpos-rowact"><button type="button" className="ra del" title="Remove" aria-label={`Remove ${s.email}`} onClick={() => remove(s)}><Icon n="x" size={16} /></button></span></td></tr>)}</tbody></table></div>)}
        </section>
      </div>
      </AdminShell>
    </Gate>
  );
}

export function AdminEnquiries() {
  const shop = useShop();
  const state = useStaff();
  const [rows, setRows] = useState(null); const [err, setErr] = useState(); const [per, setPer] = usePeriod('all'); const [st, setSt] = useState('all');
  useEffect(() => { if (state === 'ok') api('/admin/enquiries').then(setRows).catch(e => setErr(e.message)) }, [state]);
  const remove = async e => { if (!confirm(`Delete the enquiry from ${e.name}?`)) return; try { await api('/admin/enquiries/' + e.id, { method: 'DELETE' }); setRows(r => r.filter(x => x.id !== e.id)) } catch (x) { setErr(x.message) } };
  const setStatus = async (id, status) => { try { await api('/admin/enquiries/' + id, { method: 'PATCH', body: { status } }); setRows(r => r.map(x => x.id === id ? { ...x, status } : x)) } catch (e) { setErr(e.message) } };
  return (
    <Gate state={state}>
      <AdminShell title="Enquiries" sub="Enquiries sent from the website. Call or WhatsApp the customer, then mark the enquiry as contacted or closed.">
      <div className="adm">
        {err && <p role="alert" className="err">{err}</p>}
        {!rows && !err && <p className="muted">Loading…</p>}
        <TitleActions><ExportCsv name="enquiries" header={['Name', 'Type', 'Phone', 'Email', 'Business', 'Interested in', 'Quantity', 'Message', 'Status', 'Date']} rows={(rows || []).filter(e => inPeriod(e.created_at, per) && (st === 'all' || e.status === st)).map(e => [e.name, e.kind, e.phone || '', e.email || '', e.business || '', e.interest || '', e.quantity || '', e.message || '', e.status, e.created_at ? istDay(e.created_at) : ''])} /></TitleActions>
        <div className="dpos-bar-tools"><Chips label="Status" value={st} onChange={setSt} options={[['all', 'All'], ['new', 'New'], ['contacted', 'Contacted'], ['closed', 'Closed']]} /><PeriodFilter value={per} onChange={setPer} /></div>
        {rows && !rows.some(e => inPeriod(e.created_at, per) && (st === 'all' || e.status === st)) && <p className="muted">No enquiries here.</p>}
        {rows?.some(e => inPeriod(e.created_at, per) && (st === 'all' || e.status === st)) && <section className="dpos-card eq-card"><div className="dpos-tw"><table className="eq-tbl">
          <thead><tr><th>Name</th><th>Type</th><th>Contact</th><th>Interested in</th><th>Message</th><th>Status</th><th className="r">Actions</th></tr></thead>
          <tbody>{rows?.filter(e => inPeriod(e.created_at, per) && (st === 'all' || e.status === st)).map(e => (
            <tr key={e.id}>
              <td><b>{e.name}</b>{e.is_sample && <span className="eq2-sample">sample</span>}<small className="eqt-sub">{new Date(e.created_at).toLocaleString('en-SG', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></td>
              <td><span className={`eq2-kind ${e.kind}`}>{e.kind}</span></td>
              <td><a href={'tel:' + e.phone.replace(/[^+\d]/g, '')}>{e.phone}</a>{e.email && <small className="eqt-sub"><a href={'mailto:' + e.email}>{e.email}</a></small>}</td>
              <td className="eqt-int"><b>{e.interest || '—'}</b>{(e.business || e.quantity) && <small className="eqt-sub">{[e.business, e.quantity && `Qty ${e.quantity}`].filter(Boolean).join(' · ')}</small>}</td>
              <td className="eqt-msg" title={e.message || ''}><span>{e.message || '—'}</span></td>
              <td><select className={`eq2-st ${e.status}`} value={e.status} aria-label={`Status for enquiry from ${e.name}`} onChange={ev => setStatus(e.id, ev.target.value)}>{[['new', 'New'], ['contacted', 'Contacted'], ['closed', 'Closed']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
              <td className="r"><span className="dpos-rowact">
                <a className="ra wa" title="WhatsApp" aria-label={`WhatsApp ${e.name}`} href={`https://api.whatsapp.com/send?phone=${(() => { const d = e.phone.replace(/\D/g, '').slice(-8); return d.length === 8 ? '65' + d : d })()}&text=${encodeURIComponent(shortMessage(shop, e.name, [`Thank you for your enquiry${e.interest ? ` about *${e.interest}*` : ''} 😊`, `${e.kind === 'wholesale' ? '📦 We will share our wholesale catalogue and prices' : '🛍️ We will share the details and pictures'} with you here.`, ...(e.quantity ? [`🔢 *Quantity:* ${e.quantity}`] : []), '', '💬 Reply to this message any time with your questions.']))}`} target="_blank" rel="noopener noreferrer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 0 1-11.9 7L4 20l1.1-4A8 8 0 1 1 20 12Z" /></svg></a>
                <a className="ra eye" title="Call" aria-label={`Call ${e.name}`} href={'tel:' + e.phone.replace(/[^+\d]/g, '')}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg></a>
                <button type="button" className="ra del" title="Delete" aria-label={`Delete enquiry from ${e.name}`} onClick={() => remove(e)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 3h4M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg></button>
              </span></td>
            </tr>))}</tbody></table></div></section>}
      </div>
      </AdminShell>
    </Gate>
  );
}

export function AdminSample() {
  const state = useStaff();
  const { toast, loadCatalog, loadSite } = useApp();
  const [c, setC] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState();
  const load = () => api('/admin/sample-data').then(setC).catch(e => setErr(e.message));
  useEffect(() => { if (state === 'ok') load() }, [state]);
  const purge = async () => {
    if (!confirm('Permanently delete ALL sample products, sample reviews and sample enquiries?\n\nYour own products, reviews and enquiries are not touched. This cannot be undone.')) return;
    setBusy(true); setErr();
    try { const r = await api('/admin/sample-data', { method: 'DELETE' }); toast(`Removed ${r.removed.products} products, ${r.removed.reviews} reviews and ${r.removed.enquiries} enquiries.`); await load(); loadCatalog(); loadSite() }
    catch (e) { setErr(e.message) } finally { setBusy(false) }
  };
  const total = c ? c.products + c.reviews + c.enquiries : 0;
  return (
    <Gate state={state}>
      <AdminShell title="Sample data">
      <div className="adm">
        <p className="muted adm-help">The demo catalogue, reviews and enquiries are here so the site looks complete while you set it up. Delete them one at a time from <Link className="link-u" to="/admin/billing/inventory">Products &amp; images</Link>, <Link className="link-u" to="/admin/reviews">Reviews</Link> and <Link className="link-u" to="/admin/enquiries">Enquiries</Link>, or remove everything at once below. Only items marked <span className="adm-sample">sample</span> are ever removed here.</p>
        {err && <p role="alert" className="err">{err}</p>}
        {!c && !err && <p className="muted">Loading…</p>}
        {c && (
          <div className="adm-card" style={{ maxWidth: 640 }}>
            <ul className="adm-counts">
              <li><strong>{c.products}</strong><span>sample products</span></li>
              <li><strong>{c.reviews}</strong><span>sample reviews</span></li>
              <li><strong>{c.enquiries}</strong><span>sample enquiries</span></li>
            </ul>
            <p className="muted small">{c.allProducts - c.products} of your own products are not affected.</p>
            <button className="adm-del big" onClick={purge} disabled={busy || total === 0}>{busy ? 'DELETING…' : total === 0 ? 'NO SAMPLE DATA LEFT' : 'DELETE ALL SAMPLE DATA'}</button>
          </div>
        )}
      </div>
      </AdminShell>
    </Gate>
  );
}
