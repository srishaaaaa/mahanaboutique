// Every money amount on screen, on bills and in messages: Singapore dollars, "S$" + 2 decimals + thousands separators.
// Amounts are integer cents. -2000 -> "-S$20.00"; NaN / undefined -> "S$0.00". (Built by hand: en-SG currency formatting prints a bare "$".)
export function formatMoney(cents) {
  const n = Number(cents);
  if (!Number.isFinite(n)) return 'S$0.00';
  const v = (Math.abs(n) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (n < 0 && v !== '0.00' ? '-' : '') + 'S$' + v;
}
export const inr = formatMoney; // the older name, kept so every existing call shows S$
export const slugify = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
// Mirrors the server checkout rule (server/index.js). The server stays authoritative.
export const FREE_SHIPPING_AT = 15000; // $150
export const SHIPPING_FLAT = 800; // $8
export const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const rank = s => { const i = SIZE_ORDER.indexOf(s); return i < 0 ? 99 : i };
export const sortSizes = a => [...a].sort((x, y) => rank(x) - rank(y) || x.localeCompare(y));
