// Contact helpers. Everything is derived from the store settings (Admin → Store settings), so one edit updates the whole site.
export const digits = p => (p || '').replace(/\D/g, '');
export const telLink = p => (p ? `tel:${p.replace(/[^+\d]/g, '')}` : null);
// 8-digit Singapore numbers get the 65 country code for WhatsApp; numbers already written with a country code are used as-is.
// The enquiry form as a WhatsApp message: every filled-in field on its own line.
export const enquiryText = f => {
  const t = v => (v || '').trim();
  const lines = [['👤', 'Name', t(f?.name)], ['📞', 'Phone', t(f?.phone)], ['✉️', 'Email', t(f?.email)], ['🛍️', 'Looking for', t(f?.interest)], ['💬', 'Message', t(f?.message)]].filter(([, , v]) => v).map(([e, k, v]) => `${e} *${k}:* ${v}`);
  return ['✨ Hello *Mahana Boutique & Tailors* 👋', 'I would like to enquire. 🙏', ...(lines.length ? ['', ...lines] : [])].join('\n');
};
const anyField = f => ['name', 'phone', 'email', 'interest', 'message'].some(k => (f?.[k] || '').trim());
// After the form is sent it is cleared, so WhatsApp then uses the enquiry that was just sent.
export const enquiryWa = (phone, f, last) => waLink(phone, enquiryText(anyField(f) || !last ? f : last));
export const waLink = (phone, text = '') => {
  const d = digits(phone); if (!d) return null;
  // api.whatsapp.com keeps emojis intact; the wa.me redirect turns them into "�"
  return `https://api.whatsapp.com/send?phone=${d.length === 8 ? '65' + d : d}${text ? `&text=${encodeURIComponent(text)}` : ''}`;
};
