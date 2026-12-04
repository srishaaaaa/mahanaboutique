// Money in server messages (errors shown to staff): Singapore dollars, "S$" + 2 decimals, the same as the admin screens. Amounts are cents.
export const sgd = cents => {
  const n = Number(cents);
  if (!Number.isFinite(n)) return 'S$0.00';
  const v = (Math.abs(n) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (n < 0 && v !== '0.00' ? '-' : '') + 'S$' + v;
};
