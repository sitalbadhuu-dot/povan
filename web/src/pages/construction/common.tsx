// Shared pieces of the construction marketplace UI: image upload with preview, attachment list,
// requirement summary, quotation form (with live total), message thread and the contact card.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FileText, ImagePlus, MapPin, Paperclip, Trash2, Upload } from 'lucide-react';
import { api, download, uploadFile } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { date, dateTime, money } from '../../lib/format';
import { Badge, Button, Card, ErrorBox, Field, Input, NumberInput, Select, Spinner, Textarea, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import {
  CONSTRUCTION_IMAGE_MAX_BYTES, CONSTRUCTION_IMAGE_TYPES, CONTACT_METHOD_LABELS, NEED_LABELS, QUOTE_STATUS_LABELS, REQUIREMENT_STATUS_LABELS, UNITS,
  quoteTotal, type ConstructionQuote, type ConstructionQuoteStatus, type ConstructionRequirementStatus, type ContactMethod, type NeedType,
} from '@shared/constructionMarket';

export interface VendorPublic {
  id: string; businessName: string; slug: string; verified: boolean; rating: number; ratingCount: number; district?: string; experienceYears: number;
  completedContracts: number; headline?: string; services: string[];
}
export interface RequirementView {
  id: string; ref: string; needType: NeedType; title: string; category: string; description: string; quantity?: number; unit?: string; budget?: number;
  requiredDate?: string; location: { province: string; district: string; municipality: string; ward?: number }; needsDelivery: boolean;
  attachments: { id: string; url: string }[]; quoteDeadline?: string; status: ConstructionRequirementStatus; createdAt: string; quoteCount: number;
}
export type QuoteRow = ConstructionQuote & { fileUrl?: string; vendor?: VendorPublic | null };

const REQ_TONE: Record<ConstructionRequirementStatus, 'amber' | 'blue' | 'green' | 'gray' | 'red' | 'teal'> = {
  OPEN: 'teal', VENDOR_CONFIRMING: 'amber', AWARDED: 'green', COMPLETED: 'green', CLOSED: 'gray', CANCELLED: 'gray', SUSPENDED: 'red',
};
const QUOTE_TONE: Record<ConstructionQuoteStatus, 'amber' | 'blue' | 'green' | 'gray' | 'red' | 'teal'> = {
  SUBMITTED: 'blue', WITHDRAWN: 'gray', REJECTED: 'red', SELECTED: 'amber', CONFIRMED: 'green', DECLINED: 'red', NOT_SELECTED: 'gray',
};
export const RequirementStatus = ({ status }: { status: ConstructionRequirementStatus }) => <Badge color={REQ_TONE[status]}>{REQUIREMENT_STATUS_LABELS[status]}</Badge>;
export const QuoteStatus = ({ status, vendorSide }: { status: ConstructionQuoteStatus; vendorSide?: boolean }) => (
  <Badge color={QUOTE_TONE[status]}>{!vendorSide && status === 'SELECTED' ? 'Selected – waiting for vendor' : QUOTE_STATUS_LABELS[status]}</Badge>
);
export const place = (l: RequirementView['location']) => [l.ward ? `Ward ${l.ward}` : '', l.municipality, l.district].filter(Boolean).join(', ');

/** Upload an image (PUBLIC) with preview, replace and remove. Validates type and size before sending. */
export function ImageUpload({ label, fileId, url, onChange, hint, aspect = 'aspect-[16/6]' }: {
  label: string; fileId?: string; url?: string; onChange: (id: string | undefined, previewUrl?: string) => void; hint?: string; aspect?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | undefined>(url);
  useEffect(() => setPreview(url), [url]);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    if (!CONSTRUCTION_IMAGE_TYPES.includes(f.type)) return setError('Choose a PNG, JPEG or WEBP image.');
    if (f.size > CONSTRUCTION_IMAGE_MAX_BYTES) return setError(`The image must be ${CONSTRUCTION_IMAGE_MAX_BYTES / 1024 / 1024} MB or smaller.`);
    setBusy(true);
    try {
      const up = await uploadFile(f, 'PUBLIC');
      const local = URL.createObjectURL(f);
      setPreview(local);
      onChange(up.id, local);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = '';
    }
  };
  return (
    <Field label={label} hint={hint ?? 'PNG, JPEG or WEBP, up to 5 MB'} error={error ?? undefined}>
      <div className={`relative overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50 ${aspect}`}>
        {preview && fileId ? <img src={preview} alt={`${label} preview`} className="h-full w-full object-cover" /> : (
          <button type="button" onClick={() => ref.current?.click()} className="flex h-full w-full flex-col items-center justify-center gap-1 text-sm text-slate-500 hover:bg-slate-100">
            <ImagePlus className="h-6 w-6" />Choose image from computer
          </button>
        )}
        {busy && <div className="absolute inset-0 grid place-items-center bg-white/70"><Spinner label="Uploading…" /></div>}
      </div>
      <input ref={ref} type="file" accept={CONSTRUCTION_IMAGE_TYPES.join(',')} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {fileId && (
        <div className="mt-2 flex gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={() => ref.current?.click()}><Upload className="h-3.5 w-3.5" />Replace</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setPreview(undefined); onChange(undefined); }}><Trash2 className="h-3.5 w-3.5" />Remove</Button>
        </div>
      )}
    </Field>
  );
}

/** Private documents (photos, drawings, BOQ, quotation PDF). Opened through the authorised download route. */
export function Attachments({ files, label = 'Attachments' }: { files: { id: string; name?: string }[]; label?: string }) {
  const toast = useToast();
  if (!files.length) return null;
  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex flex-wrap gap-2">
        {files.map((f, i) => (
          <button key={f.id} type="button" className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-navy-900 hover:bg-slate-50"
            onClick={() => download(`/files/${f.id}`, f.name ?? `attachment-${i + 1}`).catch((e) => toast((e as Error).message, 'error'))}>
            <Paperclip className="h-3.5 w-3.5" />{f.name ?? `File ${i + 1}`}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Upload several private files; returns their ids. */
export function FileUploads({ value, onChange, max = 10, accept = 'image/png,image/jpeg,image/webp,application/pdf,.xlsx,.docx' }: {
  value: { id: string; fileName: string }[]; onChange: (v: { id: string; fileName: string }[]) => void; max?: number; accept?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const act = useAction();
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {value.map((f) => (
          <span key={f.id} className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-sm"><FileText className="h-3.5 w-3.5" />{f.fileName}
            <button type="button" aria-label={`Remove ${f.fileName}`} className="text-slate-500 hover:text-rose-600" onClick={() => onChange(value.filter((x) => x.id !== f.id))}><Trash2 className="h-3.5 w-3.5" /></button>
          </span>
        ))}
        {value.length < max && <Button type="button" size="sm" variant="secondary" busy={act.busy} onClick={() => ref.current?.click()}><Upload className="h-3.5 w-3.5" />Add file</Button>}
      </div>
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={async (e) => {
        const f = e.target.files?.[0];
        if (ref.current) ref.current.value = '';
        if (!f) return;
        const up = await act.run(() => uploadFile(f));
        if (up) onChange([...value, { id: up.id, fileName: up.fileName }]);
      }} />
      {act.error && <p className="mt-1 text-xs text-rose-600">{act.error}</p>}
    </div>
  );
}

export function RequirementSummary({ r, extra }: { r: RequirementView; extra?: ReactNode }) {
  return (
    <Card title={<span className="flex flex-wrap items-center gap-2">{r.title}<RequirementStatus status={r.status} /></span>}>
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <div><dt className="text-xs text-slate-500">Requirement ID</dt><dd className="font-mono font-semibold">{r.ref}</dd></div>
        <div><dt className="text-xs text-slate-500">Type</dt><dd>{NEED_LABELS[r.needType].label}</dd></div>
        <div><dt className="text-xs text-slate-500">Category</dt><dd>{r.category}</dd></div>
        <div><dt className="text-xs text-slate-500">Approximate location</dt><dd className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-slate-400" />{place(r.location)}</dd></div>
        {r.quantity !== undefined && <div><dt className="text-xs text-slate-500">Quantity / size</dt><dd>{r.quantity} {r.unit}</dd></div>}
        {r.budget !== undefined && <div><dt className="text-xs text-slate-500">Customer's estimated budget</dt><dd>{money(r.budget)}</dd></div>}
        <div><dt className="text-xs text-slate-500">Required by</dt><dd>{r.requiredDate ? date(r.requiredDate) : 'Flexible'}</dd></div>
        <div><dt className="text-xs text-slate-500">Posted</dt><dd>{date(r.createdAt)}</dd></div>
        <div><dt className="text-xs text-slate-500">Quotation deadline</dt><dd>{r.quoteDeadline ? dateTime(r.quoteDeadline) : 'No deadline'}</dd></div>
        {r.needsDelivery && <div><dt className="text-xs text-slate-500">Delivery</dt><dd>Delivery to site needed</dd></div>}
      </dl>
      <p className="mt-4 text-sm whitespace-pre-line text-slate-700">{r.description}</p>
      <div className="mt-4"><Attachments files={r.attachments} label="Photos, drawings and documents" /></div>
      {extra}
    </Card>
  );
}

export interface QuoteFormValue {
  offering: string; unitPrice: number; quantity: number; unit: string; deliveryCharge: number; labourCharge: number; additionalCosts: number;
  completionTime: string; conditions: string; validUntil: string; fileId?: string; fileName?: string;
}
export const emptyQuote = (r: RequirementView): QuoteFormValue => ({
  offering: r.category, unitPrice: 0, quantity: r.quantity ?? 1, unit: r.unit ?? 'lump sum', deliveryCharge: 0, labourCharge: 0, additionalCosts: 0,
  completionTime: '', conditions: '', validUntil: new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10),
});

/** Quotation form with an automatic total. The server recalculates the total; this is only a preview. */
export function QuoteForm({ value, onChange, errors }: { value: QuoteFormValue; onChange: (v: QuoteFormValue) => void; errors: Record<string, string[]> }) {
  const set = <K extends keyof QuoteFormValue>(k: K, v: QuoteFormValue[K]) => onChange({ ...value, [k]: v });
  const total = quoteTotal(value);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Product or service offered" error={errors.offering} className="sm:col-span-2"><Input value={value.offering} onChange={(e) => set('offering', e.target.value)} placeholder="e.g. OPC cement 53 grade, or complete house construction" /></Field>
      <Field label="Price per unit (NPR)" error={errors.unitPrice}><NumberInput value={value.unitPrice} onValueChange={(v) => set('unitPrice', v)} decimals={2} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Quantity" error={errors.quantity}><NumberInput value={value.quantity} onValueChange={(v) => set('quantity', v)} decimals={2} /></Field>
        <Field label="Unit" error={errors.unit}><Select value={value.unit} onChange={(e) => set('unit', e.target.value)}>{[...new Set([value.unit, ...UNITS])].map((u) => <option key={u}>{u}</option>)}</Select></Field>
      </div>
      <Field label="Delivery charge (if any)" error={errors.deliveryCharge}><NumberInput value={value.deliveryCharge} onValueChange={(v) => set('deliveryCharge', v)} decimals={2} /></Field>
      <Field label="Labour charge (if any)" error={errors.labourCharge}><NumberInput value={value.labourCharge} onValueChange={(v) => set('labourCharge', v)} decimals={2} /></Field>
      <Field label="Additional costs" error={errors.additionalCosts}><NumberInput value={value.additionalCosts} onValueChange={(v) => set('additionalCosts', v)} decimals={2} /></Field>
      <Field label="Delivery or completion time" error={errors.completionTime}><Input value={value.completionTime} onChange={(e) => set('completionTime', e.target.value)} placeholder="e.g. 3 days, or 6 months" /></Field>
      <Field label="Quotation valid until" error={errors.validUntil}><Input type="date" value={value.validUntil.slice(0, 10)} onChange={(e) => set('validUntil', e.target.value)} /></Field>
      <Field label="Quotation PDF (optional)">
        <FileUploads max={1} accept="application/pdf" value={value.fileId ? [{ id: value.fileId, fileName: value.fileName ?? 'Quotation PDF' }] : []} onChange={(v) => onChange({ ...value, fileId: v[0]?.id, fileName: v[0]?.fileName })} />
      </Field>
      <Field label="Description and conditions" error={errors.conditions} className="sm:col-span-2"><Textarea value={value.conditions} onChange={(e) => set('conditions', e.target.value)} placeholder="What is included, payment terms, warranty…" /></Field>
      <div className="flex items-center justify-between rounded-lg bg-navy-900 px-4 py-3 text-white sm:col-span-2">
        <span className="text-sm">Total ({value.quantity || 0} × {money(value.unitPrice || 0)} + charges)</span><b className="text-lg">{money(total)}</b>
      </div>
    </div>
  );
}

export const quoteBody = (v: QuoteFormValue) => ({ ...v, validUntil: new Date(`${v.validUntil.slice(0, 10)}T23:59:00`).toISOString(), fileName: undefined });

export function QuoteFigures({ q }: { q: ConstructionQuote }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
      <div><dt className="text-xs text-slate-500">Offered</dt><dd>{q.offering}</dd></div>
      <div><dt className="text-xs text-slate-500">Price</dt><dd>{money(q.unitPrice)} × {q.quantity} {q.unit}</dd></div>
      <div><dt className="text-xs text-slate-500">Delivery / labour / other</dt><dd>{money(q.deliveryCharge)} / {money(q.labourCharge)} / {money(q.additionalCosts)}</dd></div>
      <div><dt className="text-xs text-slate-500">Delivery or completion</dt><dd>{q.completionTime}</dd></div>
      <div><dt className="text-xs text-slate-500">Valid until</dt><dd>{date(q.validUntil)}</dd></div>
      <div><dt className="text-xs text-slate-500">Total</dt><dd className="text-base font-bold text-navy-900">{money(q.total)}</dd></div>
      {q.conditions && <div className="col-span-full"><dt className="text-xs text-slate-500">Description and conditions</dt><dd className="whitespace-pre-line">{q.conditions}</dd></div>}
    </dl>
  );
}

/** Questions and answers through the platform (one thread per customer–vendor pair). */
export function Messages({ requirementId, vendorId, canPost }: { requirementId: string; vendorId?: string; canPost: boolean }) {
  const url = `/construction/requirements/${requirementId}/messages${vendorId ? `?vendorId=${vendorId}` : ''}`;
  const { data, loading, error, reload } = useApi<{ id: string; fromRole: string; body: string; createdAt: string; mine: boolean }[]>(url);
  const [body, setBody] = useState('');
  const act = useAction();
  return (
    <div className="space-y-3">
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Skeleton as="lines" n={3} /> : !data?.length ? <p className="text-sm text-slate-500">No messages yet. Ask a question about the quotation here.</p> : (
        <ul className="max-h-72 space-y-2 overflow-y-auto">
          {data.map((m) => (
            <li key={m.id} className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${m.mine ? 'ml-auto bg-brand-50' : 'bg-slate-100'}`}>
              <p className="text-xs text-slate-500">{m.fromRole === 'CUSTOMER' ? 'Customer' : 'Vendor'} · {dateTime(m.createdAt)}</p>
              <p className="whitespace-pre-line">{m.body}</p>
            </li>
          ))}
        </ul>
      )}
      {canPost && (
        <form className="flex gap-2" onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act.run(() => api.post(`/construction/requirements/${requirementId}/messages`, { body, vendorId }));
          if (ok) { setBody(''); reload(); }
        }}>
          <Input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a message…" aria-label="Message" />
          <Button busy={act.busy} disabled={body.trim().length < 2}>Send</Button>
        </form>
      )}
      {act.error && <p className="text-xs text-rose-600">{act.error}</p>}
    </div>
  );
}

/** Shown only after the vendor has confirmed. Every view is logged on the server. */
export function ContactCard({ requirementId, title }: { requirementId: string; title: string }) {
  const { data, error, loading } = useApi<{ party: 'VENDOR' | 'CUSTOMER'; businessName?: string; contactName?: string; phone?: string; email?: string; address?: string; preferredContact?: ContactMethod; siteAddress?: string; deliveryAddress?: string }>(`/construction/requirements/${requirementId}/contact`);
  return (
    <Card title={title}>
      {error ? <p className="text-sm text-slate-500">{error}</p> : loading || !data ? <Skeleton as="lines" n={4} /> : (
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {data.businessName && <div><dt className="text-xs text-slate-500">Business</dt><dd className="font-semibold">{data.businessName}</dd></div>}
          <div><dt className="text-xs text-slate-500">Contact person</dt><dd>{data.contactName ?? '—'}</dd></div>
          <div><dt className="text-xs text-slate-500">Phone</dt><dd>{data.phone ? <a className="text-brand-700 underline" href={`tel:${data.phone}`}>{data.phone}</a> : '—'}</dd></div>
          {data.email && <div><dt className="text-xs text-slate-500">Email</dt><dd><a className="text-brand-700 underline" href={`mailto:${data.email}`}>{data.email}</a></dd></div>}
          {data.preferredContact && <div><dt className="text-xs text-slate-500">Preferred contact</dt><dd>{CONTACT_METHOD_LABELS[data.preferredContact]}</dd></div>}
          {data.address && <div><dt className="text-xs text-slate-500">Address</dt><dd>{data.address}</dd></div>}
          {data.siteAddress && <div><dt className="text-xs text-slate-500">Project site</dt><dd>{data.siteAddress}</dd></div>}
          {data.deliveryAddress && <div><dt className="text-xs text-slate-500">Delivery location</dt><dd>{data.deliveryAddress}</dd></div>}
        </dl>
      )}
    </Card>
  );
}
