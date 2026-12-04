import { useEffect, useMemo, useState } from 'react';
import ExportCsv from '../components/ExportCsv';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAccess } from '../lib/access';
import { useApp } from '../context/App';
import { waLink, invoiceUrl, WaIcon, DocIcon, EyeIcon, ReturnIcon, PencilIcon, FulfilControl, OrderQuick } from './PosOrders';
import ReturnModal from '../components/ReturnModal';
import { ShipModal } from '../components/EasyParcel';
import EditSaleModal from '../components/EditSaleModal';
import { InvoicePreview } from './InvoicePage';
import { api } from '../lib/api';
import { inr } from '../lib/format';
import AdminShell, { Icon } from '../components/AdminShell';
import { Chips, PeriodFilter, inPeriod, usePeriod } from '../components/PeriodFilter';
import { Stars } from '../components/CustomerReviews';
import StaffOnly from '../components/StaffOnly';

// Online-store admin panels (orders, reviews, users, store settings) in the shared admin layout. Authorization is enforced by the API.
const STATUSES = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];

function useGate() {
  const { user, authReady } = useApp(); const access = useAccess(user); const here = useLocation().pathname.replace(/\/$/, '');
  if (!authReady) return <div className="page-pad"><p className="muted">Loading…</p></div>;
  if (!user) return <Navigate to="/login" replace />;
  // cashiers and stock staff open it only if the owner / an admin has given them this page (Staff dashboard: who sees what)
  if (!['owner', 'admin'].includes(user.role)) { if (!['cashier', 'inventory'].includes(user.role) || (access.loaded && !access.can(here))) return <StaffOnly />; if (!access.loaded) return <div className="page-pad"><p className="muted">Loading…</p></div> }
  return null;
}
const Card = ({ children }) => <section className="dpos-card">{children}</section>;

// Eye button for a website order that has no bill yet (unpaid / cancelled): the same compact "Order Details" sheet, from the order itself.
function WebOrderDetails({ no, onClose }) {
  const [o, setO] = useState(null); const [err, setErr] = useState();
  useEffect(() => { api('/admin/orders/' + encodeURIComponent(no)).then(setO).catch(e => setErr(e.message)) }, [no]);
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k) }, [onClose]);
  const a = o?.address || {};
  const addr = [a.line1, a.line2, a.city, a.state, a.pin].filter(Boolean).join(', ');
  const st = o ? (o.paymentStatus === 'paid' ? 'Paid' : o.status === 'cancelled' ? 'Cancelled' : 'Unpaid') : '';
  return (
    <div className="dpos-modal" role="dialog" aria-modal="true" aria-label={`Order ${no}`} onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="dpos-sheet od">
        <div className="od-head"><div><h2>Order Details</h2><p>{no}</p></div><button type="button" aria-label="Close" onClick={onClose}>✕</button></div>
        {err && <p className="dpos-err" role="alert" style={{ margin: '14px 22px 0' }}>{err}</p>}
        {!o && !err ? <p className="od-load">Loading…</p> : o && <div className="od-body">
          <div className="od-grid">
            <div><small>Customer name</small><b>{a.name || '—'}</b></div>
            {a.phone && <div><small>Contact number</small><b>{a.phone}</b></div>}
            <div><small>Email</small><b>{o.email}</b></div>
            {addr && <div><small>Address</small><b>{addr}</b></div>}
            <div><small>Payment</small><span className="od-pill">{st.toUpperCase()}</span></div>
          </div>
          <h3 className="od-h">Order items</h3>
          <ul className="od-items">{o.items.map((i, k) => (
            <li key={k}><span><b>{i.name}</b>{(i.variant?.size || (i.variant?.color && i.variant.color !== 'Default')) && <em>{[i.variant.size, i.variant.color !== 'Default' ? i.variant.color : null].filter(Boolean).join(', ')}</em>}</span>
              <span className="od-amt"><b>{inr(i.lineTotal)}</b><small>{i.quantity} x {inr(i.unitPrice)}</small></span></li>))}</ul>
          <div className="od-sums"><div className="bsum">
            <div><span>Subtotal</span><b className="mono">{inr(o.subtotal)}</b></div>
            {o.discount > 0 && <div><span>Discount</span><b className="mono">−{inr(o.discount)}</b></div>}
            <div><span>Delivery</span><b className="mono">{o.delivery > 0 ? inr(o.delivery) : 'Free'}</b></div>
            <div className="bsum-total"><span>TOTAL</span><b className="mono">{inr(o.total)}</b></div>
          </div></div>
          <p className="od-note muted small">Placed {new Date(o.createdAt).toLocaleString('en-SG', { timeZone: 'Asia/Singapore' })}. A bill is made once the order is paid.</p>
        </div>}
      </div>
    </div>
  );
}

export function AdminOrders() {
  const gate = useGate(); const [s, setS] = useState(); const [o, setO] = useState(null); const [e, setE] = useState(); const [per, setPer] = usePeriod('all'); const [pay, setPay] = useState('all');
  const [bills, setBills] = useState({}); const [pv, setPv] = useState(null); const [ret, setRet] = useState(null); const [edit, setEdit] = useState(null); const [quick, setQuick] = useState(null); const [ship, setShip] = useState(null); const [web, setWeb] = useState(null); const [n, setN] = useState(0);
  const { user } = useApp(); const manager = ['owner', 'admin'].includes(user?.role);
  useEffect(() => { if (!gate) Promise.all([api('/admin/stats'), api('/admin/orders')]).then(([a, b]) => { setS(a); setO(b) }).catch(x => setE(x.message)) }, [gate, n]);
  // each paid website order has an online bill: its invoice, returns and edits live there
  useEffect(() => { if (!gate) api('/admin/pos/sales?source=online&channel=retail&limit=500').then(r => setBills(Object.fromEntries(r.filter(x => x.webOrderNumber).map(x => [x.webOrderNumber, x])))).catch(() => {}) }, [gate, n]);
  const advance = async (r, status) => { try { await api('/admin/orders/' + encodeURIComponent(r.webOrderNumber), { method: 'PATCH', body: { status } }); setN(x => x + 1) } catch (x) { setE(x.message) } };
  if (gate) return gate;
  const shownO = (o || []).filter(x => inPeriod(x.created_at, per) && (pay === 'all' || (pay === 'paid' ? x.payment_status === 'paid' : x.payment_status !== 'paid')));
  return (
    <AdminShell title="Online orders" sub="Orders placed on the website. In-store bills are under Retail billing.">
      {e && <p role="alert" className="dpos-err">{e}</p>}
      <div className="dpos-kpis">
        <div className="dpos-kpi"><span>Paid orders</span><b>{s ? s.paidOrders : '…'}</b></div>
        <div className="dpos-kpi"><span>Gross sales</span><b>{s ? inr(s.gross) : '…'}</b></div>
        <div className="dpos-kpi"><span>Average order</span><b>{s ? inr(s.averageOrder) : '…'}</b></div>
      </div>
      <div className="dpos-bar-tools"><Chips label="Payment" value={pay} onChange={setPay} options={[['all', 'All'], ['paid', 'Paid'], ['unpaid', 'Unpaid']]} /><PeriodFilter value={per} onChange={setPer} /><ExportCsv name="online-orders" header={['Order', 'Email', 'Total (S$)', 'Payment', 'Status', 'Date']} rows={shownO.map(x => [x.order_number, x.email, (x.total / 100).toFixed(2), x.payment_status, x.status, String(x.created_at).slice(0, 10)])} /></div>
      {!o ? <p className="dpos-empty">Loading…</p> : !shownO.length ? <p className="dpos-empty">No online orders here.</p> : (
        <section className="dpos-card"><div className="dpos-tw"><table className="oo-table">
          <thead><tr><th>Order</th><th>Email</th><th className="r">Total</th><th className="r">Status &amp; actions</th></tr></thead>
          <tbody>{shownO.map(x => (
            <tr key={x.id}>
              <td className="oid"><b>{x.order_number}</b></td>
              <td>{x.email}</td>
              <td className="r">{inr(x.total)}</td>
              <td className="r">{(() => { const bl = bills[x.order_number]; const voided = bl?.status === 'voided'; return (
                <div className="dpos-rowact oo-acts">
                  <span className={`dpos-pill ${voided ? 'bad' : x.payment_status === 'paid' ? 'ok' : ''}`}>{voided ? 'Cancelled' : x.payment_status === 'paid' ? 'Completed' : 'Unpaid'}</span>
                  {bl && manager ? <FulfilControl r={bl} onAdvance={advance} />
                    : <select className={`oo-st st-${x.status}`} value={x.status} aria-label={`Status for ${x.order_number}`} onChange={async ev => { try { await api('/admin/orders/' + x.order_number, { method: 'PATCH', body: { status: ev.target.value } }); setO(list => list.map(y => y.id === x.id ? { ...y, status: ev.target.value } : y)) } catch (err) { setE(err.message) } }}>{STATUSES.map(v => <option key={v} value={v}>{v[0].toUpperCase() + v.slice(1)}</option>)}</select>}
                  {x.phone && <a className="ra wa" title="Message on WhatsApp" aria-label="Message on WhatsApp" href={waLink(x.phone, bl ? `Hello${x.name ? ' ' + x.name : ''}, here is your invoice ${bl.invoiceNo} for ${inr(bl.total)}: ${invoiceUrl(bl.shareToken)}` : `Hello${x.name ? ' ' + x.name : ''}, your order ${x.order_number} (${inr(x.total)}) is ${x.status}. Thank you!`)} target="_blank" rel="noopener noreferrer"><WaIcon /></a>}
                  {x.payment_status === 'paid' && <button type="button" className="ra ship" title={x.shipment?.awb ? `${x.shipment.courier || 'Courier'} · ${x.shipment.awb}` : x.shipment ? 'Courier booked' : 'Book a courier (EasyParcel)'} aria-label="Courier" onClick={() => setShip(x)}><Icon n="truck" size={20} /></button>}
                  {bl && <a className="ra doc" title="Open the invoice" aria-label="Open the invoice" href={`/invoice/${bl.shareToken}`} onClick={e => { if (!(e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); setPv(bl) } }}><DocIcon /></a>}
                  <button type="button" className="ra eye" title="Order details" aria-label="Order details" onClick={() => bl ? setQuick(bl) : setWeb(x.order_number)}><EyeIcon /></button>
                  {bl && <button type="button" className="ra ret" title="Return items" aria-label="Return items" disabled={voided} onClick={() => setRet(bl.invoiceNo)}><ReturnIcon /></button>}
                  {bl && manager && <button type="button" className="ra edit" title="Edit this invoice" aria-label="Edit invoice" disabled={voided} onClick={() => setEdit(bl.invoiceNo)}><PencilIcon /></button>}
                </div>) })()}</td>
            </tr>))}</tbody></table></div></section>)}
      {pv && <InvoicePreview token={pv.shareToken} invoiceNo={pv.invoiceNo} onClose={() => setPv(null)} />}
      {quick && <OrderQuick r={quick} onClose={() => setQuick(null)} openInvoice={(no, row) => { setQuick(null); setPv(row || { invoiceNo: no }) }} manager={manager} onEdited={() => setN(x => x + 1)} />}
      {web && <WebOrderDetails no={web} onClose={() => setWeb(null)} />}
      {ship && <ShipModal order={ship} onClose={() => setShip(null)} onDone={() => setN(v => v + 1)} />}
      {ret && <ReturnModal invoiceNo={ret} onClose={() => setRet(null)} onDone={() => setN(x => x + 1)} />}
      {edit && <EditSaleModal invoiceNo={edit} onClose={() => setEdit(null)} onSaved={() => setN(x => x + 1)} />}
    </AdminShell>
  );
}

export function AdminReviews() {
  const gate = useGate(); const [rv, setRv] = useState(null); const [f, setF] = useState('pending'); const [e, setE] = useState(); const [per, setPer] = usePeriod('all');
  useEffect(() => { if (!gate) api('/admin/reviews').then(setRv).catch(x => setE(x.message)) }, [gate]);
  const shown = useMemo(() => (rv || []).filter(r => inPeriod(r.created_at, per) && (f === 'all' || (f === 'pending' ? r.status === 'pending' : r.status === 'published'))), [rv, f, per]);
  if (gate) return gate;
  const moderate = async (id, status) => { try { await api(`/admin/reviews/${id}`, { method: 'PATCH', body: { status } }); setRv(l => l.map(r => r.id === id ? { ...r, status } : r)) } catch (x) { setE(x.message) } };
  const remove = async id => { if (!confirm('Delete this review permanently?')) return; try { await api(`/admin/reviews/${id}`, { method: 'DELETE' }); setRv(l => l.filter(r => r.id !== id)) } catch (x) { setE(x.message) } };
  return (
    <AdminShell title="Customer Reviews" sub="Approve, hide or delete a review before it appears on the storefront."
      actions={<Chips value={f} onChange={setF} options={[['pending', 'Pending'], ['approved', 'Approved'], ['all', 'All']]} />}>
      <PeriodFilter value={per} onChange={setPer} />
      {e && <p role="alert" className="dpos-err">{e}</p>}
      <Card>
        {!rv ? <p className="dpos-empty">Loading…</p> : !shown.length ? <p className="dpos-empty">No reviews here yet.</p> : shown.map(r => (
          <div key={r.id} className="dpos-line" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
            <div><div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><span style={{ color: '#c58a14' }}><Stars n={r.rating} size={14} /></span><b>{r.product_name}</b>
              <span className={`dpos-pill ${r.status === 'published' ? 'ok' : r.status === 'rejected' ? 'bad' : 'warn'}`}>{r.status === 'published' ? 'Approved' : r.status === 'rejected' ? 'Hidden' : 'Pending'}</span>{r.is_demo && <span className="dpos-pill">Sample</span>}</div>
              <p style={{ margin: '6px 0 2px' }}>{r.body}</p><span className="muted small">{r.email}</span></div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {r.status !== 'published' && <button className="dpos-btn sm" onClick={() => moderate(r.id, 'published')}>Approve</button>}
              {r.status !== 'rejected' && <button className="dpos-btn ghost sm" onClick={() => moderate(r.id, 'rejected')}>Hide</button>}
              <button className="dpos-btn danger sm" onClick={() => remove(r.id)}>Delete</button></div>
          </div>))}
      </Card>
    </AdminShell>
  );
}

export function AdminUsers() {
  const gate = useGate(); const { user, toast } = useApp(); const [list, setList] = useState(null); const [q, setQ] = useState(''); const [e, setE] = useState(); const [role, setRole_] = useState('all');
  const load = () => api('/admin/users').then(setList).catch(x => setE(x.message));
  useEffect(() => { if (!gate) load() }, [gate]); // eslint-disable-line react-hooks/exhaustive-deps
  // new sign-ins show up without reloading: refresh every 30 s while the tab is open on screen, and whenever it is opened again
  useEffect(() => { if (gate) return; const t = setInterval(() => document.visibilityState === 'visible' && load(), 120000); const f = () => document.visibilityState === 'visible' && load(); document.addEventListener('visibilitychange', f); return () => { clearInterval(t); document.removeEventListener('visibilitychange', f) } }, [gate]); // eslint-disable-line react-hooks/exhaustive-deps
  if (gate) return gate;
  if (!['owner', 'admin'].includes(user.role)) return <StaffOnly />;
  const ROLE_L = { owner: 'Admin', admin: 'Admin', cashier: 'Staff', inventory: 'Staff', customer: 'Customer' };
  const seen = d => new Date(d).toLocaleString('en-SG', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Singapore' });
  const shown = (list || []).filter(u => (!q.trim() || `${u.name} ${u.email}`.toLowerCase().includes(q.trim().toLowerCase())) && (role === 'all' || (role === 'admins' ? ['owner', 'admin'].includes(u.role) : role === 'staff' ? ['cashier', 'inventory'].includes(u.role) : u.role === 'customer')));
  const setRole = async (u, r) => { try { await api(`/admin/users/${u.id}/role`, { method: 'PATCH', body: { role: r } }); setList(l => l.map(x => x.id === u.id ? { ...x, role: r } : x)); toast(`${u.email} is now ${ROLE_L[r] || r}`) } catch (x) { setE(x.message) } };
  return (
    <AdminShell title="Users & Roles" sub="Staff with access to this admin. Everyone who signs in appears here automatically: set them to Staff or Admin to give access.">
      {e && <p role="alert" className="dpos-err">{e}</p>}
      <div className="dpos-bar-tools"><input type="search" style={{ maxWidth: 240 }} value={q} onChange={ev => setQ(ev.target.value)} placeholder="Search users…" aria-label="Search users" /><ExportCsv name="users" header={['Name', 'Email', 'Role', 'Joined', 'Last sign-in']} rows={shown.map(u => [u.name || '', u.email, ROLE_L[u.role] || u.role, u.created_at ? String(u.created_at).slice(0, 10) : '', u.lastLogin ? seen(u.lastLogin) : ''])} /><Chips label="Show" value={role} onChange={setRole_} options={[['all', 'Everyone'], ['admins', 'Admins'], ['staff', 'Staff'], ['customer', 'Customers']]} /></div>
      <Card>
        {!list ? <p className="dpos-empty">Loading…</p> : !shown.length ? <p className="dpos-empty">No users found.</p> : (
          <div className="dpos-tw"><table><thead><tr><th>Name</th><th>Email</th><th>Last sign-in</th><th>Role</th><th>Status</th></tr></thead>
            <tbody>{shown.map(u => (
              <tr key={u.id}><td><span style={{ display: 'inline-flex', gap: 10, alignItems: 'center' }}><span className="dpos-av" style={{ width: 32, height: 32, fontSize: 13 }}>{(u.name || u.email)[0].toUpperCase()}</span><b>{u.name || '—'}</b></span></td><td>{u.email}</td><td className="usr-seen">{u.lastLogin ? seen(u.lastLogin) : <span className="muted">Not since this update</span>}</td>
                <td>{u.id === user.id || u.role === 'owner' ? <span className={`usr-role ${['owner', 'admin'].includes(u.role) ? 'adm' : ''}`}>{ROLE_L[u.role] || u.role}</span>
                  : <select className={`usr-role ${['owner', 'admin'].includes(u.role) ? 'adm' : u.role === 'customer' ? 'cust' : 'stf'}`} aria-label={`Role for ${u.email}`} value={u.role === 'inventory' ? 'cashier' : u.role === 'owner' ? 'admin' : u.role} onChange={ev => setRole(u, ev.target.value)}>{[['customer', 'Customer'], ['cashier', 'Staff'], ['admin', 'Admin']].map(([r, l]) => <option key={r} value={r}>{l}</option>)}</select>}</td><td><span className="usr-status">ACTIVE</span></td></tr>))}</tbody></table></div>)}
      </Card>
    </AdminShell>
  );
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Store settings (boutique location, hours, Instagram): feeds the homepage map, footer and Instagram strip.
export function StoreSettingsForm() {
  const { loadSite, toast } = useApp();
  const [f, setF] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState();
  useEffect(() => {
    api('/store').then(({ store, social, flags }) => setF({
      name: store.name, owner: store.owner || '', address: (store.address || []).join('\n'), lat: store.location?.lat ?? '', lng: store.location?.lng ?? '', mapsUrl: store.mapsUrl || '', phone: store.phone || '', whatsapp: store.whatsapp || '', email: store.email || '',
      label: store.hours?.label || '', open: store.hours?.open || '10:00', close: store.hours?.close || '20:00', days: store.hours?.days || [0, 1, 2, 3, 4, 5, 6],
      demo: !!flags?.demoReviews, igHandle: social.instagram.handle || '', igUrl: social.instagram.url || '', posts: social.instagram.posts, links: social.links, timeZone: store.timeZone,
    })).catch(() => {});
  }, []);
  if (!f) return null;
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const save = async e => {
    e.preventDefault(); setBusy(true); setErr();
    try {
      const lines = f.address.split('\n').map(s => s.trim()).filter(Boolean);
      await api('/admin/settings/store', { method: 'PUT', body: {
        name: f.name || 'Mahana Boutique & Tailors', owner: f.owner || null, address: lines.length ? lines : null, phone: f.phone || null, whatsapp: f.whatsapp || null, email: f.email || null, timeZone: f.timeZone,
        location: f.lat !== '' && f.lng !== '' ? { lat: Number(f.lat), lng: Number(f.lng) } : null, mapsUrl: f.mapsUrl || null,
        hours: f.label ? { label: f.label, open: f.open, close: f.close, days: f.days } : null } });
      await api('/admin/settings/social', { method: 'PUT', body: { instagram: { handle: f.igHandle || null, url: f.igUrl || null, posts: f.posts }, links: f.links } });
      await api('/admin/settings/flags', { method: 'PUT', body: { demoReviews: f.demo } });
      toast('Store settings saved.'); loadSite();
    } catch (x) { setErr(x.issues?.[0] ? `${x.issues[0].path}: ${x.issues[0].message}` : x.message) } finally { setBusy(false) }
  };
  return (
    <form onSubmit={save} className="settings-form">
      <p className="muted small">Shown on the homepage map, footer and Instagram strip. Leave the address empty to show the “location to be announced” placeholder.</p>
      <div className="two"><label className="field"><span>Boutique name</span><input value={f.name} onChange={set('name')} /></label><label className="field"><span>Owner / contact person</span><input value={f.owner} onChange={set('owner')} /></label></div>
      <label className="field"><span>Address (one line per row)</span><textarea rows="3" value={f.address} onChange={set('address')} /></label>
      <label className="field"><span>Google Maps link (optional)</span><input type="url" value={f.mapsUrl} onChange={set('mapsUrl')} placeholder="https://maps.app.goo.gl/…" /></label>
      <div className="two"><label className="field"><span>Latitude</span><input inputMode="decimal" value={f.lat} onChange={set('lat')} /></label><label className="field"><span>Longitude</span><input inputMode="decimal" value={f.lng} onChange={set('lng')} /></label></div>
      <div className="two"><label className="field"><span>Phone</span><input value={f.phone} onChange={set('phone')} /></label><label className="field"><span>WhatsApp (if different)</span><input value={f.whatsapp} onChange={set('whatsapp')} /></label></div><div className="two"><label className="field"><span>Email</span><input type="email" value={f.email} onChange={set('email')} /></label></div>
      <label className="field"><span>Opening hours label (e.g. Mon – Sun · 10AM – 8PM)</span><input value={f.label} onChange={set('label')} /></label>
      <div className="two"><label className="field"><span>Opens</span><input type="time" value={f.open} onChange={set('open')} /></label><label className="field"><span>Closes</span><input type="time" value={f.close} onChange={set('close')} /></label></div>
      <fieldset className="days"><legend className="eyebrow">Open on</legend>{DAYS.map((d, i) => <label key={d} className="check"><input type="checkbox" checked={f.days.includes(i)} onChange={() => setF({ ...f, days: f.days.includes(i) ? f.days.filter(x => x !== i) : [...f.days, i].sort() })} /> {d}</label>)}</fieldset>
      <div className="two"><label className="field"><span>Instagram handle</span><input value={f.igHandle} onChange={set('igHandle')} placeholder="without @" /></label><label className="field"><span>Instagram URL</span><input type="url" value={f.igUrl} onChange={set('igUrl')} /></label></div>
      <label className="check"><input type="checkbox" checked={f.demo} onChange={e => setF({ ...f, demo: e.target.checked })} /> Show clearly-labelled sample reviews on the homepage (turn off once real reviews arrive)</label>
      {err && <p role="alert" className="err">{err}</p>}
      <button className="btn dark" disabled={busy}>{busy ? 'SAVING…' : 'SAVE SETTINGS'}</button>
    </form>
  );
}
