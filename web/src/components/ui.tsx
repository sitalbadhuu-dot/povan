import { createContext, useCallback, useContext, useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Inbox, Loader2, X } from 'lucide-react';
import { label as fmtLabel } from '../lib/format';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent' | 'red';
const variants: Record<Variant, string> = {
  primary: 'bg-navy-900 text-white hover:bg-navy-800 shadow-sm',
  accent: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50',
  ghost: 'text-slate-600 hover:bg-slate-100',
  danger: 'bg-accent-600 text-white hover:bg-accent-700',
  red: 'bg-accent-600 text-white hover:bg-accent-700 shadow-sm',
};
export function Button({ variant = 'primary', size = 'md', busy, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; busy?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={cx('inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-60', size === 'sm' ? 'px-2.5 py-1.5 text-xs' : size === 'lg' ? 'px-5 py-3 text-base' : 'px-4 py-2 text-sm', variants[variant], className)}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Card({ className, children, title, actions }: { className?: string; children: ReactNode; title?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={cx('card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-navy-900">{title}</h2>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

const tone: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  blue: 'bg-blue-50 text-blue-700 ring-blue-200',
  teal: 'bg-brand-50 text-brand-700 ring-brand-100',
  amber: 'bg-amber-50 text-amber-700 ring-amber-200',
  red: 'bg-rose-50 text-rose-700 ring-rose-200',
  gray: 'bg-slate-100 text-slate-600 ring-slate-200',
  navy: 'bg-navy-900 text-white ring-navy-900',
};
const STATUS_TONE: Record<string, keyof typeof tone> = {
  ACTIVE: 'green', VERIFIED: 'green', PAID: 'green', DELIVERED: 'green', COMPLETED: 'green', AWARDED: 'green', APPROVED: 'green', ACCEPTED: 'green', OPEN_FOR_BIDDING: 'teal', PUBLISHED: 'teal', REOPENED: 'teal', SUBMITTED: 'blue', ISSUED: 'blue', ACKNOWLEDGED: 'blue', CONFIRMED: 'blue',
  PROCESSING: 'blue', DISPATCHED: 'blue', PACKED: 'blue', SHIPPED: 'blue', OUT_FOR_DELIVERY: 'blue', PENDING_REVIEW: 'amber', NEGOTIATION: 'amber', OPEN: 'amber', IN_PROGRESS: 'blue', RESOLVED: 'green', UNVERIFIED: 'gray', DOCUMENTS_REQUESTED: 'amber', COMPLETE: 'green', QUEUED: 'gray', UNDER_REVIEW: 'amber', PENDING: 'amber', PENDING_APPROVAL: 'amber', AWARD_PENDING_APPROVAL: 'amber', CLOSING_SOON: 'amber', UNDER_EVALUATION: 'amber', PARTIALLY_DELIVERED: 'amber',
  SCHEDULED: 'blue', EXPIRED: 'gray', REQUESTED: 'amber', PLACED: 'amber', RETURN_REQUESTED: 'amber', REFUND_PENDING: 'amber', LOCKED: 'gray', CLOSED: 'gray', DRAFT: 'gray', SENT: 'gray', WITHDRAWN: 'gray', NOT_SELECTED: 'gray', INACTIVE: 'gray', OUT_OF_STOCK: 'red',
  REJECTED: 'red', SUSPENDED: 'red', CANCELLED: 'red', DISQUALIFIED: 'red', FAILED: 'red', DECLINED: 'red', RETURNED: 'amber', REFUNDED: 'gray', SHORTLISTED: 'teal', VENDOR_CONFIRMING: 'amber', SELECTED: 'teal',
};
export function Badge({ children, color = 'gray', className }: { children: ReactNode; color?: keyof typeof tone; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ring-1 ring-inset', tone[color], className)}>{children}</span>;
}
export function StatusBadge({ status }: { status: string }) {
  return <Badge color={STATUS_TONE[status] ?? 'gray'}>{fmtLabel(status)}</Badge>;
}
/** Labels demonstration records. Pass show={record.sample}: an absent flag means a real record, which gets no label. */
export function SampleTag({ show }: { show?: boolean | undefined }) {
  if (!show) return null;
  return <Badge color="amber" className="uppercase tracking-wide">Sample data</Badge>;
}

export function Field({ label, error, hint, children, className }: { label: string; error?: string[] | string; hint?: string; children: ReactNode; className?: string }) {
  const msg = Array.isArray(error) ? error[0] : error;
  return (
    <label className={cx('block', className)}>
      <span className="label">{label}</span>
      {children}
      {msg ? <span className="mt-1 block text-xs text-rose-600">{msg}</span> : hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx('input', p.className)} />;

/**
 * Number field that keeps what the user types as text and reports a number to the form.
 * The starting "0" is replaced as soon as you type, the field can be emptied (it then reports 0, or `emptyValue`),
 * pasted amounts such as "1,23,500" are accepted, and the value is never re-formatted while typing.
 */
export function NumberInput({ value, onValueChange, decimals = 0, emptyValue = 0, className, onFocus, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max' | 'step'> & { value: number; onValueChange: (n: number) => void; decimals?: number; emptyValue?: number }) {
  const toText = (n: number) => (Number.isFinite(n) ? String(n) : '');
  const parse = (t: string) => (t === '' || t === '.' ? emptyValue : Number(t));
  const [text, setText] = useState(() => toText(value));
  // Follow changes made outside the field (e.g. a record loaded for editing), but not echoes of what was just typed.
  useEffect(() => { setText((t) => (parse(t) === value ? t : toText(value))); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const allowed = decimals > 0 ? new RegExp(`^\\d*(\\.\\d{0,${decimals}})?$`) : /^\d*$/;
  return (
    <input
      {...rest}
      type="text"
      inputMode={decimals > 0 ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={text}
      className={cx('input', className)}
      onFocus={(e) => { if (text === '0') e.target.select(); onFocus?.(e); }}
      onChange={(e) => {
        const el = e.target;
        const raw = el.value;
        const cleaned = raw.replace(/[,\s]/g, '').replace(/^0+(?=\d)/, '');
        if (!allowed.test(cleaned)) return; // letters, signs or too many decimals: keep the previous text
        setText(cleaned);
        onValueChange(parse(cleaned));
        if (cleaned !== raw) {
          // Characters were removed (separators or a leading zero): keep the caret where the user was typing.
          const caret = Math.max(0, (el.selectionStart ?? raw.length) - (raw.length - cleaned.length));
          requestAnimationFrame(() => { if (document.activeElement === el) el.setSelectionRange(caret, caret); });
        }
      }}
    />
  );
}
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={4} {...p} className={cx('input', p.className)} />;
export const Select = ({ children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx('input', p.className)}>{children}</select>;

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin text-brand-600" />{label}</div>;
}
export function ErrorBox({ message, onRetry }: { message: string | null; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="flex-1">{message}</span>
      {onRetry && <button className="font-semibold underline" onClick={onRetry}>Retry</button>}
    </div>
  );
}
export function Notice({ children, tone: t = 'blue' }: { children: ReactNode; tone?: 'blue' | 'amber' | 'green' }) {
  const c = { blue: 'border-blue-200 bg-blue-50 text-blue-800', amber: 'border-amber-200 bg-amber-50 text-amber-800', green: 'border-emerald-200 bg-emerald-50 text-emerald-800' }[t];
  return <div className={cx('rounded-lg border px-3 py-2 text-sm', c)}>{children}</div>;
}
export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <div className="rounded-full bg-slate-100 p-3 text-slate-400">{icon ?? <Inbox className="h-6 w-6" />}</div>
      <p className="font-medium text-slate-700">{title}</p>
      {children && <div className="max-w-md text-sm text-slate-500">{children}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        {back && <Link to={back} className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-navy-900"><ChevronLeft className="h-3 w-3" />Back</Link>}
        <h1 className="text-2xl font-bold tracking-tight text-navy-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="card flex items-start gap-3 p-4">
      {icon && <div className="rounded-lg bg-brand-50 p-2 text-brand-700">{icon}</div>}
      <div className="min-w-0">
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</p>
        <p className="mt-1 text-lg leading-tight font-bold break-words text-navy-900 xl:text-xl">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-navy-950/50 p-4 pt-16" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('w-full rounded-xl bg-white shadow-2xl', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h3 className="font-semibold text-navy-900">{title}</h3>
          <button aria-label="Close" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/** Confirmation dialog for irreversible actions; optionally collects a reason. */
export function useConfirm() {
  const [state, setState] = useState<{ title: string; body: ReactNode; reason?: boolean; confirmLabel?: string; danger?: boolean; resolve: (v: string | null) => void } | null>(null);
  const [reason, setReason] = useState('');
  const confirm = useCallback((o: { title: string; body: ReactNode; reason?: boolean; confirmLabel?: string; danger?: boolean }) => new Promise<string | null>((resolve) => { setReason(''); setState({ ...o, resolve }); }), []);
  const close = (v: string | null) => { state?.resolve(v); setState(null); };
  const dialog = (
    <Modal open={Boolean(state)} onClose={() => close(null)} title={state?.title ?? ''} footer={<>
      <Button variant="secondary" onClick={() => close(null)}>Cancel</Button>
      <Button variant={state?.danger ? 'danger' : 'primary'} disabled={state?.reason && reason.trim().length < 5} onClick={() => close(reason || 'ok')}>{state?.confirmLabel ?? 'Confirm'}</Button>
    </>}>
      <div className="space-y-3 text-sm text-slate-600">
        <div>{state?.body}</div>
        {state?.reason && <Field label="Reason (required)"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="At least 5 characters" /></Field>}
      </div>
    </Modal>
  );
  return { confirm, dialog };
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="flex items-center justify-between pt-4 text-sm text-slate-500">
      <span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}</span>
      <div className="flex gap-1">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
        <span className="px-2 py-1">Page {page} / {pages}</span>
        <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)} className={cx('-mb-px border-b-2 px-4 py-2 text-sm font-medium whitespace-nowrap transition', value === t.id ? 'border-brand-600 text-navy-900' : 'border-transparent text-slate-500 hover:text-slate-800')}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ── Toasts ───────────────────────────────────────────────
type Toast = { id: number; message: string; tone: 'success' | 'error' };
const ToastCtx = createContext<(m: string, tone?: Toast['tone']) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((message: string, t: Toast['tone'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x, { id, message, tone: t }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed right-4 bottom-4 z-[60] flex flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={cx('flex max-w-sm items-start gap-2 rounded-lg px-4 py-3 text-sm text-white shadow-lg', t.tone === 'success' ? 'bg-navy-900' : 'bg-rose-600')}>
            {t.tone === 'success' ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-brand-500" /> : <AlertCircle className="mt-0.5 h-4 w-4" />}
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export function KeyValue({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {items.map(([k, v], i) => (
        <div key={i}>
          <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{k}</dt>
          <dd className="mt-0.5 text-slate-800">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
