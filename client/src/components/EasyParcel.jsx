import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../context/App';
import Modal from './Modal';
import { Icon } from './AdminShell';

const dmy = d => String(d || '').split('-').reverse().join('-');
const tomorrow = () => { const d = new Date(Date.now() + 86400000 + 8 * 3600000); return d.toISOString().slice(0, 10) };

// Delivery -> EasyParcel: connect the account once, say where parcels are collected and the usual parcel size.
export function EasyParcelCard() {
  const { toast } = useApp(); const loc = useLocation();
  const [st, setSt] = useState(null); const [f, setF] = useState(null); const [err, setErr] = useState(); const [busy, setBusy] = useState(false);
  const load = () => api('/admin/easyparcel/status').then(x => { setSt(x); setF(x.settings) }).catch(e => setErr(e.message));
  useEffect(() => { load() }, []);
  useEffect(() => { const r = new URLSearchParams(loc.search).get('easyparcel'); if (r === 'connected') toast('EasyParcel connected.'); else if (r === 'failed') setErr('EasyParcel could not be connected. Check that the redirect address is registered in the Developer Hub, then try again.') }, [loc.search]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!st || !f) return <section className="dpos-card"><p className="muted">{err || 'Loading EasyParcel…'}</p></section>;
  const connect = async () => { setBusy(true); setErr(); try { const r = await api('/admin/easyparcel/connect'); window.location.href = r.url } catch (e) { setErr(e.message); setBusy(false) } };
  const disconnect = async () => { if (!confirm('Disconnect EasyParcel? Existing bookings are kept.')) return; try { await api('/admin/easyparcel/disconnect', { method: 'POST' }); load(); toast('Disconnected.') } catch (e) { setErr(e.message) } };
  const save = async e => { e.preventDefault(); setBusy(true); setErr(); try { const s = await api('/admin/easyparcel/settings', { method: 'PUT', body: { pickup: f.pickup, parcel: { length: +f.parcel.length, width: +f.parcel.width, height: +f.parcel.height } } }); setF(s); toast('Pickup details saved.') } catch (x) { setErr(x.issues?.[0]?.message || x.message) } finally { setBusy(false) } };
  const p = (k, v) => setF(x => ({ ...x, pickup: { ...x.pickup, [k]: v } })), d = (k, v) => setF(x => ({ ...x, parcel: { ...x.parcel, [k]: v } }));
  const hook = st.redirectUri ? st.redirectUri.replace(/callback(\?.*)?$/, 'webhook') : '';
  const copy = t => { navigator.clipboard?.writeText(t); toast('Copied.') };
  return (
    <section className="dpos-card ep ep2">
      <div className="ep-top">
        <span className="ep-ico"><Icon n="truck" size={20} /></span>
        <div className="ep-tt"><h2>EasyParcel courier booking</h2>
          <p className="muted small">Book couriers for paid online orders straight from Online orders. Prices, labels and tracking come from EasyParcel, and bookings are paid from your EasyParcel wallet.</p></div>
        <div className="ep-conn">
          <span className={`dpos-pill ${st.connected ? 'ok' : st.configured ? 'warn' : 'bad'}`}>{st.connected ? 'Connected' : st.configured ? 'Not connected' : 'Keys missing'}</span>
          {st.connected
            ? <><small className="muted">since {st.connectedAt ? new Date(st.connectedAt).toLocaleDateString('en-SG') : '—'}</small><button type="button" className="dpos-btn ghost sm" onClick={disconnect}>Disconnect</button></>
            : <button type="button" className="dpos-btn sm" disabled={busy || !st.configured} onClick={connect}>Connect EasyParcel</button>}
        </div>
      </div>
      {err && <p className="dpos-err" role="alert">{err}</p>}
      {!st.connected && st.redirectUri && <div className="ep-redir"><span>Register this exact address as the redirect URL of your app in the EasyParcel Developer Hub:</span><code>{st.redirectUri}</code><button type="button" className="dpos-btn ghost sm" onClick={() => copy(st.redirectUri)}>Copy</button></div>}
      {!st.configured && <p className="muted small">Add <b>EASYPARCEL_CLIENT_ID</b> and <b>EASYPARCEL_CLIENT_SECRET</b> to the server settings (Vercel → Environment Variables), then redeploy.</p>}

      <ol className="ep-steps" aria-label="How courier booking works">
        <li><b>Customer pays online</b><span>The paid order appears in Online orders.</span></li>
        <li><b>Press Ship on the order</b><span>EasyParcel shows courier prices for the parcel weight and the customer's postcode.</span></li>
        <li><b>Pick a courier and date</b><span>Book it: the price is taken from your EasyParcel wallet and a label and tracking number are issued.</span></li>
        <li><b>Print the label</b><span>Stick it on the parcel. The courier collects it, and the order moves to Shipped, then Delivered, by itself.</span></li>
      </ol>

      <form onSubmit={save} className="ep-form">
        <div className="dl-two ep-grid">
          <div className="dl-box">
            <p className="dl-h">Pickup address <span>where the courier collects</span></p>
            <div className="dl-row2">
              <label className="f">Name<input value={f.pickup.name} maxLength={80} onChange={e => p('name', e.target.value)} placeholder="Mahana Boutique & Tailors" /></label>
              <label className="f">Phone<input value={f.pickup.phone} maxLength={20} inputMode="tel" onChange={e => p('phone', e.target.value)} placeholder="6979 1072" /></label>
            </div>
            <label className="f">Address<input value={f.pickup.address1} maxLength={200} onChange={e => p('address1', e.target.value)} placeholder="1 Tessensohn Rd, #01-03" /></label>
            <div className="dl-row2">
              <label className="f">Postal code<input value={f.pickup.postcode} maxLength={10} inputMode="numeric" onChange={e => p('postcode', e.target.value.replace(/\D/g, ''))} placeholder="217701" /></label>
              <label className="f">City<input value={f.pickup.city || ''} maxLength={60} onChange={e => p('city', e.target.value)} placeholder="Singapore" /></label>
            </div>
            <div className="ep-save"><button className="dpos-btn" disabled={busy}>{busy ? 'Saving…' : 'Save pickup details'}</button></div>
          </div>
          <div className="dl-box">
            <p className="dl-h">Usual parcel size <span>in cm</span></p>
            <div className="dl-row3">
              {[['length', 'Length'], ['width', 'Width'], ['height', 'Height']].map(([k, l]) => <label className="f" key={k}>{l}<input inputMode="decimal" value={f.parcel[k]} onChange={e => d(k, e.target.value)} /></label>)}
            </div>
            <p className="ep-note">Used for courier prices and the label. The weight comes from each product's weight in Inventory (500 g when a product has none).</p>
            {st.connected && hook && <div className="ep-hook"><p className="dl-h">Tracking updates <span>optional</span></p>
              <p className="ep-note">Add this as the webhook URL in the EasyParcel Developer Hub and orders update the moment the courier scans them. Without it, use Refresh status on the order.</p>
              <div className="ep-code"><code>{hook}</code><button type="button" className="dpos-btn ghost sm" onClick={() => copy(hook)}>Copy</button></div></div>}
          </div>
        </div>
      </form>
    </section>
  );
}

// Online orders -> Ship: courier prices for this order, pick one, book it; then the label and tracking link.
export function ShipModal({ order, onClose, onDone }) {
  const { toast } = useApp();
  const [q, setQ] = useState(null); const [pick, setPick] = useState(''); const [date, setDate] = useState(tomorrow()); const [err, setErr] = useState(); const [busy, setBusy] = useState(false); const [sh, setSh] = useState(order.shipment || null);
  useEffect(() => { if (sh) return; api(`/admin/orders/${encodeURIComponent(order.order_number)}/shipment/quotes`, { method: 'POST' }).then(r => { setQ(r); setPick(r.quotes[0]?.serviceId || '') }).catch(e => setErr(e.message)) }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const book = async () => { setBusy(true); setErr(); try { const r = await api(`/admin/orders/${encodeURIComponent(order.order_number)}/shipment`, { method: 'POST', body: { serviceId: pick, collectionDate: date } }); setSh(r); toast('Courier booked.'); onDone?.() } catch (e) { setErr(e.message) } finally { setBusy(false) } };
  const refresh = async () => { setBusy(true); setErr(); try { setSh(await api(`/admin/orders/${encodeURIComponent(order.order_number)}/shipment/refresh`, { method: 'POST' })); onDone?.() } catch (e) { setErr(e.message) } finally { setBusy(false) } };
  return (
    <Modal title={sh ? 'Courier booked' : 'Ship with EasyParcel'} sub={`Order ${order.order_number}${q ? ` · ${q.weightKg} kg` : ''}`} onClose={onClose}>
      <div style={{ display: 'grid', gap: 12 }}>
        {err && <p className="dpos-err" role="alert">{err}</p>}
        {sh ? (
          <div className="ep-done">
            <p><b>{sh.courier || 'Courier'}</b> · {sh.status || 'booked'}</p>
            <p className="muted small">Tracking number: <b>{sh.awb || 'not issued yet — check again in a few minutes'}</b>{sh.collectionDate ? ` · collection ${dmy(sh.collectionDate)}` : ''}</p>
            <div className="ep-acts">{sh.label && <a className="dpos-btn" href={sh.label} target="_blank" rel="noopener noreferrer">Print label</a>}{sh.tracking && <a className="dpos-btn outline" href={sh.tracking} target="_blank" rel="noopener noreferrer">Track parcel</a>}
              <button type="button" className="dpos-btn ghost" disabled={busy} onClick={refresh}>{busy ? 'Checking…' : 'Refresh status'}</button></div>
          </div>
        ) : !q && !err ? <p className="muted">Getting courier prices…</p> : q && (
          <>
            {!q.quotes.length ? <p className="muted">EasyParcel returned no couriers for this parcel.</p> : (
              <div className="ep-quotes" role="radiogroup" aria-label="Courier">{q.quotes.map(x => (
                <label key={x.serviceId} className={`ep-q ${pick === x.serviceId ? 'on' : ''}`}><input type="radio" name="courier" checked={pick === x.serviceId} onChange={() => setPick(x.serviceId)} /><b>{x.courier}</b><span>{x.currency === 'SGD' ? '$' : x.currency + ' '}{x.price.toFixed(2)}</span></label>))}</div>)}
            <label className="f">Collection date<input type="date" min={tomorrow()} value={date} onChange={e => setDate(e.target.value)} /></label>
            <p className="muted small">The price is taken from your EasyParcel wallet when you book.</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}><button type="button" className="dpos-btn ghost" onClick={onClose}>Cancel</button><button type="button" className="dpos-btn" disabled={busy || !pick} onClick={book}>{busy ? 'Booking…' : 'Book courier'}</button></div>
          </>)}
      </div>
    </Modal>
  );
}

// Delivery page: the latest courier bookings made from Online orders, with their courier, tracking number, label and status.
export function RecentShipments() {
  const [rows, setRows] = useState(null); const [err, setErr] = useState();
  useEffect(() => { api('/admin/orders').then(list => setRows(list.filter(x => x.shipment).sort((a, b) => String(b.shipment.bookedAt || b.created_at).localeCompare(String(a.shipment.bookedAt || a.created_at))).slice(0, 8))).catch(e => setErr(e.message)) }, []);
  const when = t => t ? new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' }) : '';
  return (
    <section className="dpos-card ep-recent">
      <div className="ep-rhead"><div><h2 style={{ margin: 0 }}><Icon n="truck" />Recent courier bookings</h2><p className="sub">Booked from Online orders with the truck button. Tracking updates on its own once the courier scans the parcel.</p></div>
        <Link className="dpos-btn ghost sm" to="/admin/orders">Open online orders</Link></div>
      {err ? <p className="dpos-err" role="alert">{err}</p> : !rows ? <p className="dpos-empty">Loading…</p> : !rows.length
        ? <div className="ep-none"><Icon n="truck" size={22} /><div><b>No courier bookings yet</b><span>When an online order is paid, press the truck button on it in Online orders to compare courier prices and book a pickup.</span></div></div>
        : <div className="ep-list">{rows.map(x => { const s = x.shipment; return (
          <div className="ep-item" key={x.id}>
            <div className="ep-i1"><b className="oid">{x.invoiceNo || x.order_number}</b><span>{x.customerName || x.name || x.email}</span></div>
            <div className="ep-i2"><span>{s.courier || 'Courier'}</span><code>{s.awb || 'Awaiting AWB'}</code></div>
            <div className="ep-i3"><span className={`ep-st ${/deliver/i.test(s.status || '') ? 'ok' : ''}`}>{s.status || 'booked'}</span><small>{when(s.bookedAt)}</small></div>
            <div className="ep-i4">{s.tracking && <a className="dpos-btn ghost sm" href={s.tracking} target="_blank" rel="noopener noreferrer">Track</a>}{s.label && <a className="dpos-btn ghost sm" href={s.label} target="_blank" rel="noopener noreferrer">Label</a>}</div>
          </div>) })}</div>}
    </section>
  );
}
