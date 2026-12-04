import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ExportCsv from '../components/ExportCsv';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { inr } from '../lib/format';
import { useApp } from '../context/App';
import AdminShell, { Icon } from '../components/AdminShell';
import Modal from '../components/Modal';
import MeasureModal, { measureSummary } from '../components/MeasureModal';
import LogoCard from '../components/LogoCard';
import PosInventory from './PosInventory';
import { AccentPicker, LoginPasswordCard, StaffAccessCard as StaffAccountsCard, StockAlertsCard, LowStockAlert } from '../components/PosSettingsParts';
import { StoreSettingsForm } from './AdminStore';
import { StaffAccessCard as StaffPermissionsCard } from './AdminStaff';
import PosExpenses from './PosExpenses';
import PosCoupons from './PosCoupons';
import CatalogPicker from '../components/CatalogPicker';
import PosMeasurements from './PosMeasurements';
import { EasyParcelCard } from '../components/EasyParcel';
import { StitchingDesigns } from './PosStitching';
import { InvoicePreview } from './InvoicePage';
import { AdvanceDone, AdvanceModal, AdvanceOrders, BillDone, CouponPanel, OrderHistory } from './PosOrders';
import { Chips, PeriodFilter, inPeriod, periodRange, todayStr, usePeriod } from '../components/PeriodFilter';
import StaffOnly from '../components/StaffOnly';
import { useAccess } from '../lib/access';

// Barcode tools (scan box, hardware scanner, quick add) load only when needed; they bring their own scoped styles.
const loadBarcode = () => import('../barcode/entry');
const ScanBox = lazy(() => loadBarcode().then(m => ({ default: m.ScanBox })));
const QuickAdd = lazy(() => loadBarcode().then(m => ({ default: m.QuickAdd })));
const ScanRedirect = lazy(() => loadBarcode().then(m => ({ default: m.ScanRedirect })));

// Mahana POS: the in-store billing module of the admin. Everything the screen shows comes from the API; prices, stock,
// totals and invoice numbers are decided on the server (the totals here are only a live preview).

const toPaise = s => { const n = Math.round(parseFloat(String(s || '').replace(/,/g, '')) * 100); return Number.isFinite(n) && n > 0 ? n : 0 };
const rupees = p => (p / 100).toFixed(2).replace(/\.00$/, '');
const dmy = d => d ? d.split('-').reverse().join('-') : '';
const k = p => p >= 100000000 ? `$${(p / 100000000).toFixed(1).replace(/\.0$/, '')}M` : p >= 100000 ? `$${(p / 100000).toFixed(1).replace(/\.0$/, '')}k` : `$${Math.round(p / 100)}`;
const MODES = [['cash', 'Cash'], ['upi', 'QR / PayNow'], ['card', 'Card'], ['split', 'Split']];
const MODE_LABEL = { cash: 'Cash', upi: 'QR / PayNow', card: 'Card', split: 'Split' };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);
const TABS = { billing: false, analytics: true, advance: false, orders: false, measurements: false, 'stitching-designs': true, inventory: true, customers: false, coupons: true, expenses: true, delivery: true, settings: true };

// ---- live preview of the bill (the server recomputes everything on checkout) ----
function preview(lines, { isGst, gstRate, discountType, discountValue, deliveryFee }) {
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const discount = Math.min(subtotal, discountType === 'percent' ? Math.round(subtotal * Math.min(discountValue, 100) / 100) : discountValue);
  let tax = 0; const by = new Map(); // GST by rate, for the split-up
  if (isGst && subtotal) for (const l of lines) {
    const lt = l.price * l.qty, base = lt - Math.floor(discount * lt / subtotal), rate = gstRate ?? l.taxRate, t = Math.round(base * rate / 100);
    tax += t; const g = by.get(rate) ?? { rate, base: 0, tax: 0 }; g.base += base; g.tax += t; by.set(rate, g);
  }
  return { subtotal, discount, tax, groups: [...by.values()].filter(g => g.rate > 0).sort((x, y) => x.rate - y.rate), total: subtotal - discount + tax + deliveryFee };
}

const Err = ({ children }) => children ? <p className="dpos-err" role="alert">{children}</p> : null;
const Empty = ({ children }) => <p className="dpos-empty">{children}</p>;

const CheckI = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const ClockI = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>;

// ============================ billing ============================
const blankCustom = (service = false) => ({ key: uuid(), custom: true, service, name: '', priceStr: '', qty: 1, taxRate: 5 });
const GST_RATES = [0, 9]; // Singapore GST

// Browse by category first, then the product, then pick the size to add. (Typing in the search box above still gives the quick flat list.)
function Browse({ onAdd }) {
  const [cats, setCats] = useState(null); const [cat, setCat] = useState(null);
  const [vars, setVars] = useState(null); const [prod, setProd] = useState(null); const [err, setErr] = useState();
  useEffect(() => { api('/categories').then(c => setCats(c.filter(x => x.product_count > 0))).catch(e => setErr(e.message)) }, []);
  useEffect(() => {
    if (!cat) { setVars(null); return }
    let dead = false; setVars(null);
    api('/admin/pos/catalog?limit=300&q=' + encodeURIComponent(cat.name)).then(r => !dead && setVars(r.filter(v => v.category === cat.name))).catch(e => !dead && setErr(e.message));
    return () => { dead = true };
  }, [cat]);
  const products = useMemo(() => {
    const m = new Map();
    for (const v of vars || []) {
      const x = m.get(v.productId) || { id: v.productId, name: v.name, image: v.image, min: v.price, max: v.price, stock: 0, vars: [] };
      x.min = Math.min(x.min, v.price); x.max = Math.max(x.max, v.price); x.stock += v.stock; x.vars.push(v); m.set(v.productId, x);
    }
    return [...m.values()];
  }, [vars]);
  const sel = prod != null ? products.find(x => x.id === prod) : null;
  const back = () => { setErr(); prod != null ? setProd(null) : setCat(null) };
  return (
    <div className="dpos-browse">
      {err && <p className="dpos-err" role="alert">{err}</p>}
      <nav className="dpos-crumb" aria-label="Browse path">
        <button type="button" className={!cat ? 'on' : ''} onClick={() => { setCat(null); setProd(null) }}>Categories</button>
        {cat && <><i aria-hidden="true">›</i><button type="button" className={!sel ? 'on' : ''} onClick={() => setProd(null)}>{cat.name}</button></>}
        {sel && <><i aria-hidden="true">›</i><span className="on">{sel.name}</span></>}
        {cat && <button type="button" className="dpos-btn ghost sm" style={{ marginLeft: 'auto' }} onClick={back}>← Back</button>}
      </nav>
      {!cat && (!cats ? <Empty>Loading categories…</Empty> : !cats.length ? <Empty>No categories yet.</Empty> : (
        <div className="dpos-cats">{cats.map(c => <button key={c.slug} type="button" onClick={() => setCat(c)}><b>{c.name}</b><em>{c.product_count} {c.product_count === 1 ? 'piece' : 'pieces'}</em></button>)}</div>))}
      {cat && !sel && (vars === null ? <Empty>Loading…</Empty> : !products.length ? <Empty>No products in {cat.name}.</Empty> : (
        <div className="dpos-results">{products.map(x => (
          <button key={x.id} type="button" className="dpos-res" disabled={x.stock < 1} onClick={() => setProd(x.id)}>
            {x.image ? <img src={x.image} alt="" loading="lazy" /> : <img alt="" />}
            <span><b>{x.name}</b><em>{x.vars.length} {x.vars.length === 1 ? 'size' : 'sizes'}</em></span>
            <span style={{ textAlign: 'right', flex: 'none' }}><b>{x.min === x.max ? inr(x.min) : `${inr(x.min)} – ${inr(x.max)}`}</b><em>{x.stock < 1 ? 'Out of stock' : `${x.stock} in stock`}</em></span>
          </button>))}</div>))}
      {sel && (
        <div className="dpos-sizes" role="group" aria-label={`Sizes for ${sel.name}`}>
          {sel.vars.map(v => (
            <button key={v.variantId} type="button" disabled={v.stock < 1} onClick={() => onAdd(v)}>
              <b>{v.size}{v.color !== 'Default' ? ` · ${v.color}` : ''}</b><span>{inr(v.price)}</span><em>{v.stock < 1 ? 'Out of stock' : `${v.stock} in stock`}</em>
            </button>))}
        </div>)}
    </div>
  );
}

function Billing({ channel, shop, onSale, onAdvance }) {
  const ws = channel === 'wholesale';
  const [q, setQ] = useState(''); const [results, setResults] = useState(null); const [searching, setSearching] = useState(false);
  const [lines, setLines] = useState(ws ? [blankCustom()] : []);
  const { toast: say } = useApp(); const [catalogOpen, setCatalogOpen] = useState(false);
  useEffect(() => { if (new URLSearchParams(location.search).get('new') === 'stitching') { setLines(ls => ls.some(l => l.service) ? ls : [...ls, blankCustom(true)]); history.replaceState(null, '', location.pathname) } }, []); // eslint-disable-line
  const [flash, setFlash] = useState(null); const flashT = useRef();
  const [measureFor, setMeasureFor] = useState(null); // key of the service line whose Measurements window is open
  const [wsItems, setWsItems] = useState([]);
  const [cust, setCust] = useState({ name: '', phone: '' }); const [billDate, setBillDate] = useState(todayStr()); const [source, setSource] = useState('offline');
  const [isGst, setIsGst] = useState(false); const gstTouched = useRef(false); const [gstRate, setGstRate] = useState('item');
  const [disc, setDisc] = useState({ type: 'fixed', value: '' });
  const [coupon, setCoupon] = useState(null); const [couponIn, setCouponIn] = useState(''); const [couponMsg, setCouponMsg] = useState();
  const [delivery, setDelivery] = useState('');
  const [mode, setMode] = useState('cash'); const [tendered, setTendered] = useState('');
  const [split, setSplit] = useState({ cash: '', upi: '', card: '' }); const [splitOn, setSplitOn] = useState({ cash: true, upi: true, card: false }); const [ref, setRef] = useState(''); const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState();
  const key = useRef(null); const [advOpen, setAdvOpen] = useState(false);

  useEffect(() => { if (shop?.gstin && !gstTouched.current) setIsGst(true) }, [shop]);
  useEffect(() => { if (ws) api('/admin/pos/ws/items').then(setWsItems).catch(() => {}) }, [ws]);
  useEffect(() => {
    if (ws) return;
    const t = setTimeout(() => { setSearching(true); api('/admin/pos/catalog?q=' + encodeURIComponent(q)).then(r => { setResults(r); setErr() }).catch(e => setErr(e.message)).finally(() => setSearching(false)) }, 200);
    return () => clearTimeout(t);
  }, [q, ws]);

  const priced = useMemo(() => lines.filter(l => l.custom ? l.name.trim() && toPaise(l.priceStr) > 0 : true).map(l => ({ ...l, price: l.custom ? toPaise(l.priceStr) : l.price })), [lines]);
  const discountType = coupon ? coupon.discountType : disc.type;
  const discountValue = coupon ? coupon.discountValue : disc.type === 'percent' ? Math.min(100, Math.round(parseFloat(disc.value) || 0)) : toPaise(disc.value);
  const deliveryFee = toPaise(delivery);
  const flat = isGst && gstRate !== 'item' ? +gstRate : null;
  const bill = useMemo(() => preview(priced, { isGst, gstRate: flat, discountType, discountValue, deliveryFee }), [priced, isGst, flat, discountType, discountValue, deliveryFee]);
  const tenderedP = tendered === '' ? bill.total : toPaise(tendered);
  const splitAmt = { cash: splitOn.cash ? toPaise(split.cash) : 0, upi: splitOn.upi ? toPaise(split.upi) : 0, card: splitOn.card ? toPaise(split.card) : 0 };
  const splitSum = splitAmt.cash + splitAmt.upi + splitAmt.card;
  const splitOver = Math.max(0, splitSum - bill.total); // change to hand back; it can only come out of the cash taken
  const splitNet = { ...splitAmt, cash: Math.max(0, splitAmt.cash - splitOver) };
  const splitOk = splitSum >= bill.total && (splitOver === 0 || splitAmt.cash >= splitOver);
  const pickedN = Object.values(splitOn).filter(Boolean).length;
  // Amounts the cashier typed are kept; the balance of the bill goes into the first box they have not typed in.
  const touched = useRef(new Set());
  const editSplit = (m, v) => {
    touched.current.add(m); if (!v.trim()) touched.current.delete(m);
    const next = { ...split, [m]: v }, picked = ['cash', 'upi', 'card'].filter(k => splitOn[k]);
    const typed = picked.filter(k => touched.current.has(k)), free = picked.filter(k => !touched.current.has(k));
    const left = Math.max(0, bill.total - typed.reduce((t, k) => t + toPaise(next[k]), 0));
    free.forEach((k, i) => { next[k] = i === 0 && left > 0 ? rupees(left) : '' });
    setSplit(next);
  };
  const toggleSplit = m => { if (splitOn[m] && pickedN <= 2) return; touched.current.clear(); setSplit({ cash: '', upi: '', card: '' }); setSplitOn(o => ({ ...o, [m]: !o[m] })) };

  const body = useMemo(() => ({
    channel, source: ws ? 'offline' : source, billDate,
    items: priced.map(l => l.custom ? { name: l.name.trim(), price: l.price, qty: l.qty, taxRate: l.taxRate, ...(l.measure ? { measure: l.measure } : {}) } : { variantId: l.variantId, qty: l.qty, ...(l.measure ? { measure: l.measure } : {}) }),
    customerName: cust.name.trim(), customerPhone: cust.phone.trim(),
    isGst, ...(flat != null ? { gstRate: flat } : {}), ...(coupon ? { couponCode: coupon.code } : { discountType: disc.type, discountValue }), deliveryFee,
    paymentMode: mode, ...(mode === 'cash' ? { cashTendered: tenderedP } : {}),
    ...(mode === 'split' ? { payments: splitNet } : {}),
    ...(ref.trim() ? { paymentRef: ref.trim() } : {}), ...(notes.trim() ? { notes: notes.trim() } : {}),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [channel, ws, source, billDate, priced, cust, isGst, flat, coupon, disc.type, discountValue, deliveryFee, mode, tenderedP, splitNet.cash, splitNet.upi, splitNet.card, ref, notes]);
  // A new idempotency key is used whenever the bill changes; an unchanged retry (e.g. after a network drop) reuses it, so it can never double-bill.
  useEffect(() => { key.current = null }, [body]);

  const lookup = async (phone = cust.phone) => {
    if (phone.replace(/\D/g, '').length < 8) return;
    try { const c = await api('/admin/pos/customers/lookup?phone=' + encodeURIComponent(phone)); if (c) setCust(x => ({ ...x, name: x.name || c.name })) } catch { /* optional convenience */ }
  };
  // Shows that the piece went onto the bill: a toast, a pulse on its row and the item count beside "Current order".
  const add = v => { setFlash(v.variantId); clearTimeout(flashT.current); flashT.current = setTimeout(() => setFlash(null), 1600); say(`${v.name}${v.size && v.size !== 'Default' ? ` (${v.size})` : ''} added to the bill`); addLine(v) };
  // OK in the Catalog window: every picked piece goes onto the bill in one go (quantities added to lines already there).
  // Barcode scans (scan box, camera, keyboard-wedge reader): the size goes onto the bill; an unknown code offers to create the product.
  const linesRef = useRef(lines); linesRef.current = lines;
  const [qaCode, setQaCode] = useState(null); const [scanTick, setScanTick] = useState(0); const [catNames, setCatNames] = useState([]);
  const scanCode = useCallback(async code => {
    try {
      const v = await (await loadBarcode()).scanLookup(code);
      if (!v) return setQaCode(code);
      const nm = `"${v.name}${v.size && v.size !== 'Default' ? ` (${v.size})` : ''}"`;
      if (v.stock < 1) return say(`${nm} is out of stock (Stock: 0)`, 'warn');
      const have = linesRef.current.find(l => l.variantId === v.variantId);
      if (have && have.qty + 1 > v.stock) return say(`${nm} cannot exceed available stock (${v.stock})`, 'warn');
      add(v);
    } catch (e) { say(e.message, 'warn') }
  }, []); // eslint-disable-line
  useEffect(() => { if (qaCode && !catNames.length) api('/categories').then(c => setCatNames(c.map(x => x.name))).catch(() => {}) }, [qaCode]); // eslint-disable-line
  const addMany = picked => {
    setLines(ls => { let out = ls; for (const { v, qty } of picked) {
      const i = out.findIndex(l => l.variantId === v.variantId);
      out = i >= 0 ? out.map((l, n) => n === i ? { ...l, qty: Math.min(l.qty + qty, v.stock) } : l)
        : [...out, { key: uuid(), variantId: v.variantId, name: v.name, detail: [v.size, v.color !== 'Default' ? v.color : null].filter(Boolean).join(' · '), sku: v.sku, price: v.price, qty, stock: v.stock, taxRate: v.taxRate }] } return out });
    const n = picked.reduce((t, x) => t + x.qty, 0); setCatalogOpen(false); say(`${n} item${n === 1 ? '' : 's'} added to the bill`);
    setFlash(picked[0]?.v.variantId); clearTimeout(flashT.current); flashT.current = setTimeout(() => setFlash(null), 1600);
  };
  const addLine = v => setLines(ls => {
    const i = ls.findIndex(l => l.variantId === v.variantId);
    if (i >= 0) return ls.map((l, n) => n === i ? { ...l, qty: Math.min(l.qty + 1, v.stock) } : l);
    return [...ls, { key: uuid(), variantId: v.variantId, name: v.name, detail: [v.size, v.color !== 'Default' ? v.color : null].filter(Boolean).join(' · '), sku: v.sku, price: v.price, qty: 1, stock: v.stock, taxRate: v.taxRate }];
  });
  const patch = (kk, p) => setLines(ls => ls.map(l => l.key === kk ? { ...l, ...p } : l));
  const setQty = (l, n) => { const max = l.stock ?? 99999; patch(l.key, { qty: Math.max(1, Math.min(max, Math.floor(n) || 1)) }) };
  const drop = kk => setLines(ls => ls.filter(l => l.key !== kk && l.chargeFor !== kk)); // an item's modification charge goes with it
  const onSearchEnter = e => { // a barcode scanner / typed SKU followed by Enter adds the exact match straight away
    if (e.key !== 'Enter' || !results) return;
    const exact = results.find(r => r.sku.toLowerCase() === q.trim().toLowerCase()) || (results.length === 1 ? results[0] : null);
    if (exact && exact.stock > 0) { add(exact); setQ('') }
  };
  const applyCoupon = async () => {
    setCouponMsg();
    try { const c = await api(`/admin/pos/coupons/check?code=${encodeURIComponent(couponIn.trim())}&subtotal=${bill.subtotal}&phone=${encodeURIComponent(cust.phone || '')}`); setCoupon(c); setCouponMsg({ ok: true, t: `Coupon ${c.code} applied` }) }
    catch (e) { setCoupon(null); setCouponMsg({ ok: false, t: e.message }) }
  };
  const clearOrder = () => {
    setLines(ws ? [blankCustom()] : []); setCust({ name: '', phone: '' }); setBillDate(todayStr()); setSource('offline'); setDisc({ type: 'fixed', value: '' }); setCoupon(null); setCouponIn(''); setCouponMsg();
    setDelivery(''); setTendered(''); setSplit({ cash: '', upi: '', card: '' }); touched.current.clear(); setRef(''); setNotes(''); key.current = null; setErr();
  };

  const problem = !priced.length ? 'Add at least one item.' : mode === 'split' && !splitOk ? (splitSum < bill.total ? `Received ${inr(splitSum)}; the bill is ${inr(bill.total)}.` : 'The extra can only be returned out of the cash amount.')
    : mode === 'cash' && tenderedP < bill.total ? 'Cash received is less than the total.' : lines.some(l => l.custom && (l.name.trim() || l.priceStr) && !(l.name.trim() && toPaise(l.priceStr) > 0)) ? 'Finish or remove the incomplete item.' : null;

  // after: undefined = just save; 'wa' = also open WhatsApp with the invoice link; 'print' = also open the invoice ready to print.
  // The new tab is opened straight away (inside the click) so the browser does not block it, then pointed at the invoice.
  const submit = async after => {
    if (problem || busy) return;
    const tab = after ? window.open('', '_blank') : null;
    setBusy(true); setErr();
    try {
      const sale = await api('/admin/pos/sales', { method: 'POST', body: { ...body, idempotencyKey: (key.current ??= uuid()) } });
      if (tab) {
        const link = `${location.origin}/invoice/${sale.shareToken}`, d = String(cust.phone || '').replace(/\D/g, '');
        tab.location.href = after === 'print' ? `${link}?print=1` : `https://wa.me/${d ? (d.length === 8 ? '65' + d : d) : ''}?text=${encodeURIComponent(`Hello${cust.name ? ' ' + cust.name : ''}, here is your invoice ${sale.invoiceNo} for ${inr(sale.total)}: ${link}`)}`;
      }
      onSale(sale); clearOrder();
      if (!ws) { setQ(''); api('/admin/pos/catalog').then(setResults).catch(() => {}) }
    } catch (e) { tab?.close(); setErr(e.message) } finally { setBusy(false) }
  };

  // Save as advance order: books the items at today's prices with a deposit; stock is taken and the bill is made when the customer collects.
  const saveAdvance = async ({ deposit, depositMode, depositSplit, deliveryDate, notes: n }) => {
    const note = [n, notes.trim()].filter(Boolean).join(' · ');
    const adv = await api('/admin/pos/advances', { method: 'POST', body: { items: body.items, customerName: body.customerName, customerPhone: body.customerPhone,
      isGst, ...(flat != null ? { gstRate: flat } : {}), discountType, discountValue, deliveryFee, deposit, depositMode, ...(depositSplit ? { depositSplit } : {}), ...(deliveryDate ? { deliveryDate } : {}), ...(note ? { notes: note } : {}) } });
    setAdvOpen(false); clearOrder(); onAdvance(adv);
  };

  const measureLine = lines.find(l => l.key === measureFor);
  // A service / custom line that was opened but never filled in disappears when the cashier moves away from it.
  const measureOpen = useRef(null); measureOpen.current = measureFor;
  const pruneBlank = (e, l) => {
    if (ws || !l.custom || e.currentTarget.contains(e.relatedTarget)) return;
    setTimeout(() => setLines(ls => ls.filter(x => x.key !== l.key || x.name.trim() || x.priceStr || x.measure || measureOpen.current === l.key)), 200);
  };
  const lineEls = lines.map(l => (
    <div className={`dpos-line ${flash && l.variantId === flash ? 'dpos-flash' : ''}`} key={l.key} onBlur={e => pruneBlank(e, l)}>
      {l.custom ? (
        <div className="dpos-grid" style={{ gridTemplateColumns: 'minmax(150px,2fr) minmax(90px,1fr) 130px' }}>
          <input aria-label="Item name or description" autoFocus={!ws && !l.name} placeholder={l.service ? 'Service (alteration, stitching…)' : 'Item name / description…'} list={ws ? 'dpos-ws-list' : undefined} value={l.name} onChange={e => patch(l.key, { name: e.target.value })} />
          <input aria-label="Price in dollars" inputMode="decimal" placeholder="Price $" value={l.priceStr} onChange={e => patch(l.key, { priceStr: e.target.value })} />
          <select aria-label="GST rate" value={l.taxRate} onChange={e => patch(l.key, { taxRate: +e.target.value })}>{GST_RATES.map(r => <option key={r} value={r}>{r}% GST</option>)}</select>
        </div>
      ) : (
        <div><b>{l.name}</b><div className="muted small">{l.detail}{l.sku ? ` · ${l.sku}` : ''} · {inr(l.price)} each · {l.stock} in stock</div></div>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifySelf: 'end' }}>
        <div className="dpos-qty"><button aria-label="Decrease quantity" onClick={() => setQty(l, l.qty - 1)}>−</button>
          <input aria-label="Quantity" inputMode="numeric" value={l.qty} onChange={e => setQty(l, +e.target.value)} /><button aria-label="Increase quantity" onClick={() => setQty(l, l.qty + 1)}>+</button></div>
        {!ws && !l.chargeFor && <button type="button" className={`bp-ruler ${l.measure ? 'on' : ''}`} title={l.measure ? 'Measurements added: click to edit' : 'Add measurements / modification charge'} aria-label={l.measure ? 'Edit measurements' : 'Add measurements'} onClick={() => setMeasureFor(l.key)}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 17 17 3l4 4L7 21z" /><path d="M7 13l2 2M10 10l2 2M13 7l2 2" /></svg>{l.measure && <i aria-hidden="true">✓</i>}</button>}
        {!ws && l.chargeFor && <span className="bp-ruler-gap" aria-hidden="true" />}
        <button type="button" className="bp-trash" aria-label="Remove item" title="Remove item" onClick={() => ws && lines.length === 1 ? setLines([blankCustom()]) : drop(l.key)}><Icon n="trash" size={17} /></button>
      </div>
      {l.measure && <div className="msr-line"><span className="msr-sum">{measureSummary(l.measure)}</span></div>}
    </div>));

  return (
    <div className="dpos-bill">
      <div className="dpos-col">
        <section className="dpos-card"><h2><Icon n="user" />Customer details</h2>
          <div className="dpos-grid">
            <label className="f">Customer name<input value={cust.name} onChange={e => setCust({ ...cust, name: e.target.value })} placeholder="Walk-in customer" autoComplete="off" /></label>
            <label className="f">Mobile number (WhatsApp)<input value={cust.phone} inputMode="tel" onBlur={() => lookup()} onChange={e => { setCust({ ...cust, phone: e.target.value }); if (e.target.value.replace(/\D/g, '').length >= 10) lookup(e.target.value) }} placeholder="Enter 10-digit number" autoComplete="off" /></label>
            <label className="f">Bill date · custom / past<input type="date" max={todayStr()} value={billDate} onChange={e => setBillDate(e.target.value || todayStr())} /></label>
          </div>
        </section>

        
        <section className="dpos-card">
          <div className="dpos-head" style={{ marginBottom: 6 }}><h2 style={{ marginBottom: 0 }}><Icon n="orders" />Order items</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="dpos-btn ghost sm" onClick={clearOrder}><Icon n="trash" size={14} />Clear order</button>
              {!ws && <button className="dpos-btn sm" onClick={() => setCatalogOpen(true)}>☰ Catalog</button>}
              <button className="dpos-btn ghost sm" onClick={() => setLines(ls => [...ls, blankCustom()])}>+ Add {ws ? 'item' : 'custom item'}</button></div></div>
          {!ws && <Suspense fallback={null}><ScanBox onItemScanned={p => scanCode(p.barcode)} onNotFound={setQaCode} clearSignal={scanTick} onCode={scanCode} /></Suspense>}
          {qaCode && <Suspense fallback={null}><QuickAdd barcode={qaCode} categories={catNames} onClose={() => setQaCode(null)} onCreated={p => { setQaCode(null); setScanTick(t => t + 1); scanCode(p.barcode) }} /></Suspense>}
          {ws && <datalist id="dpos-ws-list">{wsItems.map(i => <option key={i.id} value={[i.code, i.company, i.colour].filter(Boolean).join(' · ')} />)}</datalist>}
          {lines.length ? lineEls : <Empty>No items yet. Press Catalog to pick products, or add a service or custom item.</Empty>}
          {catalogOpen && <CatalogPicker onClose={() => setCatalogOpen(false)} onOk={addMany} />}
          {measureLine && <MeasureModal itemName={measureLine.name} value={measureLine.measure} charge={lines.find(x => x.chargeFor === measureLine.key)?.priceStr || ''} onClose={() => setMeasureFor(null)} onSave={(m, charge) => {
            // the extra charge for modifications is its own bill line, linked to the item it is for (so it shows on the invoice)
            setLines(ls => {
              const next = ls.map(l => l.key === measureLine.key ? { ...l, measure: m || undefined } : l).filter(l => l.chargeFor !== measureLine.key || charge);
              if (!charge) return next;
              const name = `Modification charge · ${measureLine.name || 'item'}`.slice(0, 160);
              return next.some(l => l.chargeFor === measureLine.key) ? next.map(l => l.chargeFor === measureLine.key ? { ...l, priceStr: charge, name } : l)
                : [...next, { ...blankCustom(true), taxRate: measureLine.taxRate ?? 5, name, priceStr: charge, chargeFor: measureLine.key }];
            });
          }} />}
        </section>
      </div>

      <div className="dpos-col dpos-sticky">
        <section className="dpos-card"><div className="dpos-head" style={{ marginBottom: 10 }}><h2 style={{ marginBottom: 0 }}><Icon n="orders" />Current order{priced.length > 0 && <span className={`dpos-count ${flash ? 'pop' : ''}`} aria-label={`${priced.reduce((t, l) => t + l.qty, 0)} items on the bill`}>{priced.reduce((t, l) => t + l.qty, 0)}</span>}</h2></div>
          <div className="dpos-box dpos-sum" style={{ marginBottom: 14 }}>
            <div><span>CUSTOMER</span><span>{cust.name || '-'}</span></div><div><span>PHONE</span><span>{cust.phone || '-'}</span></div>
            <div><span>DATE</span><span>{dmy(billDate)}</span></div>
            <hr style={{ border: 0, borderTop: '1px solid var(--d-line)', width: '100%' }} />
            {priced.length ? priced.map(l => <div key={l.key}><span>{l.name} × {l.qty}</span><span>{inr(l.price * l.qty)}</span></div>) : <em className="muted" style={{ textAlign: 'center', display: 'block' }}>No items added yet</em>}
          </div>
          <p className="muted small" style={{ fontWeight: 800, letterSpacing: '.1em', margin: '0 0 6px' }}>MANUAL DISCOUNT</p>
          <div className="dpos-grid" style={{ gridTemplateColumns: '110px 1fr', marginBottom: 12 }}>
            <select aria-label="Discount type" value={disc.type} disabled={!!coupon} onChange={e => setDisc({ ...disc, type: e.target.value })}><option value="fixed">$</option><option value="percent">%</option></select>
            <input inputMode="decimal" disabled={!!coupon} value={disc.value} onChange={e => setDisc({ ...disc, value: e.target.value })} placeholder="0" aria-label="Discount value" style={{ textAlign: 'right' }} />
          </div>
          {!ws && <div style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 8 }}><input value={couponIn} onChange={e => setCouponIn(e.target.value.toUpperCase())} placeholder="Coupon code" aria-label="Coupon code" disabled={!!coupon} />
              {coupon ? <button className="dpos-btn ghost sm" onClick={() => { setCoupon(null); setCouponMsg(); setCouponIn('') }}>Remove</button> : <button className="dpos-btn sm" disabled={!couponIn.trim()} onClick={applyCoupon}>Apply</button>}</div>
            {couponMsg && <p className={couponMsg.ok ? 'dpos-ok' : 'dpos-err'} style={{ marginTop: 8 }}>{couponMsg.t}</p>}
          </div>}
          <label className="f" style={{ marginBottom: 16 }}>Note (optional)<input value={notes} onChange={e => setNotes(e.target.value)} maxLength={500} placeholder="Shown on the bill" /></label>
          <div className="dpos-ledger">
            <div className="dpos-lrow"><span>Subtotal ({priced.reduce((t, l) => t + l.qty, 0)} items) <small className="dpos-excl">EXCL. GST</small></span><b>{inr(bill.subtotal)}</b></div>
            {bill.discount > 0 && <div className="dpos-lrow"><span>Discount</span><span>− {inr(bill.discount)}</span></div>}
            <div className="dpos-lrow"><span>Delivery</span><input aria-label="Delivery charge in dollars" inputMode="decimal" value={delivery} onChange={e => setDelivery(e.target.value)} placeholder="0" /></div>
            {(shop?.deliveryPresets || []).length > 0 && <div className="dpos-lrow"><span className="muted small">Quick pick</span><select aria-label="Delivery quick pick" value="" onChange={e => e.target.value !== '' && setDelivery(rupees(+e.target.value))}><option value="">Choose…</option>{shop.deliveryPresets.map((p, i) => <option key={i} value={p.fee}>{p.name} · {inr(p.fee)}</option>)}</select></div>}
          </div>
          <div className="dpos-two" role="radiogroup" aria-label="Invoice type">
            <button role="radio" aria-checked={!isGst} className={!isGst ? 'on' : ''} onClick={() => { gstTouched.current = true; setIsGst(false) }}>Non-GST bill</button>
            <button role="radio" aria-checked={isGst} className={isGst ? 'on' : ''} onClick={() => { gstTouched.current = true; setIsGst(true) }}>GST invoice</button></div>
          {isGst && <>
            <div className="dpos-gstrow"><b>GST <small>(+ ADDED)</small></b>
              <label className="dpos-pct"><input aria-label="GST percentage for the whole bill" inputMode="numeric" value={gstRate === 'item' ? '' : gstRate} placeholder="item" onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 2); setGstRate(v === '' ? 'item' : String(Math.min(28, +v))) }} /> %</label>
              <b className="acc">{inr(bill.tax)}</b></div>
            {bill.groups.length > 0 && <div className="dpos-gstsplit" aria-label="GST split-up">
              <div className="gs-h"><span>TAXABLE VALUE</span><b>{inr(bill.subtotal - bill.discount)}</b></div>
              {bill.groups.map(g => { const cg = Math.floor(g.tax / 2), sg = g.tax - cg, r = g.rate / 2, rs = Number.isInteger(r) ? r : r.toFixed(1); return (
                <div key={g.rate} className="gs-g">
                  <div className="gs-r"><span>GST {g.rate}% <small>on {inr(g.base)}</small></span><b>{inr(g.tax)}</b></div>
                  <div className="gs-s"><span>CGST {rs}%</span><b>{inr(cg)}</b></div>
                  <div className="gs-s"><span>SGST {rs}%</span><b>{inr(sg)}</b></div>
                </div>) })}
              {bill.groups.length > 1 && <div className="gs-h"><span>TOTAL GST</span><b>{inr(bill.tax)}</b></div>}
            </div>}
            <p className="sub" style={{ margin: '6px 0 0' }}>{gstRate === 'item' ? 'Each item uses its own GST rate. Type a % to charge one rate on the whole bill.' : `${gstRate}% GST on the whole bill. Clear the box to use each item’s own rate.`}{shop?.gstin ? '' : ' Add your GSTIN in Delivery & GST to print it on invoices.'}</p></>}
          <p className="dpos-flabel">FINANCIAL OPTION</p>
          <div className="dpos-pills" role="radiogroup" aria-label="Payment method">{MODES.map(([v, l]) => <button key={v} role="radio" aria-checked={mode === v} className={mode === v ? 'on' : ''} onClick={() => setMode(v)}>{l}</button>)}</div>
          <hr className="dpos-hr" />
          <div className="dpos-grand"><span>GRAND TOTAL</span><b>{inr(bill.total)}</b></div>
          <div className="dpos-paybox" id="dpos-pay">
            <p className="dpos-pl">{mode === 'upi' ? 'QR / PAYNOW' : mode.toUpperCase()} PAYMENT</p>
            {mode === 'cash' && <><label className="f">Amount Received ($)<input className="bigin" inputMode="decimal" value={tendered} onChange={e => setTendered(e.target.value)} placeholder={bill.total ? rupees(bill.total) : '0.00'} /></label>
              <p className="sub" style={{ marginTop: 8 }}>{tenderedP >= bill.total ? `Change to return: ${inr(tenderedP - bill.total)}` : `Short by ${inr(bill.total - tenderedP)}`}</p></>}
            {mode === 'split' && <>
              <p className="dpos-flabel" style={{ marginTop: 0 }}>SPLIT BETWEEN (PICK 2 OR 3)</p>
              <div className="dpos-splitpick" role="group" aria-label="Split between">{['cash', 'upi', 'card'].map(m => <button key={m} type="button" aria-pressed={splitOn[m]} className={splitOn[m] ? 'on' : ''} onClick={() => toggleSplit(m)}>{splitOn[m] ? '✓ ' : ''}{m === 'upi' ? 'QR / PAYNOW' : MODE_LABEL[m].toUpperCase()}</button>)}</div>
              <div className="dpos-grid" style={{ gridTemplateColumns: `repeat(${pickedN}, 1fr)` }}>{['cash', 'upi', 'card'].filter(m => splitOn[m]).map(m => <label className="f" key={m}>{MODE_LABEL[m]} ($)<input className="bigin" inputMode="decimal" value={split[m]} onChange={e => editSplit(m, e.target.value)} placeholder="0.00" /></label>)}</div>
              <div className="dpos-recv"><span>TOTAL RECEIVED</span><b className={splitSum >= bill.total && bill.total > 0 ? 'ok' : 'short'}>{inr(splitSum)}</b></div>
              <div className="dpos-recv"><span>CHANGE TO RETURN</span><b className="ok">{inr(splitOver)}</b></div></>}
            {mode !== 'cash' && <label className="f" style={{ marginTop: mode === 'split' ? 12 : 0 }}>{mode === 'card' ? 'Slip / approval no.' : 'Transaction ID'} (optional)<input value={ref} onChange={e => setRef(e.target.value)} maxLength={80} /></label>}
          </div>
          <p className="sub" style={{ margin: '8px 2px 14px' }}>QR / PayNow and card are confirmed by the cashier at the counter; no payment gateway is attached.</p>
          <Err>{err}</Err>
          {problem && priced.length > 0 && <p className="sub" role="status" style={{ marginBottom: 10 }}>{problem}</p>}
          <button className="dpos-cta wa" disabled={!!problem || busy} onClick={() => submit()}>{busy ? 'SAVING…' : 'COMPLETE SALE'}</button>
          {!ws && <button className="dpos-cta amber" disabled={!priced.length || busy} onClick={() => setAdvOpen(true)}><ClockI /> SAVE AS ADVANCE ORDER</button>}
        </section>
      </div>
      <div className="dpos-mbar"><span>{priced.reduce((t, l) => t + l.qty, 0)} items<b>{inr(bill.total)}</b></span>
        <button className="dpos-cta" onClick={() => document.getElementById('dpos-pay')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>Review &amp; pay</button></div>
      {advOpen && <AdvanceModal total={bill.total} onClose={() => setAdvOpen(false)} onSave={saveAdvance} />}
    </div>
  );
}

// ============================ bills list / orders ============================
function BillsTable({ rows, onOpen, empty = 'No bills found.' }) {
  if (!rows) return <Empty>Loading…</Empty>;
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="dpos-tw"><table><thead><tr><th>Invoice</th><th>Bill date</th><th>Customer</th><th>Type</th><th>Payment</th><th className="r">Items</th><th className="r">Total</th></tr></thead>
      <tbody>{rows.map(r => (
        <tr key={r.invoiceNo} className={`click ${r.status === 'voided' ? 'voided' : ''}`} tabIndex={0} onClick={() => onOpen(r.invoiceNo, r)} onKeyDown={e => e.key === 'Enter' && onOpen(r.invoiceNo, r)}>
          <td><b>{r.invoiceNo}</b>{r.status === 'voided' && <> <span className="dpos-pill bad">Void</span></>}</td><td>{dmy(r.billDate)}</td>
          <td>{r.customerName || <span className="muted">Walk-in</span>}{r.customerPhone ? <div className="muted small">{r.customerPhone}</div> : null}</td>
          <td><span className="dpos-pill">{r.isGst ? 'GST' : 'Non-GST'}</span> {r.source === 'online' && <span className="dpos-pill ok">Online</span>}</td>
          <td>{MODE_LABEL[r.paymentMode]}</td><td className="r">{r.itemCount}</td><td className="r"><b>{inr(r.total)}</b></td></tr>))}</tbody></table></div>
  );
}
const GST_CHIPS = [['all', 'All bills'], ['gst', 'GST invoices'], ['nongst', 'Non-GST bills']];

// ============================ analytics ============================
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
function Stat({ cls = '', icon, label, value, sub, txt, children, onOpen }) {
  const open = onOpen ? { role: 'button', tabIndex: 0, onClick: onOpen, onKeyDown: e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen()), 'aria-label': `${label}: open details` } : {};
  return <div className={`dpos-card2 ${cls} ${onOpen ? 'openable' : ''}`} {...open}><div className="t"><span>{label}</span><span className="ic"><Icon n={icon} size={16} /></span></div><div className={`v ${txt ? 'txt' : ''}`}>{value}</div>{sub && <div className="s">{sub}</div>}{onOpen && <div className="s more">View details →</div>}{children}</div>;
}
function Chart({ values, labels, cap }) {
  const max = Math.max(1, ...values);
  return <div className={`dpos-ch ${cap ? 'cap' : ''}`} role="img" aria-label="Revenue chart">{values.map((v, i) => <div className="c" key={i}><div className="col">{v > 0 && <em>{k(v)}</em>}<i style={{ height: `${Math.max(v ? 4 : 0, v / max * 100)}%` }} /></div><span>{labels[i]}</span></div>)}</div>;
}

const SearchGlyph = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>;

// "Today's sales" tab: the day's transactions with a search, the channel split and the top items.
function TodayPanels({ rep, bills, openInvoice }) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const rows = bills && bills.filter(b => !needle || `${b.invoiceNo} ${b.customerPhone || ''} ${b.customerName || ''}`.toLowerCase().includes(needle));
  const off = rep?.offlineSales || 0, on = rep?.onlineSales || 0, mx = Math.max(off, on, 1);
  const top = (rep?.products || []).slice(0, 5), topMax = Math.max(1, ...top.map(p => p.revenue));
  return (
    <div className="an-today">
      <section className="dpos-card">
        <div className="an-head"><h2>Today’s Transactions</h2>
          <label className="an-search"><SearchGlyph /><span className="sr">Search transactions</span><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search contact/invoice…" /></label></div>
        {!rows ? <Empty>Loading…</Empty> : !rows.length ? <Empty>{needle ? 'No transactions match.' : 'No bills today yet.'}</Empty> : (
          <div className="dpos-tw"><table><thead><tr><th>Invoice ID</th><th>Customer No</th><th>Source</th><th className="r">Items</th><th className="r">Grand total</th></tr></thead>
            <tbody>{rows.map(r => (
              <tr key={r.invoiceNo} className={`click ${r.status === 'voided' ? 'voided' : ''}`} tabIndex={0} onClick={() => openInvoice(r.invoiceNo, r)} onKeyDown={e => e.key === 'Enter' && openInvoice(r.invoiceNo, r)}>
                <td><b>{r.invoiceNo}</b></td><td>{r.customerPhone || <span className="muted">—</span>}</td>
                <td><span className="an-src">{r.source === 'online' ? 'ONLINE' : 'OFFLINE'}</span></td>
                <td className="r">{r.itemCount} pcs</td><td className="r an-red">{inr(r.total)}</td></tr>))}</tbody></table></div>)}
      </section>
      <div className="an-side">
        <section className="dpos-card"><h2>Today’s Channel Split</h2>
          {[['Offline', off, '#1c1c1f'], ['Online', on, '#0a8a5c']].map(([l, n, c]) => (
            <div className="an-bar" key={l}><span style={{ color: c }}>{l.toUpperCase()}</span><i><u style={{ width: `${n / mx * 100}%`, background: c }} /></i><b>{inr(n)}</b></div>))}
        </section>
        <section className="dpos-card"><h2>Today’s Top Items</h2>
          {!top.length ? <Empty>No sales today yet.</Empty> : top.map((p, i) => (
            <div className="an-top" key={p.name}><b>{i + 1}</b><div><div className="an-toprow"><span>{p.name}</span><em>{inr(p.revenue)}</em></div><i><u style={{ width: `${p.revenue / topMax * 100}%` }} /></i></div><span>{p.qty} pcs</span></div>))}
        </section>
      </div>
    </div>
  );
}

// "Products" tab: every product ranked by revenue, with its share of all product revenue.
function ProductsBoard({ rep }) {
  const [q, setQ] = useState('');
  const all = rep?.products || []; const total = all.reduce((s, p) => s + p.revenue, 0) || 1;
  const needle = q.trim().toLowerCase();
  const rows = all.map((p, i) => ({ ...p, rank: i + 1 })).filter(p => !needle || p.name.toLowerCase().includes(needle));
  return (
    <section className="dpos-card">
      <div className="an-head"><h2>Product Sales Leaderboard</h2>
        <ExportCsv name="product-sales" header={['Rank', 'Product', 'Qty sold', 'Revenue ($)', 'Market share %']} rows={rows.map(p => [p.rank, p.name, p.qty, (p.revenue / 100).toFixed(2), (p.revenue / total * 100).toFixed(1)])} />
        <label className="an-search"><SearchGlyph /><span className="sr">Search product</span><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search product…" /></label></div>
      {!rep ? <Empty>Loading…</Empty> : !all.length ? <Empty>No sales in this period.</Empty> : !rows.length ? <Empty>No product matches.</Empty> : (
        <div className="dpos-tw"><table><thead><tr><th>Rank</th><th>Product name</th><th className="r">Qty sold</th><th className="r">Revenue</th><th>Market share</th></tr></thead>
          <tbody>{rows.map(p => { const pct = p.revenue / total * 100; return (
            <tr key={p.name}><td><b>{p.rank}</b></td><td><b>{p.name}</b></td><td className="r"><b>{p.qty} pcs</b></td><td className="r an-red">{inr(p.revenue)}</td>
              <td><div className="an-share"><i><u style={{ width: `${pct}%` }} /></i><span>{pct.toFixed(1)}%</span></div></td></tr>) })}</tbody></table></div>)}
    </section>
  );
}

// Opens from the Net profit and Total expenses boxes: where the money went, by category and entry.
function MoneyDetail({ kind, rep, from, to, onClose, goExpenses }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api(`/admin/pos/expenses?from=${from}&to=${to}`).then(setRows).catch(() => setRows([])) }, [from, to]);
  const cats = rep.expenseByCategory || [];
  return (
    <Modal className="money" title={kind === 'net' ? 'Net profit, step by step' : 'Where the money went'} sub={from <= '2000-01-01' ? `All time, up to ${dmy(to)}` : `${dmy(from)} to ${dmy(to)}`} onClose={onClose}>
      <div className="money-sum">
        <div><span>Sales (revenue, after returns)</span><b>{inr(rep.revenue)}</b></div>
        {rep.returned?.count > 0 && <div><span className="muted">of which returns refunded ({rep.returned.count}): {inr(rep.grossRevenue)} sold − {inr(rep.returned.total)}</span><b className="muted">—</b></div>}
        {rep.costs?.enabled && <div><span>− Cost of goods sold</span><b className="neg">{inr(rep.cogs)}</b></div>}
        <div><span>− Expenses</span><b className="neg">{inr(rep.expenses)}</b></div>
        <div className="tot"><span>= Net profit</span><b className={rep.net < 0 ? 'neg' : 'pos'}>{inr(rep.net)}</b></div>
      </div>
      <h4 className="money-h">Spend by category</h4>
      {!cats.length ? <p className="dpos-empty">No expenses in this period.</p> : <ul className="ex-bars">{cats.map(c => <li key={c.category}><span>{c.category}</span><i><u style={{ width: `${c.amount / cats[0].amount * 100}%` }} /></i><b>{inr(c.amount)}</b></li>)}</ul>}
      <h4 className="money-h">Every expense</h4>
      {!rows ? <p className="dpos-empty">Loading…</p> : !rows.length ? <p className="dpos-empty">Nothing recorded.</p> : (
        <ul className="money-list">{rows.map(x => <li key={x.id}><span><b>{x.title}</b><small>{dmy(x.date)} · {x.category}</small></span><b>{inr(x.amount)}</b></li>)}</ul>)}
      <div className="money-f"><button type="button" className="dpos-btn ghost" onClick={onClose}>Close</button><button type="button" className="dpos-btn" onClick={() => { onClose(); goExpenses() }}>Open Expense Tracker</button></div>
    </Modal>
  );
}

function Analytics({ channel, openInvoice, tick, goExpenses }) {
  const ws = channel === 'wholesale';
  const [redRef, setRedRef] = useState(() => { try { return localStorage.getItem('mahana.reduceRefunds') !== '0' } catch { return true } });
  const [tab, setTab] = useState('revenue'); const [gst, setGst] = useState('all'); const [per, setPer] = usePeriod('all'); const [src, setSrc] = useState('all'); const [pay, setPay] = useState('all');
  const [rep, setRep] = useState(null); const [bills, setBills] = useState(null); const [err, setErr] = useState(); const [detail, setDetail] = useState(null);
  const today = todayStr();
  const [from, to] = tab === 'today' ? [today, today] : periodRange(per);
  useEffect(() => {
    setRep(null); setBills(null); setErr();
    api(`/admin/pos/reports?from=${from}&to=${to}&channel=${channel}&gst=${gst}&source=${src}&payment=${pay}`).then(setRep).catch(e => setErr(e.message));
    if (tab === 'today') api(`/admin/pos/sales?from=${from}&to=${to}&channel=${channel}&gst=${gst}`).then(setBills).catch(() => {});
  }, [from, to, channel, gst, src, pay, tab, tick]);
  const v = (f, d = '…') => rep ? f(rep) : d;
  return (
    <>
      <div className="dpos-bar-tools">{tab !== 'today' && <PeriodFilter value={per} onChange={setPer} />}
        <ExportCsv name="analytics" label="Export Excel" header={['Metric', 'Value']} rows={rep ? [
          ['Period', `${from} to ${to}`], ['Total revenue ($)', (rep.revenue / 100).toFixed(2)], ['Completed bills', rep.bills], ['Average bill ($)', (rep.average / 100).toFixed(2)], ['GST on sales ($)', (rep.tax / 100).toFixed(2)], ['Discounts ($)', (rep.discounts / 100).toFixed(2)],
          ['GST sales ($)', (rep.gstSales / 100).toFixed(2)], ['GST bills', rep.gstBills], ['Non-GST sales ($)', (rep.nonGstSales / 100).toFixed(2)], ['Non-GST bills', rep.nonGstBills],
          ['Offline (POS) sales ($)', (rep.offlineSales / 100).toFixed(2)], ['Offline bills', rep.offlineBills], ['Online (website) sales ($)', (rep.onlineSales / 100).toFixed(2)], ['Online bills', rep.onlineBills],
          ['Cash collected ($)', (rep.byMethod.cash.collected / 100).toFixed(2)], ['Cash refunded ($)', (rep.byMethod.cash.refunded / 100).toFixed(2)], ['Cash net ($)', (rep.byMethod.cash.net / 100).toFixed(2)],
          ['QR / PayNow collected ($)', (rep.byMethod.upi.collected / 100).toFixed(2)], ['QR / PayNow refunded ($)', (rep.byMethod.upi.refunded / 100).toFixed(2)], ['QR / PayNow net ($)', (rep.byMethod.upi.net / 100).toFixed(2)],
          ['Card collected ($)', (rep.byMethod.card.collected / 100).toFixed(2)], ['Card refunded ($)', (rep.byMethod.card.refunded / 100).toFixed(2)], ['Card net ($)', (rep.byMethod.card.net / 100).toFixed(2)],
          ['Refunded amount ($)', ((rep.returned?.total || 0) / 100).toFixed(2)], ['Refunded bills', rep.returned?.count || 0], ['Units sold', rep.units], ['Expenses ($)', (rep.expenses / 100).toFixed(2)],
          ['Cost of goods sold ($)', (rep.cogs / 100).toFixed(2)], ['Net profit ($)', (rep.net / 100).toFixed(2)],
          ...((rep.products || []).map(p => ['Product: ' + p.name, `${p.qty} pcs · $${(p.revenue / 100).toFixed(2)}`])),
        ] : []} /></div>
      <div className="dpos-tabs" role="tablist">{[['revenue', 'Revenue'], ['today', 'Today’s sales'], ['products', 'Products'], ['coupons', 'Coupons']].map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{l}</button>)}</div>
      <div className="an-bar an-all">
        <div className="an-grp" role="group" aria-label="Sales channel">
          {[['all', 'All Channels', null], ['offline', 'Offline (POS)', 'amber'], ['online', 'Online (website)', 'green']].map(([v, l, d]) => <button key={v} type="button" className={src === v ? 'on' : ''} aria-pressed={src === v} onClick={() => setSrc(v)}>{d && <i className={`dot ${d}`} />}{l}</button>)}
        </div>
        <span className="an-gst"><Chips value={gst} onChange={setGst} options={GST_CHIPS} /></span>
        <div className="an-grp an-pay" role="group" aria-label="Payment method"><b>PAYMENT</b>
          {[['all', 'All', null], ['cash', 'Cash', 'amber'], ['upi', 'QR / PayNow', 'blue'], ['card', 'Card', 'pink']].map(([v, l, d]) => <button key={v} type="button" className={pay === v ? 'on' : ''} aria-pressed={pay === v} onClick={() => setPay(v)}>{d && <i className={`dot ${d}`} />}{l}</button>)}
        </div>
      </div>
      <Err>{err}</Err>

      {(tab === 'revenue' || tab === 'today') && <>
        <div className="dpos-k4">
          <Stat cls="net" icon="wallet" label="Net profit" value={v(r => { const n = redRef ? r.net : r.net + (r.returned?.total || 0); return n < 0 ? `− ${inr(-n)}` : inr(n) })} sub={ws ? 'Wholesale sales' : 'Sales − Expenses'} onOpen={!ws && rep ? () => setDetail('net') : undefined} />
          <Stat cls="gstc" icon="doc" label="GST sales" value={v(r => inr(r.gstSales))} sub={v(r => `${r.gstBills} GST invoices`, ' ')} />
          <Stat cls="nong" icon="trend" label="Non-GST sales" value={v(r => `+ ${inr(r.nonGstSales)}`)} sub={v(r => `${r.nonGstBills} ${ws ? 'wholesale' : 'retail'} bills`, ' ')} />
          {!ws && <Stat cls="exp" icon="wallet" label="Total expenses" value={v(r => `− ${inr(r.expenses)}`)} sub={v(r => r.expenseByCategory?.length ? `${r.expenseByCategory.length} categor${r.expenseByCategory.length === 1 ? 'y' : 'ies'} · top: ${r.expenseByCategory[0].category}` : 'No expenses yet', ' ')} onOpen={rep ? () => setDetail('expenses') : undefined} />}
        </div>
        <div className="dpos-k4 an-methods">
          <Stat cls="nong" icon="wallet" label="Cash collected" value={v(r => inr(r.byMethod.cash.net))} sub={v(r => `${r.byMethod.cash.bills} bill${r.byMethod.cash.bills === 1 ? '' : 's'}${r.byMethod.cash.refunded ? ` · refunds − ${inr(r.byMethod.cash.refunded)}` : ''}`, ' ')} />
          <Stat cls="gstc" icon="doc" label="QR / PayNow collected" value={v(r => inr(r.byMethod.upi.net))} sub={v(r => `${r.byMethod.upi.bills} bill${r.byMethod.upi.bills === 1 ? '' : 's'}${r.byMethod.upi.refunded ? ` · refunds − ${inr(r.byMethod.upi.refunded)}` : ''}`, ' ')} />
          <Stat cls="exp" icon="wallet" label="Card collected" value={v(r => inr(r.byMethod.card.net))} sub={v(r => `${r.byMethod.card.bills} bill${r.byMethod.card.bills === 1 ? '' : 's'}${r.byMethod.card.refunded ? ` · refunds − ${inr(r.byMethod.card.refunded)}` : ''}`, ' ')} />
          <Stat cls="net" icon="trend" label="Total collected" value={v(r => inr(r.byMethod.cash.net + r.byMethod.upi.net + r.byMethod.card.net))} sub="Cash + QR / PayNow + Card · split bills are counted in each method they were paid with" />
        </div>
        <div className="dpos-k4">
          <Stat cls="exp" icon="wallet" label="Refunded amount" value={v(r => `− ${inr(r.returned?.total || 0)}`)} sub="Returns made in this period" />
          <Stat cls="nong" icon="doc" label="Refunded bills" value={v(r => String(r.returned?.count || 0))} sub="Return invoices" />
          <label className="an-chk" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}><input type="checkbox" checked={redRef} onChange={e => { setRedRef(e.target.checked); try { localStorage.setItem('mahana.reduceRefunds', e.target.checked ? '1' : '0') } catch {} }} /> Reduce refunds from Net Profit</label>
        </div>
        {!ws && rep && <div className="dpos-formula"><span><b className="tag">Calculation formula</b> &nbsp;Sales ({inr(rep.revenue)}){rep.costs?.enabled ? ` − Cost of goods (${inr(rep.cogs)})` : ''} − Expenses ({inr(rep.expenses)})</span><span>= Net profit: <span className="np">{rep.net < 0 ? `− ${inr(-rep.net)}` : inr(rep.net)}</span></span></div>}
        {!ws && rep && (
          <div className="cost-row">
            <div className="cost-card teal"><div className="cc-t"><span>TOTAL COST PRICE (STOCK IN HAND)</span><i><Icon n="box" size={22} /></i></div>
              <b>{inr(rep.costs.stockCost)}</b><small>{rep.costs.enabled ? `Cost price × current stock · ${rep.costs.stockProducts} product${rep.costs.stockProducts === 1 ? '' : 's'} in stock` : 'Add each product’s cost price in Inventory → Edit'}</small></div>
            <div className="cost-card amber"><div className="cc-t"><span>COST PRICE OF PRODUCTS SOLD</span><i><Icon n="swap" size={22} /></i></div>
              <b>{inr(rep.costs.soldCost)}</b><small>{rep.costs.enabled ? <>Cost price × qty sold · {rep.costs.soldUnits} unit{rep.costs.soldUnits === 1 ? '' : 's'} · Margin <em className={rep.costs.margin < 0 ? 'neg' : ''}>{inr(rep.costs.margin)}</em></> : 'Cost prices are not set up yet'}</small></div>
          </div>)}
        <div className="dpos-k4">
          <Stat icon="wallet" label="Total revenue" value={v(r => inr(r.revenue))} sub={v(r => `GST (${inr(r.gstSales)}) + Non-GST (${inr(r.nonGstSales)})`, ' ')} />
          <Stat icon="doc" label="Completed bills" value={v(r => r.bills)} sub="POS + manual bills" />
          <Stat icon="shop" label="Offline bills" value={v(r => inr(r.offlineSales))} sub="Walk-in POS sales" />
          <Stat icon="trend" label="Online bills" value={v(r => inr(r.onlineSales))} sub="Online POS sales" />
          <Stat icon="shop" label="Total offline bills" value={v(r => r.offlineBills)} sub="Walk-in POS orders" />
          <Stat icon="orders" label="Total online bills" value={v(r => r.onlineBills)} sub="Online channel orders" />
          <Stat icon="box" label="Total items sold" value={v(r => r.units)} sub="From completed bills" />
          <Stat icon="star" label="Top product" txt value={v(r => r.topProduct || '—')} sub="Most sold item" />
          <Stat icon="chart" label="Average bill" value={v(r => inr(r.bills ? Math.round(r.revenue / r.bills) : 0))} sub="Revenue ÷ completed bills" />
          <Stat icon="doc" label="GST collected" value={v(r => inr(r.tax || 0))} sub={v(r => `On ${r.gstBills || 0} GST bill${r.gstBills === 1 ? '' : 's'}`, ' ')} />
          <Stat icon="tag" label="Discounts given" value={v(r => inr(r.discounts || 0))} sub={v(r => `${r.discountedBills || 0} discounted bill${r.discountedBills === 1 ? '' : 's'}`, ' ')} />
          <Stat icon="users" label="Customers" value={v(r => r.customers || 0)} sub="Different customers billed" />
        </div>
      </>}

      {tab === 'revenue' && rep && <>
        <div className="dpos-split">
          <div style={{ display: 'grid', gap: 18 }}>
            <section className="dpos-card"><h2>Revenue trend <span className="muted">this year {rep.year}</span></h2>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 6 }}><b style={{ fontSize: 28 }}>{inr(rep.monthly.reduce((a, b) => a + b, 0))}</b><span className="dpos-pill">Avg {k(Math.round(rep.monthly.reduce((a, b) => a + b, 0) / (new Date().getMonth() + 1)))}/mo</span></div>
              <Chart values={rep.monthly} labels={MONTHS} /></section>
            <section className="dpos-card"><h2>Revenue this week <span className="muted">(Week {rep.weekNo} of {rep.year})</span></h2>
              <p className="sub">{inr(rep.week.reduce((a, b) => a + b, 0))} total</p><Chart values={rep.week} labels={DAYS} cap /></section>
          </div>
          <div style={{ display: 'grid', gap: 18 }}>
            <section className="dpos-card"><h2>Order source</h2>
              <div className="dpos-bars2">{[['Offline', rep.offlineBills, '#0d0d10'], ['Online', rep.onlineBills, '#0a8a5c']].map(([l, n, c]) => <div className="dpos-b2" key={l}><span style={{ color: c }}>{l}</span><span className="tr"><i style={{ width: `${rep.bills ? n / rep.bills * 100 : 0}%` }} /></span><span className="n">{n}</span></div>)}</div></section>
            <section className="dpos-card"><h2>Top items by revenue</h2>
              {!rep.products.length ? <Empty>No sales in this period.</Empty> : <div className="dpos-rank">{rep.products.slice(0, 5).map((p, i) => <div className="dpos-rk" key={p.name}><b>{i + 1}</b><div><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: 700 }}><span>{p.name}</span><b>{inr(p.revenue)}</b></div><div className="tr"><i style={{ width: `${p.revenue / rep.products[0].revenue * 100}%` }} /></div></div><span className="muted small">{p.qty} pcs</span></div>)}</div>}</section>
            <section className="dpos-card"><h2>Payment methods</h2>
              <div className="dpos-bars2 wide">{[['Cash', rep.byMethod?.cash?.net || 0, '#0d0d10'], ['QR / PayNow', rep.byMethod?.upi?.net || 0, '#2d3e76'], ['Card', rep.byMethod?.card?.net || 0, '#0a8a5c']].map(([l, n, c]) => <div className="dpos-b2" key={l}><span style={{ color: c }}>{l}</span><span className="tr"><i style={{ width: `${rep.revenue > 0 ? Math.max(0, n) / rep.revenue * 100 : 0}%`, background: c }} /></span><span className="n">{inr(n)}</span></div>)}</div></section>
            <section className="dpos-card"><h2>Bill type</h2>
              <div className="dpos-bars2 wide">{[['GST', rep.gstBills || 0, inr(rep.gstSales || 0), '#2d3e76'], ['Non-GST', rep.nonGstBills || 0, inr(rep.nonGstSales || 0), '#8a5a1c']].map(([l, n, amt, c]) => <div className="dpos-b2" key={l}><span style={{ color: c }}>{l}</span><span className="tr"><i style={{ width: `${rep.bills ? n / rep.bills * 100 : 0}%`, background: c }} /></span><span className="n">{n} · {amt}</span></div>)}</div></section>
          </div>
        </div>
      </>}

      {tab === 'today' && <TodayPanels rep={rep} bills={bills} openInvoice={openInvoice} />}

      {tab === 'products' && <ProductsBoard rep={rep} />}

      {tab === 'coupons' && <CouponPanel rep={rep} openInvoice={openInvoice} />}
      {detail && rep && <MoneyDetail kind={detail} rep={rep} from={from} to={to} onClose={() => setDetail(null)} goExpenses={goExpenses} />}
    </>
  );
}

// ============================ customers (name, mobile) ============================
function CustomerModal({ c, onClose, onDone }) {
  const [f, setF] = useState({ name: c?.name || '', phone: c?.phone || '', notes: c?.notes || '' }); const [busy, setBusy] = useState(false); const [err, setErr] = useState();
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr();
    try { await api(c ? `/admin/pos/customers/${c.id}` : '/admin/pos/customers', { method: c ? 'PATCH' : 'POST', body: { name: f.name.trim(), phone: f.phone.trim(), notes: f.notes.trim() || null } }); onDone(); onClose() }
    catch (x) { setErr(x.issues?.[0]?.message || x.message) } finally { setBusy(false) }
  };
  return (
    <Modal title={c ? 'Edit customer' : 'Add customer'} sub="Name and mobile number" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
        <label className="f">Customer name<input autoFocus value={f.name} onChange={e => setF({ ...f, name: e.target.value })} maxLength={120} /></label>
        <label className="f">Mobile number<input required inputMode="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} placeholder="10-digit number" /></label>
        <label className="f">Notes (optional)<input value={f.notes} maxLength={300} onChange={e => setF({ ...f, notes: e.target.value })} /></label>
        <Err>{err}</Err>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}><button type="button" className="dpos-btn ghost" onClick={onClose}>Cancel</button><button className="dpos-btn" disabled={busy}>{busy ? 'Saving…' : 'Save customer'}</button></div>
      </form>
    </Modal>
  );
}
// One customer's full history: every bill, advance order and stitching job, newest first.
function CustomerHistory({ c, onClose, openInvoice, onEdit }) {
  const [h, setH] = useState(null); const [err, setErr] = useState();
  useEffect(() => { api(`/admin/pos/customers/${c.id}/history`).then(setH).catch(e => setErr(e.message)) }, [c.id]);
  const when = t => new Date(t).toLocaleDateString('en-SG', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
  return (
    <Modal title={c.name || c.phone} sub={c.phone} wide onClose={onClose}
      footer={<>{onEdit && <button type="button" className="dpos-btn ghost" onClick={onEdit}>Edit details</button>}<button type="button" className="dpos-btn" onClick={onClose}>Close</button></>}>
      {err ? <p className="dpos-err" role="alert">{err}</p> : !h ? <p className="muted">Loading…</p> : (
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="dpos-grid">
            <div><p className="muted small">Mobile</p><b>{h.customer.phone}</b></div>
            <div><p className="muted small">Notes</p><b>{h.customer.notes || '—'}</b></div>
          </div>
          <div className="dpos-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))' }}>
            <div className="dpos-card" style={{ padding: 12 }}><p className="muted small">Bills</p><b>{h.totals.bills}</b></div>
            <div className="dpos-card" style={{ padding: 12 }}><p className="muted small">Total spent</p><b>{inr(h.totals.spent)}</b></div>
            <div className="dpos-card" style={{ padding: 12 }}><p className="muted small">Stitching bills</p><b>{h.totals.stitching}</b></div>
            <div className="dpos-card" style={{ padding: 12 }}><p className="muted small">Open advance orders</p><b>{h.totals.openAdvances}</b></div>
          </div>
          <p className="muted small" style={{ fontWeight: 800, letterSpacing: '.1em', margin: 0 }}>INVOICES</p>
          {!h.sales.length ? <p className="muted">No bills yet.</p> : <div className="dpos-tw"><table><thead><tr><th>Invoice</th><th>Date</th><th>Items</th><th>Payment</th><th className="r">Total</th></tr></thead>
            <tbody>{h.sales.map(x => <tr key={x.invoiceNo} className={`click ${x.status === 'voided' ? 'voided' : ''}`} tabIndex={0} onClick={() => openInvoice?.(x.invoiceNo)} onKeyDown={e => e.key === 'Enter' && openInvoice?.(x.invoiceNo)}>
              <td><b>{x.invoiceNo}</b>{x.stitching ? <span className="muted small"> · stitching</span> : null}</td><td>{when(x.createdAt)}</td><td className="small">{x.items}</td><td>{x.paymentMode === 'upi' ? 'QR / PayNow' : x.paymentMode}</td><td className="r">{inr(x.total)}{x.status !== 'completed' ? <span className="muted small"> ({x.status})</span> : null}</td></tr>)}</tbody></table></div>}
          <p className="muted small" style={{ fontWeight: 800, letterSpacing: '.1em', margin: 0 }}>ADVANCE ORDERS</p>
          {!h.advances.length ? <p className="muted">No advance orders.</p> : <div className="dpos-tw"><table><thead><tr><th>Code</th><th>Date</th><th>Delivery</th><th>Status</th><th className="r">Total</th><th className="r">Balance</th></tr></thead>
            <tbody>{h.advances.map(a => <tr key={a.code}><td><b>{a.code}</b>{a.invoiceNo ? <span className="muted small"> → {a.invoiceNo}</span> : null}</td><td>{when(a.createdAt)}</td><td>{a.deliveryDate ? dmy(a.deliveryDate) : '—'}</td><td>{a.status}</td><td className="r">{inr(a.total)}</td><td className="r">{['pending', 'ready'].includes(a.status) ? inr(a.total - a.deposit) : '—'}</td></tr>)}</tbody></table></div>}
        </div>)}
    </Modal>
  );
}
function Customers({ manager, openInvoice }) {
  const { toast } = useApp();
  const [q, setQ] = useState(''); const [per, setPer] = usePeriod('all'); const [rows, setRows] = useState(null); const [err, setErr] = useState(); const [modal, setModal] = useState(null); const [view, setView] = useState(null);
  const load = useCallback(() => api('/admin/pos/customers?q=' + encodeURIComponent(q)).then(r => { setRows(r); setErr() }).catch(e => setErr(e.message)), [q]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t) }, [load]);
  const shown = (rows || []).filter(c => inPeriod(c.createdAt, per));
  const del = async c => { if (!confirm(`Delete ${c.name || c.phone}? Their past bills are kept.`)) return; try { await api('/admin/pos/customers/' + c.id, { method: 'DELETE' }); toast('Customer deleted.'); load() } catch (e) { setErr(e.message) } };
  return (
    <>
      <div className="dpos-bar-tools"><input type="search" style={{ maxWidth: 320 }} value={q} onChange={e => setQ(e.target.value)} placeholder="Search name or mobile…" aria-label="Search customers" />
        {manager && <PeriodFilter value={per} onChange={setPer} />}<ExportCsv name="customers" header={['Name', 'Mobile', 'Bills', 'Spent ($)', 'Notes']} rows={shown.map(c => [c.name, c.phone, c.bills, (c.spent / 100).toFixed(2), c.notes || ''])} /><button className="dpos-btn" onClick={() => setModal({})}><Icon n="plus" size={16} />Add customer</button></div>
      <Err>{err}</Err>
      <section className="dpos-card">
        {!rows ? <Empty>Loading…</Empty> : !shown.length ? <Empty>No customers yet. They are added automatically when you bill with a mobile number.</Empty> : (
          <div className="dpos-tw"><table><thead><tr><th>Name</th><th>Mobile</th><th className="r">Bills</th><th className="r">Spent</th><th /></tr></thead>
            <tbody>{shown.map(c => <tr key={c.id} className="click" tabIndex={0} onClick={() => setView(c)} onKeyDown={e => e.key === 'Enter' && setView(c)}><td><b>{c.name || '—'}</b></td><td>{c.phone}</td><td className="r">{c.bills}</td><td className="r">{inr(c.spent)}</td>
              <td className="r" style={{ whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}><button className="dpos-btn ghost sm" onClick={() => setView(c)}>View</button>{manager && <> <button className="dpos-btn ghost sm" onClick={() => setModal(c)}>Edit</button> <button className="dpos-btn danger sm" onClick={() => del(c)}>Delete</button></>}</td></tr>)}</tbody></table></div>)}
      </section>
      {view && <CustomerHistory c={view} openInvoice={openInvoice} onClose={() => setView(null)} onEdit={manager ? () => { setModal(view); setView(null) } : null} />}
      {modal && <CustomerModal c={modal.id ? modal : null} onClose={() => setModal(null)} onDone={() => { toast('Customer saved.'); load() }} />}
    </>
  );
}

// ============================ expenses ============================
// ============================ coupons ============================

// ============================ birthdays ============================

// Delivery & Shipping Rules (laid out like Dhanya's): delivery regions, each with weight brackets and their fee, saved to
// /admin/pos/delivery-rules in Mahana's format (regions -> tiers of minGrams / maxGrams / fee in cents), plus the other delivery settings.
const DLV_SAMPLE = () => [
  { name: 'Singapore', active: true, tiers: [['0', '1000', '5'], ['1000', '3000', '8'], ['3000', '5000', '12'], ['5000', '', '18']] },
].map(g => ({ ...g, id: 'region-' + Math.random().toString(36).slice(2, 7), tiers: g.tiers.map(([minGrams, maxGrams, fee]) => ({ minGrams, maxGrams, fee })) }));
function DeliveryRulesCard() {
  const [r, setR] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState(); const [ok, setOk] = useState('');
  const [open, setOpen] = useState({ 0: true }); const [edit, setEdit] = useState(null); const [more, setMore] = useState(false);
  useEffect(() => {
    api('/admin/pos/delivery-rules').then(x => setR({
      ...x, freeOver: rupees(x.freeOver || 0), defaultWeightGrams: String(x.defaultWeightGrams ?? 500), productLines: (x.productLines || []).join('\n'),
      regions: x.regions.map(g => ({ ...g, tiers: g.tiers.map(t => ({ minGrams: String(t.minGrams), maxGrams: t.maxGrams == null ? '' : String(t.maxGrams), fee: rupees(t.fee) })) })),
    })).catch(e => setErr(e.message));
  }, []);
  if (!r) return err ? <p className="dpos-err" role="alert">{err}</p> : <p className="muted">Loading…</p>;
  const up = p => { setR(x => ({ ...x, ...p })); setOk('') };
  const save = async (next = r, msg = 'Saved ✓') => {
    setBusy(true); setErr(); setOk('');
    try {
      const body = {
        enabled: next.enabled, note: (next.note || '').trim(), landingText: (next.landingText || '').trim(), freeOver: toPaise(next.freeOver), defaultWeightGrams: Math.max(0, parseInt(next.defaultWeightGrams, 10) || 0),
        productLines: String(next.productLines || '').split('\n').map(l => l.trim()).filter(Boolean),
        regions: next.regions.map(g => ({ id: g.id, name: g.name.trim(), active: g.active, tiers: g.tiers.map(t => ({ minGrams: Math.max(0, parseInt(t.minGrams, 10) || 0), maxGrams: String(t.maxGrams).trim() === '' ? null : parseInt(t.maxGrams, 10) || 0, fee: toPaise(t.fee) })) })),
      };
      await api('/admin/pos/delivery-rules', { method: 'PUT', body }); setOk(msg);
    } catch (x) { setErr(x.issues?.[0]?.message || x.message) } finally { setBusy(false) }
  };
  const setRegions = (regions, msg) => { const next = { ...r, regions }; setR(next); save(next, msg) }; // enable / disable, rename, add, delete: saved straight away
  return (
    <div className="dlv2">
      <div className="dlv2-top">
        <button type="button" className="dlv2-sample" disabled={busy} onClick={() => { if (r.regions.length && !confirm('Replace your regions with the sample region and tiers?')) return; setOpen({ 0: true }); setRegions(DLV_SAMPLE(), 'Sample region loaded ✓') }}>Load Sample Regions &amp; Tiers</button>
        <button type="button" className="dpos-btn" onClick={() => setEdit({ i: 'new', name: '' })}><Icon n="plus" size={15} />Add Delivery Region</button>
      </div>
      {err && <p className="dpos-err" role="alert">{err}</p>}
      {ok && <p className="dlv2-ok" role="status">{ok}</p>}
      {!r.regions.length && <div className="dlv2-empty">No delivery regions yet. Add a region or load the sample region and tiers.</div>}
      {r.regions.map((g, gi) => {
        const setG = p => up({ regions: r.regions.map((x, k) => k === gi ? { ...x, ...p } : x) });
        const setT = (ti, p) => setG({ tiers: g.tiers.map((x, k) => k === ti ? { ...x, ...p } : x) });
        const isOpen = !!open[gi]; const n = g.tiers.length;
        return (
          <section className={`dlv2-card ${g.active ? '' : 'off'}`} key={g.id || gi}>
            <button type="button" className="dlv2-head" aria-expanded={isOpen} onClick={() => setOpen(o => ({ ...o, [gi]: !o[gi] }))}>
              <span className="dlv2-ic"><Icon n="truck" size={18} /></span>
              <span className="dlv2-t"><span><b>{g.name || 'Unnamed region'}</b><i className={g.active ? 'on' : ''}>{g.active ? 'ACTIVE' : 'DISABLED'}</i></span>
                <small className={n ? 'ok' : 'warn'}>{n ? `✓ ${n} weight ${n === 1 ? 'tier' : 'tiers'} configured` : '⚠ No weight tiers configured (free delivery)'}<em> · {r.regions.length > 1 ? `Region ${gi + 1}` : 'Everywhere'}</em></small></span>
              <span className="dlv2-chev" aria-hidden="true"><Icon n="chevron" size={16} /></span>
            </button>
            <div className="dlv2-bar">
              <button type="button" className="warn" onClick={() => setRegions(r.regions.map((x, k) => k === gi ? { ...x, active: !x.active } : x), g.active ? `${g.name} disabled ✓` : `${g.name} enabled ✓`)}>{g.active ? 'Disable' : 'Enable'}</button>
              <button type="button" onClick={() => setEdit({ i: gi, name: g.name })}><Icon n="edit" size={14} />Edit</button>
              <button type="button" className="bad" disabled={r.regions.length < 2} title={r.regions.length < 2 ? 'Keep at least one region' : undefined} onClick={() => { if (confirm(`Delete the region “${g.name}”?`)) setRegions(r.regions.filter((_, k) => k !== gi), 'Region deleted ✓') }}><Icon n="trash" size={14} />Delete</button>
            </div>
            {isOpen && <div className="dlv2-body">
              <div className="dlv2-bh"><div><p>WEIGHT TIERS &amp; DELIVERY CHARGES</p><small>Set weight brackets in grams (g) and their delivery fee ($). Leave “max” empty for no limit.</small></div>
                <button type="button" className="dpos-btn ghost" onClick={() => setG({ tiers: [...g.tiers, { minGrams: g.tiers.length ? (g.tiers[g.tiers.length - 1].maxGrams || '') : '0', maxGrams: '', fee: '' }] })}><Icon n="plus" size={14} />Add Weight Bracket</button></div>
              {n > 0 && <div className="dlv2-tw"><table>
                <thead><tr><th>#</th><th>MIN WEIGHT (G)</th><th>MAX WEIGHT (G)</th><th>DELIVERY FEE ($)</th><th className="r">ACTION</th></tr></thead>
                <tbody>{g.tiers.map((t, ti) => (
                  <tr key={ti}><td className="n">{ti + 1}</td>
                    <td><span className="dlv2-in"><input aria-label="Minimum grams" inputMode="numeric" value={t.minGrams} onChange={e => setT(ti, { minGrams: e.target.value.replace(/\D/g, '') })} /><em>g</em></span></td>
                    <td><span className="dlv2-in"><input aria-label="Maximum grams (empty = no limit)" inputMode="numeric" placeholder="No limit" value={t.maxGrams} onChange={e => setT(ti, { maxGrams: e.target.value.replace(/\D/g, '') })} /><em>{t.maxGrams === '' ? '(Unlimited)' : 'g'}</em></span></td>
                    <td><span className="dlv2-in fee"><em>$</em><input aria-label="Delivery fee in dollars" inputMode="decimal" value={t.fee} onChange={e => setT(ti, { fee: e.target.value.replace(/[^\d.]/g, '') })} /></span></td>
                    <td className="r"><button type="button" className="dlv2-del" aria-label="Remove bracket" disabled={n < 2} onClick={() => setG({ tiers: g.tiers.filter((_, k) => k !== ti) })}><Icon n="trash" size={16} /></button></td></tr>))}</tbody>
              </table></div>}
              <div className="dlv2-save"><button type="button" className="dpos-btn" disabled={busy} onClick={() => save(r, 'Weight tiers saved ✓')}><Icon n="save" size={15} />{busy ? 'Saving…' : 'Save Weight Tiers'}</button></div>
            </div>}
          </section>);
      })}

      <section className="dlv2-card more">
        <button type="button" className="dlv2-head" aria-expanded={more} onClick={() => setMore(m => !m)}>
          <span className="dlv2-ic"><Icon n="gear" size={18} /></span>
          <span className="dlv2-t"><span><b>More delivery settings</b><i className={r.enabled ? 'on' : ''}>{r.enabled ? 'RULES ON' : 'RULES OFF'}</i></span><small>Charge for delivery, free delivery amount, default product weight and the delivery notes customers see</small></span>
          <span className="dlv2-chev" aria-hidden="true"><Icon n="chevron" size={16} /></span>
        </button>
        {more && <div className="dlv2-body">
          <label className="dlv2-sw"><input type="checkbox" checked={r.enabled} onChange={e => up({ enabled: e.target.checked })} /><span><b>Charge for delivery</b><small>Off: every online order is delivered free.</small></span></label>
          <div className="dlv2-two">
            <label className="f">Free delivery when the order is at least ($, 0 = never)<input inputMode="decimal" value={r.freeOver} onChange={e => up({ freeOver: e.target.value })} /></label>
            <label className="f">Weight counted for a product with none (grams)<input inputMode="numeric" value={r.defaultWeightGrams} onChange={e => up({ defaultWeightGrams: e.target.value.replace(/\D/g, '') })} /></label>
          </div>
          <div className="dlv2-two">
            <label className="f">Shipping note (bag and checkout)<textarea rows={3} maxLength={300} value={r.note || ''} onChange={e => up({ note: e.target.value })} placeholder="e.g. Delivered within 3 to 5 working days across Singapore." /></label>
            <label className="f">Landing page delivery line<textarea rows={3} maxLength={500} value={r.landingText || ''} onChange={e => up({ landingText: e.target.value })} placeholder="e.g. Fast delivery: get your order within 3 to 5 days." /></label>
          </div>
          <label className="f">Product page delivery lines (one per line)<textarea rows={3} value={r.productLines} onChange={e => up({ productLines: e.target.value })} placeholder={'Standard delivery: 3 to 5 working days\nFree delivery over $150'} /></label>
          <div className="dlv2-save"><button type="button" className="dpos-btn" disabled={busy} onClick={() => save()}><Icon n="save" size={15} />{busy ? 'Saving…' : 'Save Delivery Settings'}</button></div>
        </div>}
      </section>

      {edit && <div className="dpos-modal" role="dialog" aria-modal="true" aria-label={edit.i === 'new' ? 'Add delivery region' : 'Edit delivery region'} onMouseDown={e => e.target === e.currentTarget && setEdit(null)}>
        <form className="dpos-sheet dlv2-modal" onSubmit={e => {
          e.preventDefault(); if (!edit.name.trim()) return;
          if (edit.i === 'new') { const i = r.regions.length; setOpen(o => ({ ...o, [i]: true })); setRegions([...r.regions, { id: 'region-' + Math.random().toString(36).slice(2, 7), name: edit.name.trim(), active: true, tiers: [{ minGrams: '0', maxGrams: '', fee: '' }] }], 'Region added ✓') }
          else setRegions(r.regions.map((x, k) => k === edit.i ? { ...x, name: edit.name.trim() } : x), 'Region saved ✓');
          setEdit(null);
        }}>
          <div className="dlv2-mh"><b>{edit.i === 'new' ? 'Add New Delivery Region' : 'Edit Delivery Region'}</b><button type="button" aria-label="Close" onClick={() => setEdit(null)}>✕</button></div>
          <label className="f">REGION NAME<input autoFocus required maxLength={60} value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Singapore, East Malaysia" /></label>
          <div className="dlv2-mf"><button type="button" className="dpos-btn ghost" onClick={() => setEdit(null)}>Cancel</button><button className="dpos-btn">{edit.i === 'new' ? 'Create Region' : 'Save Region'}</button></div>
        </form>
      </div>}
    </div>
  );
}

function Settings({ onSaved }) {
  const [s, setS] = useState(null); const [err, setErr] = useState(); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { api('/admin/pos/settings').then(setS).catch(e => setErr(e.message)) }, []);
  useEffect(() => { if (s) document.documentElement.style.setProperty('--pos-accent', s.accent || '') }, [s?.accent]); // eslint-disable-line
  if (!s) return err ? <Err>{err}</Err> : <Empty>Loading…</Empty>;
  const preset = (i, p) => setS({ ...s, deliveryPresets: s.deliveryPresets.map((x, n) => n === i ? { ...x, ...p } : x) });
  const save = async e => {
    e.preventDefault(); setBusy(true); setErr(); setOk(false);
    try { const out = await api('/admin/pos/settings', { method: 'PUT', body: { ...s, gstin: s.gstin.trim().toUpperCase(), deliveryPresets: s.deliveryPresets.filter(p => p.name.trim()).map(p => ({ name: p.name.trim(), fee: p.fee })) } }); setS(out); setOk(true); onSaved() }
    catch (x) { setErr(x.issues?.[0]?.message || x.message) } finally { setBusy(false) }
  };
  const f = (k, label, extra = {}) => <label className="f">{label}<input value={s[k] || ''} maxLength={extra.max || 80} inputMode={extra.mode} type={extra.type} placeholder={extra.ph} onChange={e => setS({ ...s, [k]: e.target.value })} /></label>;
  return (
    <div className="pset">
      <section className="dpos-card pset-top"><span className="pset-ico"><Icon n="gear" /></span><div><h2 style={{ margin: 0 }}>Shop settings</h2><p className="sub">Update the shop profile, logo, colour and stock alerts used across the POS and invoices.</p></div></section>
      <div className="pset-grid">
        <div className="pset-col">
          <StockAlertsCard />
          <form onSubmit={save} className="pset-col">
            <section className="dpos-card"><h2><Icon n="shop" />Shop profile</h2>
              <p className="sub" style={{ marginBottom: 10 }}>Printed on POS bills. Leave a box empty to use your website’s store details.</p>
              <div className="dpos-grid">{f('ownerName', 'Shop owner name')}{f('shopName', 'Shop name')}</div>
              <div className="dpos-grid">{f('shopPhone', 'Contact number', { max: 30, mode: 'tel', ph: '98765 43210' })}{f('shopEmail', 'Email ID', { max: 120, type: 'email', ph: 'shop@example.com' })}</div>
              <div className="dpos-grid">{f('ownerPhone', 'Owner phone number', { max: 30, mode: 'tel' })}{f('whatsapp', 'WhatsApp number', { max: 30, mode: 'tel', ph: 'Same as contact number' })}</div>
              <label className="f">Shop address (one line per row)<textarea rows={3} maxLength={400} value={s.shopAddress || ''} onChange={e => setS({ ...s, shopAddress: e.target.value })} placeholder={'Street, area\nCity - PIN'} /></label>
              <div className="dpos-grid">{f('city', 'City / location', { max: 80 })}{f('hours', 'Business hours', { max: 120, ph: 'e.g. Open daily, 10 AM – 9 PM' })}</div>
              <div className="dpos-grid">{f('shopNameTamil', 'Shop name (second language)')}{f('instagram', 'Instagram ID', { max: 60, ph: 'yourshop.official' })}</div>
              <label className="f">GST Reg. No. (on GST invoices)<input value={s.gstin} onChange={e => setS({ ...s, gstin: e.target.value })} maxLength={15} placeholder="Optional · e.g. M90312345A" style={{ fontFamily: 'monospace' }} /></label>
              <LogoCard />
            </section>
            <section className="dpos-card"><h2><Icon n="doc" />GST &amp; invoice number</h2>
              <p className="sub" style={{ marginBottom: 12 }}>Your GST registration number is in Shop profile above. Turn it on per bill type here. Amounts are unchanged.</p>
              <label style={{ display: 'flex', gap: 10, alignItems: 'center' }}><input type="checkbox" checked={s.showGstRetail} onChange={e => setS({ ...s, showGstRetail: e.target.checked })} /><span><b>Show on retail invoices</b><br /><span className="muted small">POS bills</span></span></label>
              <label className="f" style={{ marginTop: 14 }}>Terms &amp; notes printed on the invoice (one point per line)<textarea rows={3} maxLength={600} value={s.terms || ''} onChange={e => setS({ ...s, terms: e.target.value })} placeholder="e.g. Custom-stitched and altered garments are made to order and are non-returnable." /></label>
              <p className="sub" style={{ marginTop: 12 }}>Invoice numbers are created automatically, like INV-2026-G3AKL.</p>
            </section>
            <section className="dpos-card"><h2><Icon n="truck" />Delivery &amp; packing quick picks</h2>
              {s.deliveryPresets.map((p, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <input aria-label="Name" value={p.name} onChange={e => preset(i, { name: e.target.value })} placeholder="e.g. Within Kumbakonam" />
                  <input aria-label="Fee in dollars" style={{ maxWidth: 140 }} inputMode="decimal" defaultValue={rupees(p.fee)} onBlur={e => preset(i, { fee: toPaise(e.target.value) })} placeholder="$ fee" />
                  <button type="button" className="dpos-btn ghost sm" aria-label="Remove" onClick={() => setS({ ...s, deliveryPresets: s.deliveryPresets.filter((_, n) => n !== i) })}>✕</button></div>))}
              <button type="button" className="dpos-btn ghost sm" onClick={() => setS({ ...s, deliveryPresets: [...s.deliveryPresets, { name: '', fee: 0 }] })}>+ Add delivery option</button>
              <p className="sub" style={{ marginTop: 10 }}>These appear as a quick pick on the billing screen. Online-store shipping is managed separately.</p>
            </section>
            <Err>{err}</Err>{ok && <p className="dpos-ok" role="status">Saved.</p>}
            <div><button className="dpos-btn" disabled={busy} type="submit">{busy ? 'Saving…' : 'Save settings'}</button></div>
          </form>
          <LoginPasswordCard />
        </div>
        <div className="pset-col">
          <section className="dpos-card"><h2>Website &amp; store location</h2>
            <p className="sub">Boutique location, hours and Instagram shown on the homepage, footer and map.</p>
            <StoreSettingsForm />
          </section>
          <StaffAccountsCard />
          <form onSubmit={save} className="pset-col">
            <AccentPicker value={s.accent || ''} onChange={v => setS({ ...s, accent: v })} />
            <div style={{ justifySelf: 'start' }}><button className="dpos-btn" disabled={busy} type="submit">{busy ? 'Saving…' : 'Save colour'}</button></div>
          </form>
        </div>
      </div>
      <StaffPermissionsCard />
    </div>
  );
}

// ============================ page ============================
export default function AdminPos() {
  const { user, authReady } = useApp();
  const { tab = 'billing' } = useParams();
  const nav = useNavigate();
  const [shop, setShop] = useState(null); const [done, setDone] = useState(null); const [advDone, setAdvDone] = useState(null); const [tick, setTick] = useState(0); const [err, setErr] = useState();
  const access = useAccess(user); const tabPath = '/admin/billing' + (tab === 'billing' ? '' : '/' + tab);
  // the owner / an admin can give any role any of these pages (Store settings -> Staff dashboard: who sees what)
  const allowed = user && (['owner', 'admin', 'cashier'].includes(user.role) || (user.role === 'inventory' && !!access.allowed?.includes('/admin/billing')));
  const manager = !!user && ['owner', 'admin'].includes(user.role);
  const stocker = !!user && (['owner', 'admin', 'inventory'].includes(user.role) || !!access.allowed?.includes('/admin/billing/inventory'));
  const loadShop = useCallback(() => api('/admin/pos/shop').then(setShop).catch(e => setErr(e.message)), []);
  useEffect(() => { if (allowed) loadShop() }, [allowed, loadShop]);
  // A keyboard-wedge barcode scanner read on any page other than Billing: offer to switch to Billing (the heavy barcode code loads only when this happens).
  // Same detection as Mahalashmi's hook: keys < 45 ms apart, at least 4 characters, Enter within 150 ms. On Billing the scan box handles it itself.
  const [scanned, setScanned] = useState(null);
  useEffect(() => {
    if (!allowed || tab === 'billing') return;
    const buf = { code: '', last: 0, el: null };
    const onKey = e => {
      const now = Date.now(), diff = now - buf.last, t = e.target, isField = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (e.key === 'Enter') {
        const code = buf.code.trim();
        if (code.length >= 4 && diff < 150) {
          e.preventDefault(); e.stopPropagation();
          if (isField && buf.el && buf.el.value && buf.el.value.endsWith(code)) { buf.el.value = buf.el.value.slice(0, -code.length); buf.el.dispatchEvent(new Event('input', { bubbles: true })) }
          buf.code = ''; buf.last = 0; buf.el = null; setScanned(code.toUpperCase()); return;
        }
        buf.code = ''; buf.last = 0; buf.el = null; return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (diff > 45) { buf.code = e.key; buf.last = now; buf.el = isField ? t : null }
        else { buf.code += e.key; buf.last = now; if (isField) buf.el = t }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [allowed, tab]);
  useEffect(() => { document.documentElement.style.setProperty('--pos-accent', shop?.accent || ''); return () => document.documentElement.style.removeProperty('--pos-accent') }, [shop?.accent]);
  // The invoice is a page of its own (/invoice/<token>): print it, share it, copy its link.
  const [pv, setPv] = useState(null); // invoice preview window
  const openInvoice = useCallback((no, row) => setPv({ invoiceNo: no, token: row?.shareToken || null }), []);

  if (!authReady) return <div className="page-pad"><p className="muted">Loading…</p></div>;
  if (!user) return <Navigate to="/login" replace />;
  if (!['owner', 'admin', 'cashier', 'inventory'].includes(user.role)) return <StaffOnly />;
  if (['stitching', 'stitching-orders', 'stitching-reports'].includes(tab)) return <Navigate to="/admin/billing/measurements" replace />; // the old stitching pages now live in Measurements
  if (!(tab in TABS)) return <Navigate to="/admin/staff" replace />;
  // a page the owner / an admin has not given this role: back to the staff dashboard
  if (!manager) { if (!access.loaded) return <div className="page-pad"><p className="muted">Loading…</p></div>; if (!access.can(tabPath)) return <Navigate to="/admin/staff" replace /> }

  const onSale = sale => { setDone(sale); setTick(t => t + 1) };
  const onAdvance = adv => { setTick(t => t + 1); setAdvDone(adv) }; // the saved advance order is kept in Advance Orders; its receipt shows first
  const onBilled = (sale, invoiceNo) => { setTick(t => t + 1); if (sale) setDone(sale); else if (invoiceNo) openInvoice(invoiceNo) };
  const goExpenses = () => { window.location.assign('/admin/billing/expenses') };
  const body = {
    billing: <Billing channel="retail" shop={shop} onSale={onSale} onAdvance={onAdvance} />,
    analytics: <Analytics channel="retail" openInvoice={openInvoice} tick={tick} goExpenses={goExpenses} />,
    advance: <AdvanceOrders manager={manager} tick={tick} onBilled={onBilled} openInvoice={openInvoice} />,
    measurements: <PosMeasurements />,
    'stitching-designs': <StitchingDesigns />,
    orders: <OrderHistory manager={manager} tick={tick} openInvoice={openInvoice} onChanged={() => setTick(t => t + 1)} />,
    inventory: <PosInventory manager={manager} stocker={stocker} />, customers: <Customers manager={manager} openInvoice={openInvoice} />, coupons: <PosCoupons />,
    expenses: <PosExpenses />, delivery: <div className="dl-page"><DeliveryRulesCard /><EasyParcelCard /></div>, settings: <Settings onSaved={loadShop} />,
  }[tab];
  const sub = {
    stitching: 'Stitching work at a glance: what is due, what is late and what it earned', 'stitching-orders': 'Every bill with stitching and every open advance order, with due dates and status', 'stitching-reports': 'Stitching revenue by garment and by day', 'stitching-designs': 'Add your own front and back neck designs; they appear when measurements are taken',
    billing: 'Quick invoice generator · stock synced with the online store · for in-store (offline) and online-order billing', analytics: 'Real-time store & channel insights', advance: 'Orders booked with a deposit, billed when the customer collects', orders: 'Manage and track past invoices',
    inventory: 'Manage products and stock — add, edit and adjust', customers: 'Customer details', coupons: 'Create discount codes and send them to customers on WhatsApp. Applies to the product subtotal only.',
    expenses: 'Record spending by category and see your real net profit', delivery: 'Configure delivery regions and weight-bracket shipping charges (0–1 kg, 1–3 kg, etc.)', settings: 'POS logo, shop details on bills, GST number and delivery quick picks',
  }[tab];
  const title = { billing: 'POS Billing Panel', analytics: 'POS Analytics', orders: 'Order History', measurements: 'Measurements', stitching: 'Stitching Dashboard', 'stitching-orders': 'Stitching Orders', 'stitching-reports': 'Stitching Reports', 'stitching-designs': 'Stitching Designs', inventory: 'Inventory', advance: 'Advance Orders', customers: 'Customers', coupons: 'Coupon Management', birthdays: 'Date of Birth', expenses: 'Expense Tracker', delivery: 'Delivery & Shipping Rules', settings: 'Settings' }[tab];
  return (
    <AdminShell title={title} sub={sub}>
      <Err>{err}</Err>
      {body}
      {allowed && <LowStockAlert />}
      {scanned && <Suspense fallback={null}><ScanRedirect code={scanned} goBilling={() => nav('/admin/billing')} onClose={() => setScanned(null)} /></Suspense>}
      {pv && <InvoicePreview token={pv.token} invoiceNo={pv.invoiceNo} onClose={() => setPv(null)} />}
      {done && <BillDone sale={done} shop={shop} onClose={() => setDone(null)} />}
      {advDone && <AdvanceDone adv={advDone} shop={shop} onClose={() => setAdvDone(null)} onView={() => { setAdvDone(null); nav('/admin/billing/advance') }} />}
    </AdminShell>
  );
}
