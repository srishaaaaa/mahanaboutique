import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import PrintSettings, { readPrintPrefs } from '../components/PrintSettings';
import { EyeIcon } from './PosOrders';
import { useApp } from '../context/App';
import { measureSheetHtml, printHtml } from '../lib/measureSheet';
import { api } from '../lib/api';
import { inr } from '../lib/format';
import { longDate, money } from '../lib/invoiceFormat';
import { PeriodFilter, periodRange, usePeriod } from '../components/PeriodFilter';
import ExportCsv from '../components/ExportCsv';
import { BACK_NECKS, FRONT_NECKS } from '../components/NeckPicker';
import { CM_FIELDS, measureSummary } from '../components/MeasureModal';

const iconOf = (list, v) => list.find(([l]) => l === v)?.[1];
const STATUS = { pending: 'Pending', completed: 'Completed', cancelled: 'Cancelled' };

function Spec({ label, children }) { return <div className="ms-spec"><small>{label}</small><b>{children}</b></div> }

// One measured line: neck styles with their drawings, sleeve, sizes in cm, due date and remarks.
function Line({ it }) {
  const m = it.measure || {};
  const cms = CM_FIELDS.filter(([k]) => m.cm?.[k]);
  return (
    <div className="ms-line">
      <div className="ms-line-h"><b>{it.name}{it.quantity > 1 ? ` × ${it.quantity}` : ''}</b><span>{money(it.lineTotal)}</span></div>
      <div className="ms-specs">
        {m.frontNeck && <Spec label="FRONT NECK"><span className="ms-ic">{iconOf(FRONT_NECKS, m.frontNeck)}</span>{m.frontNeck}</Spec>}
        {m.backNeck && <Spec label="BACK NECK"><span className="ms-ic">{iconOf(BACK_NECKS, m.backNeck)}</span>{m.backNeck}</Spec>}
        {m.sleeveType && <Spec label="SLEEVE TYPE">{m.sleeveType}</Spec>}
        {m.sleeveLength && <Spec label="SLEEVE LENGTH">{m.sleeveLength}</Spec>}
        {m.dueDate && <Spec label="DUE DATE">{longDate(m.dueDate)}</Spec>}
      </div>
      {cms.length > 0 && <div className="ms-cm">{cms.map(([k, l]) => <div key={k}><small>{l.toUpperCase()}</small><b>{m.cm[k]} cm</b></div>)}</div>}
      {m.remarks?.length > 0 && <div className="ms-rem"><small>REMARKS</small><ul>{m.remarks.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}
    </div>
  );
}

const PrintI = () => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" /><rect x="7" y="14" width="10" height="7" rx="1" /></svg>;
const TrashI = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>;

function SheetPreview({ html, title, onPrint, onClose }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k) }, [onClose]);
  const full = () => { const url = URL.createObjectURL(new Blob([html], { type: 'text/html' })); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000) };
  return (
    <div className="msv" role="dialog" aria-modal="true" aria-label="Measurement preview" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="msv-box">
        <div className="msv-head"><span className="msv-dot" /><b>Measurement Preview</b><small>{title}</small>
          <div className="msv-acts"><button type="button" onClick={onPrint}><PrintI /><span>Print</span></button><button type="button" onClick={full}><span>Full Page</span></button>
            <button type="button" className="msv-x" aria-label="Close preview" onClick={onClose}>✕</button></div></div>
        <iframe title="Measurement preview" srcDoc={html} className="msv-frame" />
      </div>
    </div>
  );
}

// Measurements: every bill that has stitching lines, with the measurements taken and where the work stands.
export default function PosMeasurements() {
  const [f, setF] = useState({ q: '', name: '', phone: '', status: 'all' }); const [per, setPer] = usePeriod('all');
  const [data, setData] = useState(null); const [err, setErr] = useState(); const [open, setOpen] = useState({}); const [n, setN] = useState(0);
  const [from, to] = periodRange(per);
  useEffect(() => {
    const t = setTimeout(() => {
      const p = new URLSearchParams({ q: f.q, name: f.name, phone: f.phone, status: f.status }); if (from) p.set('from', from); if (to) p.set('to', to);
      api('/admin/pos/measurements?' + p).then(d => { setData(d); setErr() }).catch(e => setErr(e.message));
    }, 220);
    return () => clearTimeout(t);
  }, [f, from, to, n]);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const setStatus = async (b, status) => { try { await api(`/admin/pos/sales/${encodeURIComponent(b.invoiceNo)}/tailoring`, { method: 'PATCH', body: { status } }); setN(x => x + 1) } catch (e) { setErr(e.message) } };
  const c = data?.counts;
  const tiles = [['all', 'TOTAL BILLS', c?.all, ''], ['pending', 'PENDING', c?.pending, 'warn'], ['completed', 'COMPLETED', c?.completed, 'ok'], ['cancelled', 'CANCELLED', c?.cancelled, 'bad']];
  const bills = data?.bills || [];
  const { site, user } = useApp(); const manager = ['owner', 'admin'].includes(user?.role);
  // pv: the measurement sheet being previewed ({ list, html }); ps: printer choice being asked ({ list })
  const [pv, setPv] = useState(null); const [ps, setPs] = useState(null);
  const sheetTitle = list => list.length === 1 ? `#${list[0].invoiceNo}` : `${list.length} bills`;
  const preview = list => list.length && setPv({ list, html: measureSheetHtml(list, readPrintPrefs(), site?.store) });
  const remove = async b => {
    if (!confirm(`Delete the measurements of ${b.invoiceNo}? The ${b.kind === 'advance' ? 'advance order' : 'bill'} itself is kept.`)) return;
    try { await api(`/admin/pos/measurements/${b.kind === 'advance' ? 'advance' : 'bill'}/${encodeURIComponent(b.invoiceNo)}`, { method: 'DELETE' }); setN(x => x + 1) } catch (e) { setErr(e.message) }
  };
  return (
    <div className="ms">
      <div className="ms-top">
        <span />
        <div className="ms-top-a"><PeriodFilter value={per} onChange={setPer} />
          <ExportCsv name="measurements" header={['Invoice', 'Date', 'Customer', 'Mobile', 'Status', 'Item', 'Price ($)', 'Measurements']}
            rows={bills.flatMap(b => b.items.map(i => [b.invoiceNo, b.billDate, b.customerName, b.customerPhone, STATUS[b.status], i.name, (i.lineTotal / 100).toFixed(2), measureSummary(i.measure)]))} />
          <button type="button" className="dpos-btn outline" disabled={!bills.length} onClick={() => preview(bills)} title="Measurement sheets of every bill shown"><EyeIcon /> Preview</button>
          <Link className="dpos-btn outline" to="/admin/billing/stitching-designs" title="Your own neck designs and sleeve options">Options</Link></div>
      </div>
      <div className="ms-tiles">{tiles.map(([v, l, k, tone]) => <button key={v} type="button" className={`ms-tile ${tone} ${f.status === v ? 'on' : ''}`} aria-pressed={f.status === v} onClick={() => setF({ ...f, status: v })}><small>{l}</small><b>{k ?? '…'}</b></button>)}</div>
      <section className="dpos-card ms-filters">
        <label className="f">Search order ID<input type="search" value={f.q} onChange={set('q')} placeholder="e.g. DP-2026-…" /></label>
        <label className="f">Customer name<input value={f.name} onChange={set('name')} placeholder="Search name…" /></label>
        <label className="f">Customer phone<input value={f.phone} inputMode="tel" onChange={set('phone')} placeholder="Search phone…" /></label>
        <label className="f">Status<select value={f.status} onChange={set('status')}><option value="all">All statuses</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>
      </section>
      {err && <p className="dpos-err" role="alert">{err}</p>}
      {!data ? <p className="dpos-empty">Loading…</p> : !bills.length ? <div className="dpos-card"><p className="dpos-empty">No bills with measurements here. Add a service in Billing and take its measurements.</p></div> : (
        <ul className="ms-list">{bills.map(b => (
          <li key={b.invoiceNo} className="ms-card">
            <div className="ms-head">
              <div className="ms-who"><div><b>{b.customerName || 'Guest'}</b><span className="ms-inv">{b.invoiceNo}</span>{b.kind === 'advance' && <span className="ms-adv">ADVANCE</span>}</div>
                <small>{b.customerPhone || '—'} · {longDate(b.billDate)} · {b.items.length} item{b.items.length === 1 ? '' : 's'}</small></div>
              <div className="ms-act">
                {b.kind === 'advance' ? <span className="ms-st warn" title="Advance order: becomes a bill when the customer collects">Pending</span> : b.status === 'cancelled' ? <span className="ms-st bad">Cancelled</span>
                  : <select className={`ms-st ${b.status === 'completed' ? 'ok' : 'warn'}`} value={b.status} aria-label={`Status of ${b.invoiceNo}`} onChange={e => setStatus(b, e.target.value)}><option value="pending">Pending</option><option value="completed">Completed</option></select>}
                <button type="button" className="ms-ib" title="Preview measurement sheet" aria-label={`Preview measurement sheet ${b.invoiceNo}`} onClick={() => preview([b])}><EyeIcon /></button>
                <button type="button" className="ms-ib print" title="Print measurement sheet" aria-label={`Print measurement sheet ${b.invoiceNo}`} onClick={() => setPs({ list: [b] })}><PrintI /></button>
                {manager && <button type="button" className="ms-ib del" title="Delete measurements" aria-label={`Delete measurements of ${b.invoiceNo}`} onClick={() => remove(b)}><TrashI /></button>}
                <button type="button" className={`ms-chev ${open[b.invoiceNo] ? 'on' : ''}`} aria-expanded={!!open[b.invoiceNo]} aria-label={open[b.invoiceNo] ? 'Hide measurements' : 'Show measurements'} onClick={() => setOpen({ ...open, [b.invoiceNo]: !open[b.invoiceNo] })}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
              </div>
            </div>
            {open[b.invoiceNo] && <div className="ms-body">{b.customerAddress && <p className="ms-addr">Address: {b.customerAddress}</p>}{b.items.map((it, i) => <Line key={i} it={it} />)}</div>}
          </li>))}</ul>)}
      {pv && <SheetPreview html={pv.html} title={sheetTitle(pv.list)} onClose={() => setPv(null)} onPrint={() => setPs({ list: pv.list, fromPreview: true })} />}
      {ps && <PrintSettings onClose={() => setPs(null)} onPrint={prefs => {
        const html = measureSheetHtml(ps.list, prefs, site?.store); setPs(null);
        if (ps.fromPreview) setPv({ list: ps.list, html }); // show it the way it will print
        printHtml(html);
      }} />}
    </div>
  );
}
