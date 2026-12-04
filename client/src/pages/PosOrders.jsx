import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import ExportCsv from '../components/ExportCsv';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../context/App';
import { inr } from '../lib/format';
import Modal from '../components/Modal';
import { Icon } from '../components/AdminShell';
import PrintSettings from '../components/PrintSettings';
import { Chips, PeriodFilter, chipValue, inPeriod, istDay, periodRange, todayStr, usePeriod } from '../components/PeriodFilter';
import { MODE, clock, longDate, money } from '../lib/invoiceFormat';
import PayPicker, { blankPay, payParts } from '../components/PayPicker';
import BillSummary from '../components/BillSummary';
import EditSaleModal from '../components/EditSaleModal';
import ReturnModal from '../components/ReturnModal';

// "Cash $500 · PayNow $500" for a {cash, upi, card} split.
const SPLIT_L = [['cash', 'Cash'], ['upi', 'QR / PayNow'], ['card', 'Card']];
export const splitText = s => SPLIT_L.filter(([k]) => s?.[k] > 0).map(([k, l]) => `${l} ${money(s[k])}`).join(' · ');
const depSplit = a => a.depositSplit || { [a.depositMode]: a.deposit };

const toPaise = s => { const n = Math.round(parseFloat(String(s || '').replace(/,/g, '')) * 100); return Number.isFinite(n) && n > 0 ? n : 0 };
const Err = ({ children }) => children ? <p className="dpos-err" role="alert">{children}</p> : null;
const Empty = ({ children }) => <p className="dpos-empty">{children}</p>;
export const waLink = (phone, text) => { const d = String(phone || '').replace(/\D/g, ''); return `https://wa.me/${d.length === 8 ? '65' + d : d}?text=${encodeURIComponent(text)}` };
export const invoiceUrl = token => `${location.origin}/invoice/${token}`;
const dtShort = iso => ({ d: longDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date(iso))), t: clock(iso) });
const Ico = ({ children, size = 17 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
export const WaIcon = () => <Ico><path d="M20 12a8 8 0 0 1-11.9 7L4 20l1.1-4A8 8 0 1 1 20 12Z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.2-1.7-1-.8.6a3.5 3.5 0 0 1-1.6-1.6l.6-.8-1-1.7Z" /></Ico>;
export const DocIcon = () => <Ico><path d="M6 3h9l4 4v14H6z" /><path d="M9 13h7M9 17h7" /></Ico>;
export const EyeIcon = () => <Ico><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></Ico>;
export const ReturnIcon = () => <Ico><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></Ico>;
export const PencilIcon = () => <Ico><path d="M15 4.5 19.5 9 9 19.5H4.5V15z" /><path d="M13 6.5 17.5 11" /><path d="M14 21h7" /></Ico>;
export const TrashIcon = () => <Ico><path d="M4 7h16M10 3h4M6 7l1 13h10l1-13M10 11v6M14 11v6" /></Ico>;

// ============================ order history ============================
// Quick details for one bill (the eye button): who, when, what and the full split-up. "View invoice" opens the invoice preview.
export function OrderQuick({ r, onClose, openInvoice, manager, onEdited }) {
  const [sale, setSale] = useState(null); const [err, setErr] = useState(); const [editing, setEditing] = useState(false); const [n, setN] = useState(0);
  useEffect(() => { api('/admin/pos/sales/' + encodeURIComponent(r.invoiceNo)).then(x => setSale(x.sale || x)).catch(e => setErr(e.message)) }, [r.invoiceNo, n]);
  return (
    <div className="dpos-modal" role="dialog" aria-modal="true" aria-label={`Order ${r.invoiceNo}`} onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="dpos-sheet od">
        <div className="od-head"><div><h2>Order Details</h2><p>{r.invoiceNo}</p></div><button type="button" aria-label="Close" onClick={onClose}>✕</button></div>
        {err && <p className="dpos-err" role="alert" style={{ margin: '14px 22px 0' }}>{err}</p>}
        {!sale && !err ? <p className="od-load">Loading…</p> : sale && <div className="od-body">
          <div className="od-grid">
            <div><small>Customer name</small><b>{sale.customerName || r.customerName || 'Walk-in customer'}</b></div>
            {(sale.customerPhone || r.customerPhone) && <div><small>Contact number</small><b>{sale.customerPhone || r.customerPhone}</b></div>}
            {sale.customerAddress && <div><small>Address</small><b>{sale.customerAddress}</b></div>}
            <div><small>Bill type</small><span className="od-pill">{sale.isGst ? 'GST INVOICE' : 'NON-GST BILL'}</span></div>
          </div>
          <h3 className="od-h">Order items</h3>
          <ul className="od-items">{sale.items.map((i, k) => (
            <li key={k}><span><b>{i.name}</b>{(i.variant?.size || (i.variant?.color && i.variant.color !== 'Default')) && <em>{[i.variant.size, i.variant.color !== 'Default' ? i.variant.color : null].filter(Boolean).join(', ')}</em>}</span>
              <span className="od-amt"><b>{money(i.lineTotal)}</b><small>{i.quantity} x {money(i.unitPrice ?? Math.round(i.lineTotal / (i.quantity || 1)))}</small></span></li>))}</ul>
          <div className="od-sums"><BillSummary bill={sale} /></div>
          <div className="od-f"><button type="button" className="dpos-btn ghost" onClick={onClose}>Close</button>
            {manager && sale.status === 'completed' && !sale.returns?.length && <button type="button" className="dpos-btn outline" onClick={() => setEditing(true)}>✎ Edit invoice</button>}<button type="button" className="dpos-btn" onClick={() => { onClose(); openInvoice(r.invoiceNo, r) }}>View invoice</button></div>
        </div>}
      </div>
      {editing && <EditSaleModal invoiceNo={r.invoiceNo} onClose={() => setEditing(false)} onSaved={() => { setN(x => x + 1); onEdited?.() }} />}
    </div>
  );
}

// Fulfilment stages of a website order (Shalistone's pending -> packed -> shipped, plus delivered): a chip for the stage and the next step as a button.
export const FULFIL = { pending: ['PENDING', 'packed', 'Mark packed'], paid: ['PENDING', 'packed', 'Mark packed'], confirmed: ['PENDING', 'packed', 'Mark packed'], packed: ['PACKED', 'shipped', 'Mark shipped'], shipped: ['SHIPPED', 'delivered', 'Mark delivered'], delivered: ['DELIVERED', null, null], cancelled: ['CANCELLED', null, null] };
export function FulfilControl({ r, onAdvance }) {
  const [label, next, btn] = FULFIL[r.webStatus] || [String(r.webStatus || '').toUpperCase(), null, null];
  if (r.status === 'voided') return <span className="oh-fs st-cancelled">CANCELLED</span>;
  return <span className="oh-fulfil"><span className={`oh-fs st-${r.webStatus}`}>{r.webStatus === 'shipped' || r.webStatus === 'delivered' ? '✓ ' : ''}{label}</span>{next && <button type="button" className="oh-mark" onClick={() => onAdvance(r, next)}>{btn}</button>}</span>;
}

export function OrderHistory({ tick, manager, openInvoice, onChanged }) {
  const [f, setF] = useState({ q: '', name: '', phone: '', source: 'all', gst: 'all', payment: 'all' }); const [per, setPer] = usePeriod('all');
  const [rows, setRows] = useState(null); const [err, setErr] = useState(); const [n, setN] = useState(0);
  const [openNo, setOpenNo] = useState(null); const [detail, setDetail] = useState(null); const [quick, setQuick] = useState(null);
  const [retFor, setRetFor] = useState(null); const [editFor, setEditFor] = useState(null);
  const [sort, setSort] = useState('new'); const [shown, setShown] = useState(20);
  useEffect(() => setShown(20), [f, per, sort]);
  const [queue, setQueue] = useState([]); // website orders still to pack / ship, oldest first
  useEffect(() => { if (manager) api('/admin/pos/sales?source=online&channel=retail&limit=200').then(r => setQueue(r.filter(x => x.status === 'completed' && ['confirmed', 'packed'].includes(x.webStatus)).reverse())).catch(() => {}) }, [n, tick, manager]);
  const toggle = no => { if (openNo === no) { setOpenNo(null); return } setOpenNo(no); setDetail(null); api('/admin/pos/sales/' + encodeURIComponent(no)).then(d => setDetail(d.sale || d)).catch(e => setErr(e.message)) };
  const [from, to] = periodRange(per);
  useEffect(() => {
    const t = setTimeout(() => {
      const p = new URLSearchParams({ q: f.q, name: f.name, phone: f.phone, source: f.source, gst: f.gst, payment: f.payment, channel: 'retail' }); if (manager) { p.set('from', from); p.set('to', to) }
      api('/admin/pos/sales?' + p).then(r => { setRows(r); setErr() }).catch(e => setErr(e.message));
    }, 220);
    return () => clearTimeout(t);
  }, [f, from, to, tick, n, manager]);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const voidIt = async r => {
    const reason = window.prompt(`Void ${r.invoiceNo}? Its stock goes back. Reason?`); if (!reason) return;
    try { await api(`/admin/pos/sales/${encodeURIComponent(r.invoiceNo)}/void`, { method: 'POST', body: { reason } }); setN(x => x + 1); onChanged?.() } catch (e) { setErr(e.message) }
  };
  const advance = async (r, status) => { try { await api('/admin/orders/' + encodeURIComponent(r.webOrderNumber), { method: 'PATCH', body: { status } }); setN(x => x + 1); onChanged?.() } catch (e) { setErr(e.message) } };
  const sorted = useMemo(() => rows && [...rows].sort((a, b) => sort === 'old' ? new Date(a.createdAt) - new Date(b.createdAt) : sort === 'hi' ? b.total - a.total : sort === 'lo' ? a.total - b.total : new Date(b.createdAt) - new Date(a.createdAt)), [rows, sort]);
  const page = sorted && sorted.slice(0, shown);
  const exportCsv = () => {
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Order ID', 'Date', 'Time', 'Customer', 'Mobile', 'Source', 'Type', 'Payment', 'Cash (S$)', 'QR / PayNow (S$)', 'Card (S$)', 'Total (S$)', 'Status'].map(esc).join(',')]
      .concat((rows || []).map(r => [r.invoiceNo, r.billDate, clock(r.createdAt), r.customerName || 'Guest', r.customerPhone, r.source, r.isGst ? 'GST' : 'NON-GST', r.paymentMode === 'split' ? SPLIT_L.filter(([k]) => r['pay' + k[0].toUpperCase() + k.slice(1)] > 0).map(([, l]) => l).join(' + ') : MODE[r.paymentMode], ((r.payCash || 0) / 100).toFixed(2), ((r.payUpi || 0) / 100).toFixed(2), ((r.payCard || 0) / 100).toFixed(2), (r.total / 100).toFixed(2), r.status].map(esc).join(',')));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })); a.download = `order-history-${todayStr()}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <div className="dpos-bar-tools">
        {manager ? <PeriodFilter value={per} onChange={setPer} /> : <span className="sub">Staff see today’s bills. Owners and admins can search the full history.</span>}
        <button className="dpos-btn outline" onClick={exportCsv} disabled={!rows?.length}><Ico size={15}><path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14" /></Ico>Export CSV</button>
      </div>
      <section className="dpos-card dpos-filters">
        <label className="f">Search order ID<input type="search" value={f.q} onChange={set('q')} placeholder="e.g. DP-2026-…" /></label>
        <label className="f">Customer name<input value={f.name} onChange={set('name')} placeholder="Search name…" /></label>
        <label className="f">Customer phone<input value={f.phone} inputMode="tel" onChange={set('phone')} placeholder="Search phone…" /></label>
      </section>
      <div className="oh-chips">
        <div role="group" aria-label="Bill type"><b>TYPE</b>{[['all', 'All bills'], ['online', 'Online (website)'], ['offline', 'In-store (billing)']].map(([v, l]) => <button key={v} type="button" className={f.source === v ? 'on' : ''} aria-pressed={f.source === v} onClick={() => setF({ ...f, source: v })}>{l}</button>)}</div>
        <div role="group" aria-label="GST filter">{[['all', 'All bills'], ['gst', 'GST invoices'], ['nongst', 'Non-GST bills']].map(([v, l]) => <button key={v} type="button" className={f.gst === v ? 'on' : ''} aria-pressed={f.gst === v} onClick={() => setF({ ...f, gst: v })}>{l}</button>)}</div>
        <div role="group" aria-label="Payment filter"><b>PAYMENT</b>{[['all', 'All methods'], ['cash', 'Cash'], ['upi', 'QR / PayNow'], ['card', 'Card']].map(([v, l]) => <button key={v} type="button" className={f.payment === v ? 'on' : ''} aria-pressed={f.payment === v} onClick={() => setF({ ...f, payment: v })}>{l}</button>)}</div>
      </div>
      <Err>{err}</Err>
      <div className="oh-foot" style={{ margin: '4px 2px' }}><b>{rows ? rows.length : 0} orders</b>
        <label className="f" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>Sort<select value={sort} onChange={e => setSort(e.target.value)}><option value="new">Newest first</option><option value="old">Oldest first</option><option value="hi">Total: high → low</option><option value="lo">Total: low → high</option></select></label></div>
      {manager && queue.length > 0 && f.source !== 'offline' && (
        <section className="dpos-card oq-queue"><div className="oq-qh"><span className="oq-bolt">⚡</span><div><b>Online orders to process</b><small>{queue.length} order{queue.length === 1 ? '' : 's'} waiting to be packed or shipped</small></div></div>
          <ul>{queue.map(r => (
            <li key={r.invoiceNo}><div className="oq-w"><b>{r.invoiceNo}</b><small>{r.customerName || 'Guest'} · {inr(r.total)}</small></div>
              <FulfilControl r={r} onAdvance={advance} />
              <a className="oh-btn inv" href={`/invoice/${r.shareToken}`} onClick={e => { if (!(e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); openInvoice(r.invoiceNo, r) } }}>Invoice</a></li>))}</ul></section>)}
      <section className="dpos-card dpos-ordcard">
        {!rows ? <Empty>Loading…</Empty> : !rows.length ? <Empty>No orders match.</Empty> : (
          <div className="dpos-tw"><table className="dpos-ord"><thead><tr><th>Order ID</th><th>Date &amp; time</th><th>Customer name</th><th>Mobile number</th><th>Source</th><th>Total due</th><th className="r">Status</th></tr></thead>
            <tbody>{page.map(r => { const dt = dtShort(r.createdAt); return (
              <Fragment key={r.invoiceNo}><tr className={`${r.status === 'voided' ? 'voided' : ''} click`} onClick={e => { if (!e.target.closest('a,button')) toggle(r.invoiceNo) }} title="Show the bill split-up">
                <td className="oid">{r.invoiceNo} <span className="muted small">{openNo === r.invoiceNo ? '▴' : '▾'}</span></td>
                <td><b>{longDate(r.billDate)}</b><div className="muted small">{dt.t}</div></td>
                <td><b>{r.customerName || 'Guest'}</b></td>
                <td>{r.customerPhone || <span className="muted">—</span>}</td>
                <td><span className="dpos-tag">{r.source}</span><br /><span className="dpos-tag solid">{r.isGst ? 'GST' : 'NON-GST'}</span>{r.paymentMode === 'split' && <div className="muted small">{splitText({ cash: r.payCash, upi: r.payUpi, card: r.payCard })}</div>}</td>
                <td className="due">{inr(r.total)}</td>
                <td className="r"><div className="dpos-rowact">
                  <span className={`dpos-pill ${r.status === 'voided' ? 'bad' : 'ok'}`}>{r.status === 'voided' ? 'Void' : 'Completed'}</span>
                  {r.returnCount > 0 && <span className="dpos-pill bad" title="A return invoice was made against this bill">↩ Returned</span>}
                  {r.webOrderId && r.status !== 'voided' && (manager ? <FulfilControl r={r} onAdvance={advance} /> : null)}
                  <a className="ra wa" title="Send invoice on WhatsApp" aria-label="Send on WhatsApp" href={waLink(r.customerPhone, `Hello${r.customerName ? ' ' + r.customerName : ''}, here is your invoice ${r.invoiceNo} for ${money(r.total)}: ${invoiceUrl(r.shareToken)}`)} target="_blank" rel="noopener noreferrer"><WaIcon /></a>
                  <a className="ra doc" title="Preview the invoice" aria-label="Preview invoice" href={`/invoice/${r.shareToken}`} onClick={e => { if (!(e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); openInvoice(r.invoiceNo, r) } }}><DocIcon /></a>
                  <button className="ra eye" title="Quick details" aria-label="Quick details" onClick={() => setQuick(r)}><EyeIcon /></button>
                  <button className="ra ret" title="Return items" aria-label="Return items" disabled={r.status === 'voided'} onClick={() => setRetFor(r.invoiceNo)}><ReturnIcon /></button>
                  {manager && <button className="ra edit" title="Edit this invoice" aria-label="Edit invoice" disabled={r.status === 'voided'} onClick={() => setEditFor(r.invoiceNo)}><PencilIcon /></button>}
                  {manager && <button className="ra del" title="Void this invoice" aria-label="Void invoice" disabled={r.status === 'voided'} onClick={() => voidIt(r)}><TrashIcon /></button>}
                </div></td></tr>
              {openNo === r.invoiceNo && <tr className="dpos-xrow"><td colSpan={7}>{!detail ? <span className="muted">Loading…</span> : <div className="dpos-xsum"><BillSummary bill={detail} /></div>}</td></tr>}</Fragment>) })}</tbody></table></div>)}
      </section>
      {sorted && sorted.length > shown && <button type="button" className="dpos-btn outline" style={{ margin: '10px auto', display: 'flex' }} onClick={() => setShown(x => x + 20)}>Show more ({sorted.length - shown} remaining)</button>}
      {retFor && <ReturnModal invoiceNo={retFor} onClose={() => setRetFor(null)} onDone={() => { setN(x => x + 1); onChanged?.() }} />}
      {editFor && <EditSaleModal invoiceNo={editFor} onClose={() => setEditFor(null)} onSaved={() => { setN(x => x + 1); onChanged?.() }} />}
      {quick && <OrderQuick r={quick} onClose={() => setQuick(null)} openInvoice={openInvoice} manager={manager} onEdited={() => setN(x => x + 1)} />}
    </>
  );
}

// ============================ advance order: booking window (opened from Billing) ============================
const ClockIcon = () => <Ico size={16}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></Ico>;

export function AdvanceModal({ total, onClose, onSave }) {
  const [dep, setDep] = useState(''); const [pay, setPay] = useState(blankPay); const [date, setDate] = useState(''); const [notes, setNotes] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState();
  const deposit = toPaise(dep);
  const submit = async e => {
    e.preventDefault(); setErr();
    if (!(deposit > 0)) return setErr('Enter the deposit amount received.');
    if (deposit > total) return setErr('The deposit cannot be more than the order total.');
    const pp = payParts(pay, deposit); if (pp.problem) return setErr(pp.problem);
    setBusy(true);
    try { await onSave({ deposit, depositMode: pp.mode, depositSplit: pp.split, deliveryDate: date || null, notes: notes.trim() || undefined }) } catch (x) { setErr(x.issues?.[0]?.message || x.message); setBusy(false) }
  };
  return (
    <Modal className="adv" title="Save as Advance Order" sub="Not counted as revenue until fully paid" onClose={onClose}>
      <form onSubmit={submit} className="adv-form">
        <div className="adv-total"><span>ORDER TOTAL</span><b>{inr(total)}</b></div>
        <label className="adv-l">DEPOSIT AMOUNT (S$) *<input autoFocus inputMode="decimal" value={dep} onChange={e => setDep(e.target.value)} placeholder="0.00" /></label>
        {deposit > 0 && deposit <= total && <p className="adv-due">Balance due: {inr(total - deposit)}</p>}
        <div><p className="adv-l">DEPOSIT PAYMENT MODE</p>
          <PayPicker value={pay} onChange={setPay} amount={deposit} label="Deposit payment mode" /></div>
        <label className="adv-l">EXPECTED DELIVERY DATE<input type="date" min={todayStr()} value={date} onChange={e => setDate(e.target.value)} /></label>
        <label className="adv-l">NOTES (OPTIONAL)<textarea rows={3} maxLength={500} value={notes} onChange={e => setNotes(e.target.value)} placeholder="e.g. Colour preference, follow-up needed…" /></label>
        <Err>{err}</Err>
        <button className="adv-go" disabled={busy}><ClockIcon /> {busy ? 'SAVING…' : 'CONFIRM ADVANCE ORDER'}</button>
      </form>
    </Modal>
  );
}

// Prints the deposit receipt of an advance order (not a tax invoice).
export function printAdvanceReceipt(adv, shopName) {
  const who = adv.customerName?.trim() || 'Guest';
  const w = window.open('', '_blank', 'width=420,height=640'); if (!w) return;
  const esc = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  w.document.write(`<!doctype html><title>Advance receipt ${esc(adv.code)}</title><body style="font-family:Arial,sans-serif;max-width:300px;margin:16px auto;color:#111"><h3 style="margin:0 0 4px;text-align:center">${esc(shopName || '')}</h3><p style="text-align:center;margin:0 0 12px;font-size:12px">ADVANCE RECEIPT · ${esc(adv.code)}</p><p style="margin:0 0 8px;font-size:13px">Customer: ${esc(who)}${adv.customerPhone ? ' · ' + esc(adv.customerPhone) : ''}</p><hr><p style="display:flex;justify-content:space-between;margin:8px 0"><span>Order total</span><b>${money(adv.total)}</b></p><p style="display:flex;justify-content:space-between;margin:8px 0"><span>Deposit paid</span><b>${money(adv.deposit)}</b></p><p style="margin:-2px 0 6px;font-size:12px;color:#555">${esc(splitText(depSplit(adv)))}</p><p style="display:flex;justify-content:space-between;margin:8px 0;font-size:16px"><b>Balance due</b><b>${money(adv.balance)}</b></p>${adv.deliveryDate ? '<p style="font-size:12px">Expected: ' + esc(adv.deliveryDate) + '</p>' : ''}<hr><p style="font-size:11px;text-align:center">Not a tax invoice. The bill is issued when the order is collected.</p><script>onload=()=>{print()}<\/script>`);
  w.document.close();
  }

// Shown right after an advance order is saved: the receipt for the deposit, then the order lives in Advance Orders (and in Order History once billed).
export function AdvanceDone({ adv, shop, onClose, onView }) {
  const who = adv.customerName?.trim() || 'Guest';
  const text = `Hello${adv.customerName ? ' ' + adv.customerName : ''}, your advance order ${adv.code} with ${shop?.name || 'us'} is booked. Order total ${money(adv.total)}, deposit paid ${money(adv.deposit)}, balance due ${money(adv.balance)}${adv.deliveryDate ? ', expected on ' + adv.deliveryDate : ''}. Thank you!`;
  const print = () => printAdvanceReceipt(adv, shop?.name);
  return (
    <div className="dpos-modal" role="dialog" aria-modal="true" aria-label="Advance order saved" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="dpos-sheet dpos-done adv-done">
        <div className="dpos-done-head">
          <div><h2>Advance Order Saved <span className="adv-tag">DEPOSIT</span></h2><p className="oid">#{adv.code}</p></div>
          <button className="dpos-btn" onClick={onClose}><Icon n="plus" size={14} />New sale</button>
        </div>
        <section className="dpos-done-card">
          <div className="dpos-done-top"><span>ADVANCE RECEIPT — {who.toUpperCase()}</span></div>
          <div className="dpos-done-row"><span>Order Total</span><b className="big">{money(adv.total)}</b></div>
          <div className="dpos-done-row"><span>Deposit Paid<small className="adv-split">{splitText(depSplit(adv))}</small></span><b className="adv-paid">{money(adv.deposit)}</b></div>
          <div className="adv-bal"><span>Balance Due</span><b>{money(adv.balance)}</b></div>
        </section>
        <section className="dpos-done-card items"><p className="dpos-done-l">ORDER SPLIT-UP</p><BillSummary bill={adv} /></section>
        <div className="dpos-done-act">
          <button className="dpos-btn outline" onClick={print}><Ico size={15}><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" /><rect x="7" y="14" width="10" height="7" rx="1" /></Ico>Print receipt</button>
          <a className="dpos-btn wa" href={waLink(adv.customerPhone, text)} target="_blank" rel="noopener noreferrer"><WaIcon />WhatsApp</a>
          <button className="dpos-btn" onClick={onClose}><Icon n="plus" size={14} />New sale</button>
        </div>
        <p className="adv-view"><button type="button" className="link-u" onClick={onView}>View in Advance Orders →</button></p>
      </div>
    </div>
  );
}

const ADV_STATUS = { pending: ['Pending', 'warn'], ready: ['Ready', 'ok'], completed: ['Billed', 'ok'], cancelled: ['Cancelled', 'bad'] };

function AdvanceDetail({ code, manager, onClose, onChanged, onBilled }) {
  const nav = useNavigate();
  const [a, setA] = useState(null); const [err, setErr] = useState(); const [pay, setPay] = useState(blankPay); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/admin/pos/advances/' + encodeURIComponent(code)).then(x => { setA(x); setErr() }).catch(e => setErr(e.message)), [code]);
  useEffect(() => { load() }, [load]);
  const act = async fn => { setBusy(true); setErr(); try { await fn(); await load(); onChanged() } catch (e) { setErr(e.message) } finally { setBusy(false) } };
  const setStatus = s => act(() => api(`/admin/pos/advances/${encodeURIComponent(code)}/status`, { method: 'PATCH', body: { status: s } }));
  const bill = () => { const pp = payParts(pay, a.balance); if (pp.problem) return setErr(pp.problem); act(async () => { const out = await api(`/admin/pos/advances/${encodeURIComponent(code)}/finalize`, { method: 'POST', body: { balanceMode: pp.mode, balanceSplit: pp.split } }); onBilled(out.sale) }) };
  const open = a && (a.status === 'pending' || a.status === 'ready');
  const [sale, setSale] = useState(null);
  useEffect(() => { if (a?.invoiceNo) api('/admin/pos/sales/' + encodeURIComponent(a.invoiceNo)).then(d => setSale(d.sale || d)).catch(() => {}) }, [a?.invoiceNo]);
  const [lab, tone] = a ? ADV_STATUS[a.status] : [];
  return (
    <Modal title={a ? `Advance order ${a.code}` : 'Advance order'} sub={a ? `${a.customerName || 'Walk-in customer'}${a.customerPhone ? ' · ' + a.customerPhone : ''}` : ''} wide onClose={onClose}>
      <Err>{err}</Err>
      {!a ? <Empty>Loading…</Empty> : (
        <div style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><span className={`dpos-pill ${tone}`}>{lab}</span>{a.deliveryDate && <span className="muted small">Delivery {longDate(a.deliveryDate)}</span>}{a.isGst && <span className="dpos-pill">GST</span>}{a.invoiceNo && <button className="link-u small" onClick={() => onBilled(null, a.invoiceNo)}>Billed as {a.invoiceNo}</button>}</div>
          <div className="dpos-tw"><table><thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Price</th><th className="r">Amount</th></tr></thead>
            <tbody>{a.items.map((i, n) => <tr key={n}><td><b>{i.name}</b>{i.size ? <span className="muted small"> ({i.size}{i.color && i.color !== 'Default' ? `, ${i.color}` : ''})</span> : null}</td><td className="r">{i.qty}</td><td className="r">{inr(i.price)}</td><td className="r">{inr(i.price * i.qty)}</td></tr>)}</tbody></table></div>
          <div className="dpos-box"><BillSummary bill={a} sale={sale} /></div>
          {a.notes && <p className="sub">Note: {a.notes}</p>}
          {open && <div className="dpos-box" style={{ display: 'grid', gap: 10 }}>
            <p className="muted small" style={{ fontWeight: 800, letterSpacing: '.1em', margin: 0 }}>BALANCE RECEIVED BY</p>
            <PayPicker value={pay} onChange={setPay} amount={a.balance} label="Balance paid by" />
            <button className="dpos-cta" disabled={busy} onClick={bill}>{busy ? 'Billing…' : `Collect ${inr(a.balance)} & generate bill`}</button></div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {open && <button className="dpos-btn ghost" disabled={busy} onClick={() => setStatus(a.status === 'pending' ? 'ready' : 'pending')}>{a.status === 'pending' ? 'Mark ready for collection' : 'Back to pending'}</button>}
            {open && manager && <button className="dpos-btn danger" disabled={busy} onClick={() => confirm(`Cancel ${a.code}? Remember to hand back the ${inr(a.deposit)} advance.`) && setStatus('cancelled')}>Cancel order</button>}
            {a.invoiceNo && <button className="dpos-btn" onClick={() => onBilled(null, a.invoiceNo)}>View invoice</button>}
          </div>
        </div>)}
    </Modal>
  );
}

const ADV_PERIODS = [['all', 'All Time'], ['today', 'Today'], ['week', 'This Week'], ['month', 'This Month'], ['year', 'This Year']];
export function AdvanceOrders({ manager, tick, onBilled, initialCode, openInvoice }) {
  const [retFor, setRetFor] = useState(null); const [editFor, setEditFor] = useState(null);
  const cancelAdv = async r => { if (!confirm(`Cancel ${r.code}? Remember to hand back the ${inr(r.deposit)} advance.`)) return; try { await api(`/admin/pos/advances/${encodeURIComponent(r.code)}/status`, { method: 'PATCH', body: { status: 'cancelled' } }); setN(x => x + 1) } catch (e) { setErr(e.message) } };
  const setReady = async (r, status) => { try { await api(`/admin/pos/advances/${encodeURIComponent(r.code)}/status`, { method: 'PATCH', body: { status } }); setN(x => x + 1) } catch (e) { setErr(e.message) } };
  const { site } = useApp();
  const [f, setF] = useState({ id: '', name: '', phone: '', status: 'all' }); const [range, setRange] = useState({ from: '', to: '' });
  const [rows, setRows] = useState(null); const [err, setErr] = useState(); const [sel, setSel] = useState(initialCode || null); const [n, setN] = useState(0);
  useEffect(() => { api('/admin/pos/advances').then(r => { setRows(r); setErr() }).catch(e => setErr(e.message)) }, [tick, n]);
  const today = todayStr();
  const dayOf = r => istDay(r.createdAt);
  const inRange = r => (!range.from || dayOf(r) >= range.from) && (!range.to || dayOf(r) <= range.to);
  const has = (v, t) => String(v || '').toLowerCase().includes(t.trim().toLowerCase());
  const shown = useMemo(() => (rows || []).filter(r => inRange(r) && (!f.id.trim() || has(r.code, f.id)) && (!f.name.trim() || has(r.customerName, f.name))
    && (!f.phone.trim() || String(r.customerPhone || '').replace(/\D/g, '').includes(f.phone.replace(/\D/g, ''))) && (f.status === 'all' || r.status === f.status)), [rows, range, f]); // eslint-disable-line react-hooks/exhaustive-deps
  const inP = (rows || []).filter(inRange);
  const openP = inP.filter(r => ['pending', 'ready'].includes(r.status));
  const activePeriod = ADV_PERIODS.find(([p]) => { const v = chipValue(p); return v.from === range.from && v.to === range.to })?.[0];
  const setDelivery = async (r, date) => { try { await api(`/admin/pos/advances/${encodeURIComponent(r.code)}/delivery`, { method: 'PATCH', body: { date: date || null } }); setN(x => x + 1) } catch (e) { setErr(e.message) } };
  const onStatus = (r, v) => v === 'cancelled' ? cancelAdv(r) : v === 'completed' ? setSel(r.code) : setReady(r, v);
  const printRow = async r => {
    if (r.invoiceNo && r.shareToken) return openInvoice?.(r.invoiceNo, r);
    try { printAdvanceReceipt(await api('/admin/pos/advances/' + encodeURIComponent(r.code)), site?.store?.name) } catch (e) { setErr(e.message) }
  };
  const time = iso => new Date(iso).toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Singapore' });
  return (
    <div className="ao">
      <div className="hmm-top">
        <div className="hmm-period"><span>Period:</span>{ADV_PERIODS.map(([p, l]) => <button key={p} type="button" className={activePeriod === p ? 'on' : ''} onClick={() => { const v = chipValue(p); setRange({ from: v.from, to: v.to }) }}>{l}</button>)}</div>
        <div className="hmm-dates">From:<input type="date" aria-label="From date" value={range.from} onChange={e => setRange({ ...range, from: e.target.value })} />To:<input type="date" aria-label="To date" value={range.to} onChange={e => setRange({ ...range, to: e.target.value })} /></div>
        <ExportCsv name="advance-orders" label="Export CSV" className="hmm-btn accent" header={['Deposit ID', 'Date', 'Customer', 'Mobile', 'Status', 'Delivery date', 'Total (S$)', 'Paid (S$)', 'Balance (S$)']}
          rows={shown.map(a => [a.code, dayOf(a), a.customerName, a.customerPhone, a.status, a.deliveryDate || '', (a.total / 100).toFixed(2), (a.deposit / 100).toFixed(2), (a.balance / 100).toFixed(2)])} />
      </div>
      <div className="ao-kpis">
        <div className="ao-k"><div><span>OUTSTANDING BALANCE</span><b>{rows ? money(openP.reduce((t, r) => t + (r.balance || 0), 0)) : '…'}</b></div><i className="red"><b>S$</b></i></div>
        <div className="ao-k"><div><span>READY FOR COLLECTION</span><b>{rows ? inP.filter(r => r.status === 'ready').length : '…'}</b></div><i className="blue"><Ico size={20}><path d="M21 8 12 3 3 8v8l9 5 9-5Z" /><path d="m3 8 9 5 9-5M12 13v8" /></Ico></i></div>
        <div className="ao-k"><div><span>COMPLETED DEPOSITS</span><b>{rows ? inP.filter(r => r.status === 'completed').length : '…'}</b></div><i className="green"><Ico size={20}><circle cx="12" cy="12" r="9" /><path d="m8 12.5 3 3 5-6" /></Ico></i></div>
      </div>
      <div className="hmm-filters ao-filters">
        <label>Search Deposit ID<span className="hmm-search"><Ico size={15}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Ico><input type="search" value={f.id} onChange={e => setF({ ...f, id: e.target.value })} placeholder="e.g. DEP-…" /></span></label>
        <label>Customer Name<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Search name…" /></label>
        <label>Customer Phone<input value={f.phone} inputMode="tel" onChange={e => setF({ ...f, phone: e.target.value })} placeholder="Search phone…" /></label>
        <label>Order Status<select value={f.status} onChange={e => setF({ ...f, status: e.target.value })}><option value="all">All Statuses</option><option value="pending">Pending</option><option value="ready">Ready</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>
      </div>
      <Err>{err}</Err>
      <section className="ao-card">
        {!rows ? <Empty>Loading…</Empty> : !shown.length ? <Empty>No advance orders here. Add items in Billing and press “Save as advance order”.</Empty> : (
          <div className="dpos-tw"><table className="ao-table"><thead><tr><th>Deposit ID</th><th>Date &amp; Time</th><th>Customer Name</th><th>Mobile Number</th><th>Total Due</th><th>Delivery</th><th className="r">Status</th></tr></thead>
            <tbody>{shown.map(r => { const open = ['pending', 'ready'].includes(r.status); const late = r.deliveryDate && r.deliveryDate < today && open; return (
              <tr key={r.code}>
                <td className="ao-id">{r.code}</td>
                <td><b>{longDate(dayOf(r))}</b><small className="ao-time">{time(r.createdAt)}</small></td>
                <td><b>{r.customerName || 'Guest'}</b></td>
                <td className="ao-mono">{r.customerPhone || '—'}</td>
                <td><b className="ao-total">{money(r.total)}</b><small className="ao-paid">Paid {money(r.deposit)}</small>{open && r.balance > 0 && <small className="ao-bal">Balance {money(r.balance)}</small>}{r.status === 'completed' && r.balance > 0 && <small className="ao-paid">Balance {money(r.balance)} paid</small>}</td>
                <td>{open ? <input type="date" className={`ao-date ${late ? 'late' : ''}`} aria-label={`Delivery date of ${r.code}`} value={r.deliveryDate || ''} onChange={e => setDelivery(r, e.target.value)} /> : <span className="muted">{r.deliveryDate ? longDate(r.deliveryDate) : '—'}</span>}</td>
                <td className="r"><div className="ao-st">
                  {open ? <select className={`ao-sel ${r.status}`} value={r.status} aria-label={`Status of ${r.code}`} onChange={e => onStatus(r, e.target.value)}>
                      <option value="pending">Pending</option><option value="ready">Ready</option><option value="completed">Completed (collect)</option>{manager && <option value="cancelled">Cancelled</option>}</select>
                    : <span className={`ao-sel ${r.status}`}>{r.status === 'completed' ? 'Completed' : 'Cancelled'}</span>}
                  <div className="ao-acts">
                    <a className="ao-ib wa" title={r.invoiceNo ? 'Send invoice on WhatsApp' : 'Message on WhatsApp'} aria-label="Message on WhatsApp" href={waLink(r.customerPhone, r.invoiceNo && r.shareToken ? `Hello${r.customerName ? ' ' + r.customerName : ''}, here is your invoice ${r.invoiceNo} for ${money(r.total)}: ${invoiceUrl(r.shareToken)}` : `Hello${r.customerName ? ' ' + r.customerName : ''}, your advance order ${r.code}: total ${money(r.total)}, paid ${money(r.deposit)}, balance ${money(r.balance)}.`)} target="_blank" rel="noreferrer"><WaIcon /></a>
                    <button type="button" className="ao-ib doc" title={r.invoiceNo ? 'Open the invoice' : 'The invoice is made when the order is collected and billed'} aria-label="Open the invoice" disabled={!(r.invoiceNo && r.shareToken)} onClick={() => openInvoice?.(r.invoiceNo, r)}><DocIcon /></button>
                    <button type="button" className="ao-ib print" title={r.invoiceNo ? 'Print the invoice' : 'Print the deposit receipt'} aria-label="Print" onClick={() => printRow(r)}><Ico size={16}><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" /><rect x="7" y="14" width="10" height="7" rx="1" /></Ico></button>
                    <button type="button" className="ao-ib eye" title="Open the order" aria-label="Open the order" onClick={() => setSel(r.code)}><EyeIcon /></button>
                    <button type="button" className="ao-ib pay" title={open ? 'Collect the balance and bill' : 'Already billed or cancelled'} aria-label="Collect balance" disabled={!open} onClick={() => setSel(r.code)}><b>S$</b></button>
                    <button type="button" className="ao-ib del" title={open ? 'Cancel this advance order' : 'Only open orders can be cancelled'} aria-label="Cancel advance order" disabled={!manager || !open} onClick={() => cancelAdv(r)}><TrashIcon /></button>
                  </div>
                </div></td></tr>) })}</tbody></table></div>)}
      </section>
      {retFor && <ReturnModal invoiceNo={retFor} onClose={() => setRetFor(null)} onDone={() => setN(x => x + 1)} />}
      {editFor && <EditSaleModal invoiceNo={editFor} onClose={() => setEditFor(null)} onSaved={() => setN(x => x + 1)} />}
      {sel && <AdvanceDetail code={sel} manager={manager} onClose={() => setSel(null)} onChanged={() => setN(x => x + 1)} onBilled={(sale, invoiceNo) => { setSel(null); setN(x => x + 1); onBilled(sale, invoiceNo) }} />}
    </div>
  );
}

// ============================ "Bill generated" window after Complete sale ============================
export function BillDone({ sale, shop, onClose }) {
  const nav = useNavigate();
  const [ps, setPs] = useState(false);
  const received = sale.paymentMode === 'cash' ? (sale.cashTendered || sale.total) : sale.total;
  const link = invoiceUrl(sale.shareToken);
  useEffect(() => { const k = e => e.key === 'Escape' && !ps && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k) }, [onClose, ps]);
  return (
    <div className="dpos-modal" role="dialog" aria-modal="true" aria-label="Bill generated" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="dpos-sheet dpos-done bill-done">
        <div className="dpos-done-head">
          <div><h2>Bill Generated <span className="dpos-tag solid">{sale.isGst ? 'GST' : 'NON-GST'}</span></h2><p className="oid">#{sale.invoiceNo}</p></div>
          <button className="dpos-btn" onClick={onClose}><Icon n="plus" size={14} />New sale</button>
        </div>
        <p className="dpos-done-rot">Rotate your phone for the full bill</p>
        <section className="dpos-done-card">
          <div className="dpos-done-top"><span>PAYMENT RECEIPT</span><span className="dpos-tag">{(MODE[sale.paymentMode] || '').toUpperCase()}</span></div>
          <div className="dpos-done-row"><span>Grand Total</span><b className="big">{money(sale.total)}</b></div>
          <div className="dpos-done-row"><span>Amount Received</span><b>{money(received)}</b></div>
          <div className="dpos-done-bal"><span>Balance Returned</span><b>{money(sale.change || 0)}</b></div>
        </section>
        <div className="dpos-done-act">
          <button className="dpos-btn outline" onClick={() => setPs(true)}><Ico size={15}><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" /><rect x="7" y="14" width="10" height="7" rx="1" /></Ico>Print receipt</button>
          <button className="dpos-btn outline" onClick={() => nav('/invoice/' + sale.shareToken)}><EyeIcon />View</button>
          <a className="dpos-btn wa" href={waLink(sale.customerPhone, `Hello${sale.customerName ? ' ' + sale.customerName : ''}, here is your invoice ${sale.invoiceNo} from ${shop?.name || 'us'} for ${money(sale.total)}: ${link}`)} target="_blank" rel="noopener noreferrer"><WaIcon />WhatsApp invoice</a>
          <button className="dpos-btn" onClick={onClose}><Icon n="plus" size={14} />New sale</button>
        </div>
        <div className="dpos-done-cols">
        <section className="dpos-done-card items">
          <p className="dpos-done-l">ITEMS SOLD</p>
          {sale.items.map((i, n) => <div key={n} className="dpos-done-item"><span><b>{i.name}</b> <small className="muted">× {i.quantity} piece{i.quantity > 1 ? 's' : ''}</small></span><span>{money(i.lineTotal)}</span></div>)}
        </section>
        <section className="dpos-done-card items"><p className="dpos-done-l">BILL SPLIT-UP</p><BillSummary bill={sale} /></section>
        </div>
      </div>
      {ps && <PrintSettings onClose={() => setPs(false)} onPrint={({ type, paper }) => { setPs(false); window.open(`/invoice/${sale.shareToken}?fmt=${type === 'thermal' ? 'thermal' : 'a4'}&size=${paper}&print=1`, '_blank') }} />}
    </div>
  );
}

// ============================ analytics -> Coupons tab: Discount Summary + Promo Campaign Performance ============================
export function CouponPanel({ rep, openInvoice }) {
  const [q, setQ] = useState('');
  if (!rep) return <Empty>Loading…</Empty>;
  const t = q.trim().toLowerCase();
  const list = rep.discountedList.filter(r => !t || [r.invoiceNo, r.customerName, r.customerPhone, r.couponCode, (r.discount / 100).toString(), String(r.discount / 100)].some(v => String(v ?? '').toLowerCase().includes(t)));
  const avg = rep.discountedBills ? Math.round(rep.discounts / rep.discountedBills) : 0;
  return (
    <div className="dpos-cp">
      <section className="dpos-card"><h2>Discount Summary</h2>
        <div className="dpos-cp-stats">
          <div className="dpos-cp-s"><span>TOTAL DISCOUNTS GIVEN <i>%</i></span><b className="acc">{inr(rep.discounts)}</b></div>
          <div className="dpos-cp-s"><span>DISCOUNTED ORDERS</span><b>{rep.discountedBills}</b></div>
          <div className="dpos-cp-s"><span>AVG DISCOUNT PER ORDER</span><b>{inr(avg)}</b></div>
        </div>
      </section>
      <section className="dpos-card">
        <div className="dpos-head" style={{ marginBottom: 12 }}><h2 style={{ marginBottom: 0 }}>Promo Campaign Performance</h2>
          <label className="dpos-search"><Ico size={16}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></Ico><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search code/mobile/amount…" aria-label="Search discounted orders" /></label></div>
        {!list.length ? <p className="dpos-empty dark">No promotional discounts given in this period.</p> : (
          <div className="dpos-tw"><table><thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Mobile</th><th>Coupon</th><th className="r">Discount</th><th className="r">Bill total</th></tr></thead>
            <tbody>{list.map(r => (
              <tr key={r.invoiceNo} className="click" tabIndex={0} onClick={() => openInvoice(r.invoiceNo, r)} onKeyDown={e => e.key === 'Enter' && openInvoice(r.invoiceNo, r)}>
                <td className="oid">{r.invoiceNo}</td><td>{longDate(r.billDate)}</td><td>{r.customerName || 'Guest'}</td><td>{r.customerPhone || '—'}</td>
                <td>{r.couponCode ? <span className="dpos-tag solid">{r.couponCode}</span> : <span className="dpos-tag">Manual</span>}</td><td className="r due">{inr(r.discount)}</td><td className="r">{inr(r.total)}</td></tr>))}</tbody></table></div>)}
      </section>
    </div>
  );
}
