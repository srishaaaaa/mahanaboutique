// The tailor's MEASUREMENT SHEET (as on HM Boutique): one page per measured item, with the bill, the customer, neck and
// sleeve styles, sizes in big boxes, remarks, space for tailor notes and a signature line. Sheet (A4 / A5) or thermal roll (58 / 80 mm).
import { CM_FIELDS } from '../components/MeasureModal';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const dmy = d => d ? new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const cash = c => '$' + (Number(c || 0) / 100).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const STATUS = { pending: 'Pending', completed: 'Completed', cancelled: 'Cancelled' };
const ref = b => (b.kind === 'advance' ? 'Advance ' : '') + '#' + b.invoiceNo;

function shopOf(store) {
  const s = store || {};
  return { name: s.name || 'Mahana Boutique & Tailors', address: (s.address || []).join(', '), phone: s.phone || '', email: s.email || '' };
}

function thermal(list, mm, shop) {
  const kv = (l, v) => `<div class="kv"><span>${esc(l)}</span><b>${esc(v)}</b></div>`;
  const sheets = [];
  for (const b of list) b.items.forEach((it, idx) => {
    const m = it.measure || {}, filled = CM_FIELDS.filter(([k]) => m.cm?.[k]);
    sheets.push(`<section class="t">
      <div class="c shop">${esc(shop.name)}</div>${shop.address ? `<div class="c sm">${esc(shop.address)}</div>` : ''}${shop.phone ? `<div class="c sm">Ph: ${esc(shop.phone)}</div>` : ''}
      <div class="dash"></div><div class="c title">MEASUREMENT SHEET</div>
      ${kv('Bill', ref(b))}${kv('Date', dmy(b.billDate))}${kv('Customer', b.customerName || 'Guest')}${b.customerPhone ? kv('Phone', b.customerPhone) : ''}
      <div class="dash"></div>
      <div class="item">${esc(it.name || `Item ${idx + 1}`)}${b.items.length > 1 ? ` (${idx + 1}/${b.items.length})` : ''}</div>
      ${kv('Qty x Price', `${it.quantity || 1} x ${cash(it.unitPrice)}`)}${m.dueDate ? kv('Due', dmy(m.dueDate)) : ''}
      ${[['Front Neck', m.frontNeck], ['Back Neck', m.backNeck], ['Sleeve', m.sleeveType], ['Sleeve Len', m.sleeveLength]].map(([l, v]) => v ? kv(l, v) : '').join('')}
      <div class="dash"></div><div class="c title">MEASUREMENTS (cm)</div>
      ${filled.length ? filled.map(([k, l]) => kv(l, m.cm[k])).join('') : '<div class="c sm">None recorded</div>'}
      ${m.remarks?.length ? `<div class="dash"></div><div class="title">REMARKS</div><ol class="rem">${m.remarks.map(r => `<li>${esc(r)}</li>`).join('')}</ol>` : ''}
      <div class="sig"><div class="line"></div><div class="sl">Authorized Signature</div></div>
      <div class="c sm foot">Powered by Cenexa Systems © 2026</div>
    </section>`);
  });
  const fs = mm === 58 ? 10 : 11.5;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Measurements</title><style>
    @page { size: ${mm}mm auto; margin: 0; }
    *{box-sizing:border-box} html,body{margin:0;padding:0;font-family:"Courier New",monospace;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .t{width:${mm}mm;padding:3mm 3mm 7mm;font-size:${fs}px;line-height:1.35;page-break-after:always} .t:last-child{page-break-after:auto}
    .c{text-align:center}.shop{font-weight:900;font-size:${fs + 2}px;text-transform:uppercase;line-height:1.2}.sm{font-size:${fs - 1.5}px}
    .title{font-weight:800;letter-spacing:.06em;margin:1.5mm 0}.dash{border-top:1px dashed #000;margin:2mm 0}
    .kv{display:flex;justify-content:space-between;gap:2mm}.kv span{flex-shrink:0}.kv b{text-align:right;word-break:break-word}
    .item{font-weight:900;font-size:${fs + 1}px;margin-bottom:1mm;word-break:break-word}.rem{margin:1mm 0 0;padding-left:4mm}
    .sig{margin-top:10mm;text-align:center}.sig .line{border-top:1px solid #000;margin:0 4mm 1mm}.sl{font-weight:800}.foot{margin-top:3mm}
    @media screen{html,body{background:#d9dce1}body{padding:10px 0}.t{margin:0 auto 14px;background:#fff;box-shadow:0 6px 24px rgba(0,0,0,.22)}}
  </style></head><body>${sheets.join('')}</body></html>`;
}

function sheet(list, size, shop) {
  const pages = [];
  for (const b of list) b.items.forEach((it, idx) => {
    const m = it.measure || {}, filled = CM_FIELDS.filter(([k]) => m.cm?.[k]);
    const info = [['Front Neck', m.frontNeck], ['Back Neck', m.backNeck], ['Sleeve Type', m.sleeveType], ['Sleeve Length', m.sleeveLength]];
    pages.push(`<section class="page">
      <header>
        <div class="brand">
          <div><div class="shop">${esc(shop.name)}</div>${shop.address ? `<div class="addr">${esc(shop.address)}</div>` : ''}${shop.phone ? `<div class="addr strong">Phone: ${esc(shop.phone)}</div>` : ''}${shop.email ? `<div class="addr strong">Email: ${esc(shop.email)}</div>` : ''}</div>
          <div class="tagwrap"><span class="tag">MEASUREMENT SHEET</span><div class="no">${esc(ref(b))}</div><div class="sub">${esc(dmy(b.billDate))}</div><div class="sub">Status: ${esc(STATUS[b.status] || b.status)}</div></div>
        </div>
        <div class="billed"><div><div class="lbl">Billed To</div><div class="cust">${esc(b.customerName || 'Guest')}</div>
          <div class="sub">${b.customerPhone ? esc(b.customerPhone) : ''}${b.customerAddress ? ` &nbsp;·&nbsp; ${esc(b.customerAddress)}` : ''}</div></div></div>
      </header>
      <div class="item">
        <div class="row"><div class="name">${esc(it.name || `Item ${idx + 1}`)}<span class="cnt">${b.items.length > 1 ? ` (item ${idx + 1} of ${b.items.length})` : ''}</span></div>
          <div class="price">${it.quantity > 1 ? `${esc(it.quantity)} × ` : ''}${cash(it.unitPrice)}${m.dueDate ? `<br><span class="due">Due: ${esc(dmy(m.dueDate))}</span>` : ''}</div></div>
        <div class="info">${info.map(([l, v]) => `<div class="cell"><span>${l}</span><b>${esc(v || '-')}</b></div>`).join('')}</div>
      </div>
      <div class="h">Measurements</div>
      ${filled.length ? `<div class="grid" style="grid-template-columns:repeat(${filled.length > 9 ? 4 : 3},1fr)">${filled.map(([k, l]) => `<div class="m"><span>${esc(l)}</span><b>${esc(m.cm[k])}<i> cm</i></b></div>`).join('')}</div>` : '<div class="none">No measurements recorded</div>'}
      <div class="h">Remarks</div>
      <div class="remarks">${m.remarks?.length ? `<ol>${m.remarks.map(r => `<li>${esc(r)}</li>`).join('')}</ol>` : ''}</div>
      <div class="h">Tailor Notes</div><div class="notes"></div>
      <div class="signrow"><div class="sign"><div class="sigline"></div><div class="siglabel">Authorized Signature</div><div class="sigshop">For ${esc(shop.name)}</div></div></div>
      <div class="foot">Powered by Cenexa Systems © 2026</div>
    </section>`);
  });
  const a5 = size === 'a5';
  return `<!doctype html><html><head><meta charset="utf-8"><title>Measurements</title><style>
    @page { size: ${a5 ? 'A5' : 'A4'} portrait; margin: ${a5 ? 4 : 6}mm; } ${a5 ? '@media print{html{zoom:.69}}' : ''}
    *{box-sizing:border-box} html,body{margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .page{display:flex;flex-direction:column;height:285mm;overflow:hidden;page-break-after:always;padding:5mm 9mm} .page:last-child{page-break-after:auto}
    @media screen{html,body{background:#d9dce1}body{padding:10px 0}.page{width:210mm;height:297mm;margin:0 auto 14px;background:#fff;box-shadow:0 6px 28px rgba(0,0,0,.22);padding:10mm 12mm;page-break-after:auto}}
    header{border-bottom:3px solid #1c284f;padding-bottom:3mm;margin-bottom:4mm}
    .brand{display:flex;justify-content:space-between;align-items:flex-start;gap:8mm;padding-bottom:3mm;border-bottom:1px solid #ddd}
    .shop{font-size:20px;font-weight:900;text-transform:uppercase;line-height:1.15}.addr{font-size:11.5px;color:#444;margin-top:1mm;max-width:118mm;line-height:1.35}.addr.strong{color:#111;font-weight:700}
    .tagwrap{text-align:right;flex-shrink:0}.tag{display:inline-block;background:#e8ecf7;border:1px solid #b9c3e0;color:#1c284f;font-weight:900;font-size:11px;letter-spacing:.08em;padding:1.2mm 3mm;border-radius:2mm}
    .no{font-size:15px;font-weight:800;font-family:"Courier New",monospace;margin-top:2mm}.sub{font-size:12px;color:#444;margin-top:1mm}
    .billed{padding-top:3mm}.lbl{font-size:10px;font-weight:800;color:#64748b;letter-spacing:.1em;text-transform:uppercase}.cust{font-size:22px;font-weight:800;line-height:1.15;margin-top:1mm}
    .item{border:2px solid #222;border-radius:3mm;padding:3mm 4mm;margin-bottom:4mm}.row{display:flex;justify-content:space-between;align-items:flex-start;gap:6mm}
    .name{font-size:22px;font-weight:800}.cnt{font-size:13px;font-weight:600;color:#555}.price{text-align:right;font-size:18px;font-weight:700}.due{font-size:13px;font-weight:600;color:#B45309}
    .info{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm;margin-top:3mm}.cell{border:1px solid #bbb;border-radius:2mm;padding:2mm 3mm}
    .cell span{display:block;font-size:10px;font-weight:700;color:#555;text-transform:uppercase;letter-spacing:.05em}.cell b{display:block;font-size:15px;margin-top:.5mm}
    .h{font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#1c284f;margin:1mm 0 2.5mm}
    .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm;margin-bottom:4mm}
    .m{border:2px solid #222;border-radius:3mm;padding:3mm 5mm;min-height:21mm;display:flex;flex-direction:column;justify-content:space-between}
    .m span{font-size:12px;font-weight:700;color:#444;text-transform:uppercase;letter-spacing:.04em}.m b{font-size:28px;font-weight:800;line-height:1.1}.m i{font-size:14px;font-style:normal;font-weight:600;color:#444}
    .none{font-size:14px;color:#777;margin-bottom:4mm}.remarks{padding:0 0 0 1mm;min-height:14mm;font-size:15px;margin-bottom:3mm}.remarks ol{margin:0;padding-left:6mm}.remarks li{margin-bottom:1mm}
    .notes{flex:1;min-height:6mm}.signrow{display:flex;justify-content:flex-end;margin-top:3mm}.sign{width:62mm;text-align:center}
    .sigline{border-top:1.5px solid #111;margin-top:11mm}.siglabel{font-size:12.5px;font-weight:800;margin-top:1.5mm}.sigshop{font-size:10.5px;color:#555;margin-top:.5mm}
    .foot{text-align:center;font-size:9.5px;color:#888;border-top:1px solid #e5e5e5;margin-top:4mm;padding-top:2mm}
  </style></head><body>${pages.join('')}</body></html>`;
}

// prefs: { type: 'thermal' | 'sheet', paper: '58' | '80' | 'a4' | 'a5' } (the PrintSettings choice)
export function measureSheetHtml(list, prefs, store) {
  const shop = shopOf(store);
  return prefs?.type === 'thermal' ? thermal(list, prefs.paper === '58' ? 58 : 80, shop) : sheet(list, prefs?.paper, shop);
}

// Prints an HTML document through a hidden frame (no new tab).
export function printHtml(html) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  f.srcdoc = html;
  f.onload = () => setTimeout(() => { f.contentWindow?.focus(); f.contentWindow?.print(); setTimeout(() => f.remove(), 60000) }, 300);
  document.body.appendChild(f);
}
