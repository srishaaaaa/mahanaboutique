import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import Modal from './Modal';
import { BACK_NECKS, FRONT_NECKS, Sheet } from './NeckPicker';

// Measurements for a bill line in Billing, laid out like HM Boutique's: a new line opens on "Select Front Neck Type",
// then one column of Patterns (neck types, sleeve, due date, extra charge), Measurements (cm) two across, and Remarks.
export const SLEEVE_TYPES = ['Sleeveless', 'Short', '3/4', 'Full', 'Puff', 'Bell', 'Custom'];
export const SLEEVE_LENGTHS = ['Short', 'Elbow', '3/4', 'Full'];
export const CM_FIELDS = [['front_neck', 'Front neck'], ['back_neck', 'Back neck'], ['shoulder', 'Shoulder'], ['sleeve_length', 'Sleeve length'], ['arm_hole_curve', 'Arm hole curve'], ['shoulder_to_waist', 'Shoulder to waist'],
  ['chest', 'Chest'], ['waist', 'Waist'], ['blouse_length', 'Blouse length'], ['side_cut', 'Side cut'], ['front_cut', 'Front cut'], ['back_cut', 'Back cut']];

// One line of text for the bill / invoice, e.g. "Front: V Neck · Back: U Neck · Sleeve: Puff, Elbow · Chest 86 cm".
export const measureSummary = m => {
  if (!m) return '';
  const parts = [m.frontNeck && `Front neck: ${m.frontNeck}`, m.backNeck && `Back neck: ${m.backNeck}`, (m.sleeveType || m.sleeveLength) && `Sleeve: ${[m.sleeveType, m.sleeveLength].filter(Boolean).join(', ')}`,
    ...CM_FIELDS.filter(([k]) => m.cm?.[k]).map(([k, l]) => `${l} ${m.cm[k]} cm`), m.dueDate && `Due ${m.dueDate.split('-').reverse().join('-')}`, ...(m.remarks || [])];
  return parts.filter(Boolean).join(' · ');
};

function Chips({ options, value, onChange, label }) {
  return (
    <div className="msr-f"><span className="msr-l">{label}</span>
      <div className="msr-chips" role="group" aria-label={label}>
        {options.map(o => <button key={o} type="button" className={value === o ? 'on' : ''} aria-pressed={value === o} onClick={() => onChange(value === o ? '' : o)}>{o}</button>)}
      </div>
    </div>
  );
}

// itemName: the bill line (shown under the title). charge: the extra charge for modifications already on the bill for
// this item (dollars text, '' = none). onSave(measure, charge).
export default function MeasureModal({ value, onSave, onClose, charge = '', itemName = '' }) {
  const [extra, setExtra] = useState(charge ? 'extra' : 'free'); const [amt, setAmt] = useState(charge || '');
  const [m, setM] = useState(() => ({ frontNeck: '', backNeck: '', sleeveType: '', sleeveLength: '', dueDate: '', ...value, cm: { ...(value?.cm || {}) }, remarks: [...(value?.remarks || [])] }));
  const hasDraft = !!(value || charge);
  // a new measurement starts on the front neck picker; Cancel there closes the window (later it just goes back)
  const [sheet, setSheet] = useState(hasDraft ? null : 'front'); const [firstPick, setFirstPick] = useState(!hasDraft);
  const [mine, setMine] = useState({ front: [], back: [], sleeveTypes: [], sleeveLengths: [] });
  useEffect(() => { api('/admin/pos/stitch-designs').then(setMine).catch(() => {}) }, []);
  const withMine = (base, list) => [...base, ...list.map(d => [d.name, d.image ? <img src={d.image} alt={d.name} style={{ width: 64, height: 48, objectFit: 'contain' }} /> : <span className="pick-init">{d.name.slice(0, 2).toUpperCase()}</span>])];
  const FRONT = withMine(FRONT_NECKS, mine.front), BACK = withMine(BACK_NECKS, mine.back);
  const set = p => setM(x => ({ ...x, ...p }));
  const icon = (list, v) => list.find(([l]) => l === v)?.[1];

  const neck = (label, key, list, step) => (
    <div className="msr-f"><span className="msr-l">{label}</span>
      <button type="button" className="msr-neck" onClick={() => setSheet(step)}>
        {m[key] ? <>{icon(list, m[key])}<b>{m[key]}</b></> : <span className="muted">Select {label.toLowerCase()}</span>}
        <span aria-hidden="true">✎</span>
      </button>
    </div>
  );

  const save = () => {
    const cm = Object.fromEntries(Object.entries(m.cm).map(([k, v]) => [k, parseFloat(v)]).filter(([, v]) => v > 0));
    const out = {
      ...(m.frontNeck ? { frontNeck: m.frontNeck } : {}), ...(m.backNeck ? { backNeck: m.backNeck } : {}),
      ...(m.sleeveType ? { sleeveType: m.sleeveType } : {}), ...(m.sleeveLength ? { sleeveLength: m.sleeveLength } : {}),
      ...(m.dueDate ? { dueDate: m.dueDate } : {}), cm, remarks: m.remarks.map(r => r.trim()).filter(Boolean),
    };
    const empty = !Object.keys(cm).length && !out.remarks.length && Object.keys(out).length === 2;
    onSave(empty ? null : out, extra === 'extra' && parseFloat(amt) > 0 ? String(parseFloat(amt)) : ''); onClose();
  };
  const remove = () => { onSave(null, ''); onClose() };

  if (sheet === 'front' && firstPick) {
    // the very first screen of a new measurement: just the front neck picker
    return <Sheet title="Select Front Neck Type" options={FRONT} value={m.frontNeck} onCancel={onClose} onNext={v => { set({ frontNeck: v }); setFirstPick(false); setSheet(null) }} />;
  }

  return (
    <Modal title="Measurements" sub={itemName || 'For this stitching service. Sizes in cm.'} className="msr-modal msr-hm" onClose={onClose}
      footer={<>{hasDraft && <button type="button" className="dpos-btn ghost msr-remove" onClick={remove}>Remove</button>}
        <button type="button" className="dpos-btn msr-save" onClick={save}>Save measurements</button></>}>
      <div className="msr">
        <section className="msr-sec">
          <h4 className="msr-h">Patterns</h4>
          {neck('Front neck type', 'frontNeck', FRONT, 'front')}
          {neck('Back neck type', 'backNeck', BACK, 'back')}
          <Chips label="Sleeve type" options={[...SLEEVE_TYPES, ...(mine.sleeveTypes || []).filter(o => !SLEEVE_TYPES.includes(o))]} value={m.sleeveType} onChange={v => set({ sleeveType: v })} />
          <Chips label="Sleeve length" options={[...SLEEVE_LENGTHS, ...(mine.sleeveLengths || []).filter(o => !SLEEVE_LENGTHS.includes(o))]} value={m.sleeveLength} onChange={v => set({ sleeveLength: v })} />
          <label className="msr-f"><span className="msr-l">Due date (optional)</span><input type="date" value={m.dueDate} onChange={e => set({ dueDate: e.target.value })} /></label>
          <div className="msr-f"><span className="msr-l">Extra charge for modifications</span>
            <div className="msr-charge">
              <div className="msr-chips" role="radiogroup" aria-label="Extra charge for modifications">
                <button type="button" role="radio" aria-checked={extra === 'free'} className={extra === 'free' ? 'on' : ''} onClick={() => setExtra('free')}>No extra charge</button>
                <button type="button" role="radio" aria-checked={extra === 'extra'} className={extra === 'extra' ? 'on' : ''} onClick={() => setExtra('extra')}>Extra charge</button>
              </div>
              {extra === 'extra' && <span className="msr-cm msr-amt"><em>S$</em><input autoFocus inputMode="decimal" aria-label="Extra charge in dollars" placeholder="0" value={amt} onChange={e => setAmt(e.target.value.replace(/[^\d.]/g, '').slice(0, 8))} /></span>}
            </div>
            {extra === 'extra' && <small className="msr-note">Added to the bill and the invoice as a separate “Modification charge” line.</small>}
          </div>
        </section>

        <section className="msr-sec">
          <h4 className="msr-h">Measurements (cm)</h4>
          <div className="msr-grid">
            {CM_FIELDS.map(([k, l]) => (
              <label key={k} className="msr-f"><span className="msr-l">{l}</span>
                <span className="msr-cm"><input inputMode="decimal" placeholder="0" value={m.cm[k] ?? ''} onChange={e => set({ cm: { ...m.cm, [k]: e.target.value.replace(/[^\d.]/g, '').slice(0, 6) } })} /><em>cm</em></span>
              </label>))}
          </div>
        </section>

        <section className="msr-sec">
          <div className="msr-rh"><h4 className="msr-h">Remarks</h4><button type="button" className="msr-addrem" onClick={() => set({ remarks: [...m.remarks, ''] })}>+ Add remark</button></div>
          {!m.remarks.length && <p className="muted small" style={{ margin: 0 }}>No remarks added.</p>}
          {m.remarks.map((r, i) => (
            <div key={i} className="msr-remrow">
              <textarea rows={2} maxLength={200} value={r} placeholder={`Remark ${i + 1}`} autoFocus={!r} onChange={e => set({ remarks: m.remarks.map((x, j) => j === i ? e.target.value : x) })} />
              <button type="button" aria-label="Remove remark" onClick={() => set({ remarks: m.remarks.filter((_, j) => j !== i) })}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg></button>
            </div>))}
        </section>
      </div>
      {sheet === 'front' && <Sheet title="Select Front Neck Type" options={FRONT} value={m.frontNeck} onCancel={() => setSheet(null)} onNext={v => { set({ frontNeck: v }); setSheet(null) }} />}
      {sheet === 'back' && <Sheet title="Select Back Neck Type" options={BACK} value={m.backNeck} last onCancel={() => setSheet(null)} onNext={v => { set({ backNeck: v }); setSheet(null) }} />}
    </Modal>
  );
}
