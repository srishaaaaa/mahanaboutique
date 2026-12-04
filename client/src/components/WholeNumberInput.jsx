import { useState } from 'react';

// A whole-number box that can be cleared and retyped (no "02", no stuck "0" / "1").
// While it has focus it keeps what is typed as text: digits only, no leading zeros. Every keystroke passes the cleaned
// number up (empty counts as `min`, anything above `max` counts as `max`), so totals and buttons follow live.
// On leaving the box the text is replaced by that cleaned number. The value given and passed up is always a number.
export default function WholeNumberInput({ value, min = 0, max = Infinity, onChange, onFocus, onBlur, ...rest }) {
  const [draft, setDraft] = useState(null); // the text being typed; null when the box is not being edited
  const clean = t => (t === '' ? min : Math.max(min, Math.min(max, parseInt(t, 10) || min)));
  return (
    <input {...rest} type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off"
      value={draft ?? (value ?? '')}
      onFocus={e => { setDraft(value == null ? '' : String(value)); e.target.select(); onFocus?.(e) }}
      onChange={e => { const t = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, ''); setDraft(t); onChange(clean(t)) }}
      onBlur={e => { if (draft != null) onChange(clean(draft)); setDraft(null); onBlur?.(e) }} />
  );
}
