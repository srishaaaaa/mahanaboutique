import { useEffect, useState } from 'react';
import PrintSettings, { readPrintPrefs } from '../components/PrintSettings';
import { useApp } from '../context/App';
import { api } from '../lib/api';
import ExportCsv from '../components/ExportCsv';
import { chipValue } from '../components/PeriodFilter';
import { BACK_NECKS, FRONT_NECKS } from '../components/NeckPicker';
import { CM_FIELDS } from '../components/MeasureModal';
import { measureSheetHtml, printHtml } from '../lib/measureSheet';
import { StitchingDesigns } from './PosStitching';

// Measurements, laid out like HM Boutique's: period + From / To, Export Excel and Preview; status tiles; search card with
// Options and Refresh; one card per bill (or open advance order) with status, preview, print, delete and the details.
const PERIODS = [['all', 'All Time'], ['today', 'Today'], ['week', 'This Week'], ['month', 'This Month'], ['year', 'This Year']];
const STATUS = { pending: 'Pending', completed: 'Completed', cancelled: 'Cancelled' };
const fmt = d => d ? new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '-';
const cash = c => '$' + (Number(c || 0) / 100).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const iconOf = (list, v) => list.find(([l]) => l === v)?.[1];

const I = ({ d, size = 16, children }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d ? <path d={d} /> : children}</svg>;
const Ruler = p => <I {...p}><path d="M3 17 17 3l4 4L7 21z" /><path d="M7 13l2 2M10 10l2 2M13 7l2 2" /></I>;
const Eye = () => <I><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></I>;
const Printer = () => <I><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" /><rect x="7" y="14" width="10" height="7" rx="1" /></I>;
const Trash = () => <I d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />;
const Chevron = ({ open }) => <span className={`hmm-chev ${open ? 'on' : ''}`}><I d="m6 9 6 6 6-6" /></span>;
const Search = () => <I size={15}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></I>;
const Phone = () => <I size={12} d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />;
const Cal = () => <I size={12}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 11h18" /></I>;
const Gear = () => <I size={14}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></I>;
const Refresh = ({ spin }) => <span className={`hmm-rf ${spin ? 'spin' : ''}`}><I size={14} d="M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5" /></span>;

function SheetPreview({ html, title, onPrint, onClose }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k) }, [onClose]);
  const full = () => { const url = URL.createObjectURL(new Blob([html], { type: 'text/html' })); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000) };
  return (
    <div className="msv" role="dialog" aria-modal="true" aria-label="Measurement preview" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="msv-box">
        <div className="msv-head"><span className="msv-dot" /><b>Measurement Preview</b><small>{title}</small>
          <div className="msv-acts"><button type="button" onClick={onPrint}><Printer /><span>Print</span></button><button type="button" onClick={full}><span>Full Page</span></button>
            <button type="button" className="msv-x" aria-label="Close preview" onClick={onClose}>✕</button></div></div>
        <iframe title="Measurement preview" srcDoc={html} className="msv-frame" />
      </div>
    </div>
  );
}

function Info({ label, value, list }) {
  return <div className="hmm-info"><small>{label}</small><b>{list && value && <span className="hmm-ic">{iconOf(list, value)}</span>}{value || '-'}</b></div>;
}

export default function PosMeasurements() {
  const { site, user } = useApp(); const manager = ['owner', 'admin'].includes(user?.role);
  const [range, setRange] = useState({ from: '', to: '' });
  const [f, setF] = useState({ q: '', name: '', phone: '', status: 'all' });
  const [data, setData] = useState(null); const [err, setErr] = useState(); const [loading, setLoading] = useState(false); const [n, setN] = useState(0);
  const [openId, setOpenId] = useState(null); const [showOptions, setShowOptions] = useState(false);
  const [pv, setPv] = useState(null); const [ps, setPs] = useState(null); // measurement-sheet preview / printer choice
  const activePeriod = PERIODS.find(([p]) => { const v = chipValue(p); return v.from === range.from && v.to === range.to })?.[0];
  useEffect(() => {
    const t = setTimeout(() => {
      const p = new URLSearchParams({ q: f.q, name: f.name, phone: f.phone, status: f.status }); if (range.from) p.set('from', range.from); if (range.to) p.set('to', range.to);
      setLoading(true);
      api('/admin/pos/measurements?' + p).then(d => { setData(d); setErr() }).catch(e => setErr(e.message)).finally(() => setLoading(false));
    }, 220);
    return () => clearTimeout(t);
  }, [f, range, n]);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const bills = data?.bills || [], c = data?.counts;
  const setStatus = async (b, status) => { try { await api(`/admin/pos/sales/${encodeURIComponent(b.invoiceNo)}/tailoring`, { method: 'PATCH', body: { status } }); setN(x => x + 1) } catch (e) { setErr(e.message) } };
  const preview = list => list.length && setPv({ list, html: measureSheetHtml(list, readPrintPrefs(), site?.store) });
  const remove = async b => {
    if (!confirm(`Delete the measurements of ${b.invoiceNo}? The ${b.kind === 'advance' ? 'advance order' : 'bill'} itself is kept.`)) return;
    try { await api(`/admin/pos/measurements/${b.kind === 'advance' ? 'advance' : 'bill'}/${encodeURIComponent(b.invoiceNo)}`, { method: 'DELETE' }); setN(x => x + 1) } catch (e) { setErr(e.message) }
  };
  const xlsHeader = ['Order ID', 'Bill Type', 'Date', 'Customer', 'Phone', 'Status', 'Item', 'Qty', 'Price ($)', 'Due Date', 'Front Neck', 'Back Neck', 'Sleeve Type', 'Sleeve Length', ...CM_FIELDS.map(([, l]) => `${l} (cm)`), 'Remarks'];
  const xlsRows = bills.flatMap(b => b.items.map(i => { const m = i.measure || {}; return [b.invoiceNo, b.kind === 'advance' ? 'Advance' : 'Invoice', b.billDate, b.customerName, b.customerPhone, STATUS[b.status], i.name, i.quantity || 1, ((i.unitPrice || 0) / 100).toFixed(2), m.dueDate || '', m.frontNeck || '', m.backNeck || '', m.sleeveType || '', m.sleeveLength || '', ...CM_FIELDS.map(([k]) => m.cm?.[k] ?? ''), (m.remarks || []).map((r, x) => `${x + 1}. ${r}`).join(' ')] }));
  const tiles = [['all', 'Total Bills', c?.all, ''], ['pending', 'Pending', c?.pending, 'warn'], ['completed', 'Completed', c?.completed, 'ok'], ['cancelled', 'Cancelled', c?.cancelled, 'bad']];

  return (
    <div className="hmm">
      <div className="hmm-top">
        <div className="hmm-period"><span>Period:</span>{PERIODS.map(([p, l]) => <button key={p} type="button" className={activePeriod === p ? 'on' : ''} onClick={() => { const v = chipValue(p); setRange({ from: v.from, to: v.to }) }}>{l}</button>)}</div>
        <div className="hmm-dates">From:<input type="date" aria-label="From date" value={range.from} onChange={e => setRange({ ...range, from: e.target.value })} />To:<input type="date" aria-label="To date" value={range.to} onChange={e => setRange({ ...range, to: e.target.value })} /></div>
        <ExportCsv name="measurements" header={xlsHeader} rows={xlsRows} className="hmm-btn accent" />
        <button type="button" className="hmm-btn" disabled={!bills.length} onClick={() => preview(bills)}><Eye /> Preview</button>
      </div>

      <div className="hmm-tiles">{tiles.map(([k, l, v, tone]) => <button key={k} type="button" className={`hmm-tile ${f.status === k ? 'on' : ''}`} aria-pressed={f.status === k} onClick={() => setF({ ...f, status: k })}><small>{l}</small><b className={tone}>{v ?? '…'}</b></button>)}</div>

      <div className="hmm-filters">
        <label>Search Order ID<span className="hmm-search"><Search /><input type="search" value={f.q} onChange={set('q')} placeholder="e.g. INV-…" /></span></label>
        <label>Customer Name<input value={f.name} onChange={set('name')} placeholder="Search name…" /></label>
        <label>Customer Phone<input value={f.phone} inputMode="tel" onChange={set('phone')} placeholder="Search phone…" /></label>
        <label>Status<select value={f.status} onChange={set('status')}><option value="all">All Statuses</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>
        <div className="hmm-fbtns">
          <button type="button" className={`hmm-sm ${showOptions ? 'on' : ''}`} onClick={() => setShowOptions(v => !v)}><Gear /> Options</button>
          <button type="button" className="hmm-sm" aria-label="Refresh" title="Refresh" onClick={() => setN(x => x + 1)}><Refresh spin={loading} /></button>
        </div>
      </div>

      {showOptions && <div className="hmm-options"><div className="hmm-oh"><b>Measurement options</b><button type="button" aria-label="Close options" onClick={() => setShowOptions(false)}>✕</button></div><StitchingDesigns /></div>}
      {err && <div className="hmm-err" role="alert">{err}</div>}

      {!data ? <div className="hmm-empty"><p>Loading…</p></div> : !bills.length ? (
        <div className="hmm-empty"><Ruler size={32} /><p><b>No measurements found</b></p><small>Add measurements with the ruler icon on a billing item. They appear here once the bill is completed or saved as an advance order.</small></div>
      ) : (
        <div className="hmm-list">{bills.map(b => {
          const id = (b.kind || 'bill') + b.invoiceNo, open = openId === id;
          return (
            <div key={id} className="hmm-card">
              <div className="hmm-row">
                <button type="button" className="hmm-who" onClick={() => setOpenId(open ? null : id)}>
                  <span className="hmm-l1"><b>{b.customerName || 'Guest'}</b><span className="hmm-inv">{b.invoiceNo}</span>{b.kind === 'advance' && <span className="hmm-adv">Advance</span>}</span>
                  <span className="hmm-l2">{b.customerPhone && <span><Phone />{b.customerPhone}</span>}<span><Cal />{fmt(b.billDate)}</span><span>{b.items.length} item{b.items.length === 1 ? '' : 's'}</span></span>
                </button>
                {b.kind === 'advance' ? <span className="hmm-st pending" title="Advance order: becomes a bill when the customer collects">Pending</span>
                  : b.status === 'cancelled' ? <span className="hmm-st cancelled">Cancelled</span>
                  : <select className={`hmm-st ${b.status}`} value={b.status} aria-label={`Status of ${b.invoiceNo}`} onChange={e => setStatus(b, e.target.value)}><option value="pending">Pending</option><option value="completed">Completed</option></select>}
                <button type="button" className="hmm-ib eye" title="Preview" aria-label={`Preview ${b.invoiceNo}`} onClick={() => preview([b])}><Eye /></button>
                <button type="button" className="hmm-ib print" title="Print" aria-label={`Print ${b.invoiceNo}`} onClick={() => setPs({ list: [b] })}><Printer /></button>
                {manager && <button type="button" className="hmm-ib del" title="Delete measurements" aria-label={`Delete measurements of ${b.invoiceNo}`} onClick={() => remove(b)}><Trash /></button>}
                <button type="button" className="hmm-tog" aria-expanded={open} aria-label="Toggle details" onClick={() => setOpenId(open ? null : id)}><Chevron open={open} /></button>
              </div>
              {open && (
                <div className="hmm-body">
                  {b.customerAddress && <div className="hmm-addr">Address: {b.customerAddress}</div>}
                  {b.items.map((it, idx) => {
                    const m = it.measure || {}, filled = CM_FIELDS.filter(([k]) => m.cm?.[k]);
                    return (
                      <div key={idx} className="hmm-item">
                        <div className="hmm-ih"><b>{it.name || `Item ${idx + 1}`}</b><span>{it.quantity > 1 ? `${it.quantity} × ` : ''}{cash(it.unitPrice)}{m.dueDate && <em>Due {fmt(m.dueDate)}</em>}</span></div>
                        <div className="hmm-infos"><Info label="Front Neck" value={m.frontNeck} list={FRONT_NECKS} /><Info label="Back Neck" value={m.backNeck} list={BACK_NECKS} /><Info label="Sleeve Type" value={m.sleeveType} /><Info label="Sleeve Length" value={m.sleeveLength} /></div>
                        {filled.length > 0 && <div className="hmm-cm">{filled.map(([k, l]) => <div key={k}><small>{l}</small><b>{m.cm[k]} cm</b></div>)}</div>}
                        {m.remarks?.length > 0 && <div className="hmm-rem"><small>Remarks</small><ul>{m.remarks.map((r, x) => <li key={x}>{r}</li>)}</ul></div>}
                      </div>);
                  })}
                </div>)}
            </div>);
        })}</div>)}

      {pv && <SheetPreview html={pv.html} title={pv.list.length === 1 ? `#${pv.list[0].invoiceNo}` : `${pv.list.length} bills`} onClose={() => setPv(null)} onPrint={() => setPs({ list: pv.list, fromPreview: true })} />}
      {ps && <PrintSettings onClose={() => setPs(null)} onPrint={prefs => {
        const html = measureSheetHtml(ps.list, prefs, site?.store); setPs(null);
        if (ps.fromPreview) setPv({ list: ps.list, html }); // show it the way it will print
        printHtml(html);
      }} />}
    </div>
  );
}
