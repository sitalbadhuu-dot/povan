export const money = (n: number | null | undefined, currency = 'NPR') =>
  n === null || n === undefined ? '—' : `${currency} ${(n === 0 ? 0 : n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export const date = (s?: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
export const dateTime = (s?: string | null) => (s ? new Date(s).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
/** How long ago, in words: "Just now", "5 minutes ago", "yesterday"; a date once it is over a week. */
export function ago(s: string, now = Date.now()) {
  const min = Math.round((now - Date.parse(s)) / 60_000);
  if (min < 1) return 'Just now';
  const f = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (min < 60) return f.format(-min, 'minute');
  if (min < 1440) return f.format(-Math.round(min / 60), 'hour');
  return min < 10080 ? f.format(-Math.round(min / 1440), 'day') : date(s);
}
const ACRONYMS: Record<string, string> = { rfq: 'RFQ', rfp: 'RFP', po: 'PO', cod: 'COD', vat: 'VAT', pan: 'PAN', ngo: 'NGO', ingo: 'INGO', sme: 'SME', grn: 'GRN' };
export const label = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()).replace(/\b[a-z]+\b/gi, (w) => ACRONYMS[w.toLowerCase()] ?? w);

export function countdown(target: string, now = Date.now()) {
  const ms = Date.parse(target) - now;
  if (ms <= 0) return 'Closed';
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return d > 0 ? `${d}d ${h}h ${m}m` : `${h}h ${m}m ${s}s`;
}

/** Converts an ISO string to the value format of <input type="datetime-local">. */
export function toLocalInput(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : '');

/** A random key. Browsers offer crypto.randomUUID only on HTTPS and localhost, so a server opened by its IP address needs this. */
export const newKey = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
