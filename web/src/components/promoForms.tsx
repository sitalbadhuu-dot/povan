// Form pieces shared by Banner Management, the section builder, Advertisement Management and the seller's advertising page.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Monitor, Smartphone, X } from 'lucide-react';
import { qs, uploadFile } from '../lib/api';
import { useApi } from '../lib/hooks';
import { date, fromLocalInput, money, toLocalInput } from '../lib/format';
import { Button, Card, Field, Input, Modal, Notice, NumberInput, Select, Spinner, Textarea, cx } from './ui';
import { PreviewFrame, PromoGroup, SponsoredProductCard, SupplierCard } from './promo';
import {
  ALIGNS, BUTTON_STYLES, daysBetween, DEFAULT_DESIGN, FOCALS, IMAGE_POSITIONS, isSafePromoLink, PLACEMENT_INFO, PLACEMENTS, PROMO_IMAGE_MAX_BYTES, PROMO_IMAGE_TYPES, PROMO_TYPE_LABELS,
  type Design, type HomeSection, type Placement, type PlacementConfig, type PromoInput, type PromoSettings, type PromoType, type PublicBanner, type PublicPromo, type Template,
} from '@shared/promotions';
import type { Category, Paginated, Product, Vendor } from '@shared/types';

type Errors = Record<string, string[]>;

// ── Images ──────────────────────────────────────────────
/** Shrinks large pictures to at most 1920 px and re-encodes them as WebP. Keeps the original when that is already smaller. */
async function optimize(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale)); canvas.height = Math.max(1, Math.round(bmp.height * scale));
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.85));
    if (!blob || blob.type !== 'image/webp' || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.webp', { type: 'image/webp' });
  } catch {
    throw new Error('This file could not be read as an image.');
  }
}
export function ImagePick({ label, value, onChange, hint, contain }: { label: string; value: string; onChange: (id: string) => void; hint?: string; contain?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pick = async (f?: File) => {
    if (!f) return;
    setError('');
    if (!PROMO_IMAGE_TYPES.includes(f.type)) return setError('Choose a PNG, JPEG or WEBP image.');
    setBusy(true);
    try {
      const small = await optimize(f);
      if (small.size > PROMO_IMAGE_MAX_BYTES) throw new Error('This image is too large even after compression. Choose one under 5 MB.');
      onChange((await uploadFile(small, 'PUBLIC')).id);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); if (ref.current) ref.current.value = ''; }
  };
  return (
    <div>
      <span className="label">{label}</span>
      <div className="relative h-32 overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50">
        {value ? <img src={`/api/files/${value}`} alt={`${label} preview`} className={cx('h-full w-full', contain ? 'object-contain p-2' : 'object-cover')} /> : <button type="button" onClick={() => ref.current?.click()} className="flex h-full w-full flex-col items-center justify-center gap-1 text-xs text-slate-600 hover:bg-slate-100"><ImagePlus className="h-5 w-5" />Choose image</button>}
        {busy && <div className="absolute inset-0 grid place-items-center bg-white/80"><Spinner label="Uploading…" /></div>}
      </div>
      <input ref={ref} type="file" accept={PROMO_IMAGE_TYPES.join(',')} aria-label={label} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {value && <div className="mt-1 flex gap-1"><Button type="button" size="sm" variant="secondary" onClick={() => ref.current?.click()}>Replace</Button><Button type="button" size="sm" variant="ghost" onClick={() => onChange('')}>Remove</Button></div>}
      <p className={cx('mt-1 text-xs', error ? 'text-rose-600' : 'text-slate-500')}>{error || hint || 'PNG, JPEG or WEBP. Large images are compressed.'}</p>
    </div>
  );
}

// ── Small inputs ────────────────────────────────────────
export function ColorInput({ label, value, onChange, optional }: { label: string; value: string; onChange: (v: string) => void; optional?: boolean }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = (v: string) => { setText(v); if (/^#[0-9a-f]{6}$/i.test(v) || (optional && !v)) onChange(v); };
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${label} picker`} value={value || '#ffffff'} onChange={(e) => commit(e.target.value)} className="h-9 w-12 shrink-0 cursor-pointer rounded border border-slate-300 bg-white p-1" />
        <Input aria-label={label} value={text} placeholder={optional ? 'None' : '#173B65'} maxLength={7} onChange={(e) => commit(e.target.value)} onBlur={() => setText(value)} />
        {optional && value && <button type="button" aria-label={`Clear ${label}`} onClick={() => commit('')} className="rounded p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>}
      </div>
    </div>
  );
}
const words = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
export const OptionSelect = <T extends string>({ label, value, options, onChange, names }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void; names?: Partial<Record<T, string>> }) => (
  <Field label={label}><Select value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map((o) => <option key={o} value={o}>{names?.[o] ?? words(o)}</option>)}</Select></Field>
);
export function LinkInput({ label, value, onChange, error }: { label: string; value: string; onChange: (v: string) => void; error?: string[] }) {
  return <Field label={label} error={error ?? (value && !isSafePromoLink(value) ? 'Use an https:// address or a page path starting with /' : undefined)} hint="A page such as /shop?category=c_electronics, or an https:// address"><Input value={value} maxLength={500} onChange={(e) => onChange(e.target.value.trim())} /></Field>;
}
export function DesignEditor({ value, onChange, buttonOnly }: { value: Design; onChange: (d: Design) => void; buttonOnly?: boolean }) {
  const set = (p: Partial<Design>) => onChange({ ...value, ...p });
  const text = <Field label="Button text" hint="Empty = the whole banner is the link"><Input value={value.buttonText} maxLength={40} onChange={(e) => set({ buttonText: e.target.value })} /></Field>;
  if (buttonOnly) return text;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {text}
      <OptionSelect label="Button style" value={value.buttonStyle} options={BUTTON_STYLES} onChange={(buttonStyle) => set({ buttonStyle })} />
      <ColorInput label="Background colour" value={value.background} onChange={(background) => set({ background })} />
      <OptionSelect label="Text alignment" value={value.textAlign} options={ALIGNS} onChange={(textAlign) => set({ textAlign })} />
      <OptionSelect label="Image position" value={value.imagePosition} options={IMAGE_POSITIONS} onChange={(imagePosition) => set({ imagePosition })} names={{ BACKGROUND: 'Behind the text', TOP: 'Above the text', LEFT: 'Left of the text', RIGHT: 'Right of the text' }} />
      <OptionSelect label="Keep in view when cropped" value={value.focal} options={FOCALS} onChange={(focal) => set({ focal })} />
    </div>
  );
}

// ── Pickers for existing products and sellers ───────────
type Picked = { id: string; name: string; sub?: string };
/** Chooses existing records by search; the order chosen is the order shown. */
export function RecordPicker({ kind, value, onChange, max = 24, label, error }: { kind: 'products' | 'suppliers'; value: string[]; onChange: (ids: string[]) => void; max?: number; label: string; error?: string[] }) {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const isProduct = kind === 'products';
  const found = useApi<Paginated<Product & { vendorName?: string }> | Vendor[]>(isProduct ? `/products${qs({ q: term, pageSize: 8 })}` : `/vendors/directory${qs({ q: term })}`);
  const chosen = useApi<Paginated<Product & { vendorName?: string }> | Vendor[]>(value.length ? (isProduct ? `/products?ids=${[...value].sort().join(',')}&pageSize=50` : '/vendors/directory') : null);
  const list = (d: typeof found.data): Picked[] => (!d ? [] : Array.isArray(d) ? d.map((v) => ({ id: v.id, name: v.businessName, sub: v.district })) : d.items.map((p) => ({ id: p.id, name: p.name, sub: p.vendorName })));
  const names = new Map([...list(chosen.data), ...list(found.data)].map((x) => [x.id, x]));
  const move = (i: number, d: number) => { const a = [...value]; [a[i], a[i + d]] = [a[i + d], a[i]]; onChange(a); };
  const options = list(found.data).filter((x) => !value.includes(x.id)).slice(0, 8);
  return (
    <div>
      <span className="label">{label}</span>
      {value.length > 0 && (
        <ol className="mb-2 space-y-1">{value.map((id, i) => (
          <li key={id} className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm">
            <span className="min-w-0 flex-1 truncate">{names.get(id)?.name ?? (chosen.loading ? 'Loading…' : 'No longer available: remove it')}</span>
            {max > 1 && <><button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button><button type="button" aria-label="Move down" disabled={i === value.length - 1} onClick={() => move(i, 1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button></>}
            <button type="button" aria-label="Remove" onClick={() => onChange(value.filter((x) => x !== id))} className="rounded p-1 hover:bg-slate-100"><X className="h-3.5 w-3.5" /></button>
          </li>
        ))}</ol>
      )}
      {value.length < max && (
        <>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${isProduct ? 'products' : 'verified suppliers'}`} aria-label={`Search ${kind}`} />
          <ul className="mt-1 max-h-48 divide-y overflow-y-auto rounded-lg border border-slate-200 bg-white">{options.map((x) => <li key={x.id}><button type="button" onClick={() => onChange([...value, x.id])} className="block w-full px-3 py-1.5 text-left text-sm hover:bg-slate-50">{x.name}{x.sub && <span className="ml-1 text-xs text-slate-500">· {x.sub}</span>}</button></li>)}{!options.length && <li className="px-3 py-2 text-xs text-slate-500">{found.loading ? 'Searching…' : 'Nothing found'}</li>}</ul>
        </>
      )}
      {error && <p className="mt-1 text-xs text-rose-600">{error[0]}</p>}
    </div>
  );
}

// ── Full-size preview ───────────────────────────────────
export type PreviewPayload = { kind: 'home'; sections: HomeSection[] } | { kind: 'banner'; banner: PublicBanner } | { kind: 'promo'; promo: PublicPromo; placement: Placement; template: Template };
export const PREVIEW_KEY = 'by_preview';
/** Opens the real page in a frame of the chosen width, so phone and desktop layouts are exactly what visitors get. */
export function PreviewDialog({ payload, onClose }: { payload: PreviewPayload | null; onClose: () => void }) {
  const [phone, setPhone] = useState(false);
  const [ready, setReady] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => { if (payload) { sessionStorage.setItem(PREVIEW_KEY, JSON.stringify(payload)); setReady((n) => n + 1); } else setReady(0); }, [payload]);
  useEffect(() => { const w = box.current?.clientWidth; if (w) setScale(phone ? 1 : Math.min(1, w / 1280)); }, [phone, ready]);
  const width = phone ? 390 : 1280;
  return (
    <Modal open={Boolean(payload)} onClose={onClose} title="Preview (not published)" wide footer={<Button onClick={onClose}>Close preview</Button>}>
      <div className="mb-3 flex gap-2"><Button size="sm" variant={phone ? 'secondary' : 'primary'} onClick={() => setPhone(false)}><Monitor className="h-4 w-4" />Desktop</Button><Button size="sm" variant={phone ? 'primary' : 'secondary'} onClick={() => setPhone(true)}><Smartphone className="h-4 w-4" />Phone</Button></div>
      <div ref={box} className="h-[52vh] overflow-hidden rounded-lg border border-slate-300 bg-slate-100">
        {ready > 0 && <iframe key={ready} title="Preview" src="/preview" style={{ width, maxWidth: phone ? '100%' : undefined, height: `${100 / scale}%`, transform: `scale(${scale})`, transformOrigin: 'top left', marginInline: phone ? 'auto' : undefined }} className="block border-0 bg-white" />}
      </div>
    </Modal>
  );
}

// ── The advertisement form ──────────────────────────────
export type PromoDraft = Omit<PromoInput, 'startAt' | 'endAt'> & { startAt: string; endAt: string };
export const emptyPromo = (type: PromoType = 'BANNER'): PromoDraft => {
  const start = new Date(); start.setSeconds(0, 0);
  return {
    type, advertiserName: '', title: '', description: '', logoFileId: '', imageFileId: '', mobileImageFileId: '', linkUrl: '', contactName: '', contactPhone: '', contactEmail: '', companyLocation: '', companyCategory: '',
    vendorId: '', productId: '', placements: [], categoryIds: [], startAt: start.toISOString(), endAt: new Date(start.getTime() + 30 * 86_400_000).toISOString(), budget: null, priority: 10, design: DEFAULT_DESIGN,
  };
};
/** Company advertisements show the company name as their title unless another one is typed. */
export const toPayload = (d: PromoDraft) => ({ ...d, title: d.title || (d.type === 'COMPANY' ? d.advertiserName : d.title) });

/** Builds what visitors would see from the unsaved form. Null until the product or supplier is chosen. */
export function usePromoPreview(d: PromoDraft, label: string): PublicPromo | null {
  const product = useApi<Paginated<Product & { vendorName?: string }>>(d.type === 'PRODUCT' && d.productId ? `/products?ids=${d.productId}` : null);
  const vendors = useApi<Vendor[]>(d.type === 'SUPPLIER' && d.vendorId ? '/vendors/directory' : null);
  const cats = useApi<Category[]>(d.type === 'SUPPLIER' ? '/categories' : null);
  const img = (id: string) => (id ? `/api/files/${id}` : '');
  const base: PublicPromo = { id: 'preview', type: d.type, label, advertiserName: d.advertiserName || 'Company name', title: d.title || 'Your title', description: d.description, logoUrl: img(d.logoFileId), imageUrl: img(d.imageFileId), mobileImageUrl: img(d.mobileImageFileId), linkUrl: isSafePromoLink(d.linkUrl) ? d.linkUrl : '/', design: d.design };
  if (d.type === 'PRODUCT') { const p = product.data?.items.find((x) => x.id === d.productId); return p ? { ...base, product: p, linkUrl: `/product/${p.slug}` } : null; }
  if (d.type === 'SUPPLIER') {
    const v = vendors.data?.find((x) => x.id === d.vendorId);
    return v ? { ...base, advertiserName: v.businessName, linkUrl: `/store/${v.slug}`, supplier: { id: v.id, name: v.businessName, slug: v.slug, location: [v.district, v.province].filter(Boolean).join(', '), category: cats.data?.find((c) => v.categories.includes(c.id))?.name ?? '', description: v.description ?? '', verified: v.status === 'VERIFIED', rating: v.rating, logoUrl: '' } } : null;
  }
  return d.type === 'COMPANY' ? { ...base, supplier: { id: '', name: base.advertiserName, slug: '', location: d.companyLocation, category: d.companyCategory, description: d.description, verified: false, rating: 0, logoUrl: base.logoUrl } } : base;
}
export const PromoPreview = ({ p, placement, template }: { p: PublicPromo; placement: Placement; template: Template }) => (
  <PreviewFrame><div className="p-3">{p.product ? <div className="max-w-56"><SponsoredProductCard p={p} /></div> : p.supplier && placement === 'HOME_SUPPLIERS' ? <div className="max-w-xs"><SupplierCard v={p.supplier} promo={p} /></div> : p.type === 'SUPPLIER' ? <PromoGroup items={[{ ...p, type: 'COMPANY' }]} placement={placement} template={template} /> : <PromoGroup items={[p]} placement={placement} template={template} />}</div></PreviewFrame>
);

export function PromoForm({ value: d, onChange, errors, mode, placements, settings, products, footer }: {
  value: PromoDraft; /** Merge into the latest state: an upload can finish after other fields were changed. */ onChange: (p: Partial<PromoDraft>) => void; errors: Errors; mode: 'ADMIN' | 'SELLER'; placements: PlacementConfig[]; settings: PromoSettings;
  /** Sellers choose from their own published products. */ products?: { id: string; name: string }[]; footer: ReactNode;
}) {
  const admin = mode === 'ADMIN';
  const set = onChange;
  const cats = useApi<Category[]>('/categories');
  const preview = usePromoPreview(d, settings.label);
  const [full, setFull] = useState<PreviewPayload | null>(null);
  const [showAs, setShowAs] = useState<Placement | ''>('');
  const open = placements.filter((p) => PLACEMENT_INFO[p.id].types.includes(d.type));
  const conf = open.find((p) => p.id === showAs && d.placements.includes(p.id)) ?? open.find((p) => d.placements.includes(p.id)) ?? open[0];
  const days = d.startAt && d.endAt ? daysBetween(d.startAt, d.endAt) : 0;
  const cost = days * placements.filter((p) => d.placements.includes(p.id)).reduce((t, p) => t + p.dailyRate, 0);
  const setType = (type: PromoType) => set({ type, placements: d.placements.filter((p) => PLACEMENT_INFO[p].types.includes(type)) });
  const own = d.type === 'BANNER' || d.type === 'COMPANY';
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="space-y-6">
        <Card title="What is advertised">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Advertisement type" error={errors.type}><Select value={d.type} onChange={(e) => setType(e.target.value as PromoType)}>{(['BANNER', 'COMPANY', 'SUPPLIER', 'PRODUCT'] as const).filter((t) => admin || t !== 'COMPANY').map((t) => <option key={t} value={t}>{t === 'SUPPLIER' && !admin ? 'Sponsored supplier (your business)' : PROMO_TYPE_LABELS[t]}</option>)}</Select></Field>
            {admin && own && <Field label="Advertiser / company name" error={errors.advertiserName}><Input value={d.advertiserName} maxLength={120} onChange={(e) => set({ advertiserName: e.target.value })} /></Field>}
            {d.type === 'PRODUCT' && (products
              ? <Field label="Product to promote" error={errors.productId} hint="Only your approved, published products"><Select value={d.productId} onChange={(e) => set({ productId: e.target.value })}><option value="">Choose a product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
              : <RecordPicker kind="products" label="Product to promote" max={1} value={d.productId ? [d.productId] : []} onChange={(x) => set({ productId: x[0] ?? '' })} error={errors.productId} />)}
            {d.type === 'SUPPLIER' && admin && <RecordPicker kind="suppliers" label="Supplier to promote" max={1} value={d.vendorId ? [d.vendorId] : []} onChange={(x) => set({ vendorId: x[0] ?? '' })} error={errors.vendorId} />}
            <Field label={d.type === 'BANNER' ? 'Title' : 'Title (optional)'} error={errors.title} hint={d.type === 'BANNER' ? undefined : 'Used in lists and reports'}><Input value={d.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} /></Field>
            {own && <LinkInput label="Destination" value={d.linkUrl} onChange={(linkUrl) => set({ linkUrl })} error={errors.linkUrl} />}
            {d.type === 'COMPANY' && <><Field label="Location"><Input value={d.companyLocation} maxLength={80} onChange={(e) => set({ companyLocation: e.target.value })} /></Field><Field label="Business category"><Input value={d.companyCategory} maxLength={80} onChange={(e) => set({ companyCategory: e.target.value })} /></Field></>}
          </div>
          {d.type !== 'PRODUCT' && <Field label="Short description" className="mt-4" error={errors.description}><Textarea rows={2} value={d.description} maxLength={300} onChange={(e) => set({ description: e.target.value })} /></Field>}
        </Card>
        <Card title="Images and design">
          <div className="grid gap-4 sm:grid-cols-3">
            {d.type !== 'PRODUCT' && <ImagePick label="Company logo" contain value={d.logoFileId} onChange={(logoFileId) => set({ logoFileId })} />}
            {(d.type === 'BANNER' || d.type === 'PRODUCT') && <ImagePick label={d.type === 'PRODUCT' ? 'Own image (optional)' : 'Banner image'} value={d.imageFileId} onChange={(imageFileId) => set({ imageFileId })} hint={d.type === 'PRODUCT' ? 'Empty = the product picture' : 'About 1920 × 700 px for wide places'} />}
            {d.type === 'BANNER' && <ImagePick label="Phone image (optional)" value={d.mobileImageFileId} onChange={(mobileImageFileId) => set({ mobileImageFileId })} hint="About 800 × 800 px" />}
          </div>
          {own && <div className="mt-4"><DesignEditor value={d.design} onChange={(design) => set({ design })} buttonOnly={d.type === 'COMPANY'} /></div>}
        </Card>
        <Card title="Where it is shown">
          {errors.placements && <p className="mb-2 text-sm text-rose-600">{errors.placements[0]}</p>}
          <div className="grid gap-2 sm:grid-cols-2">{open.map((p) => (
            <label key={p.id} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2.5 text-sm">
              <input type="checkbox" className="mt-0.5" checked={d.placements.includes(p.id)} onChange={(e) => set({ placements: e.target.checked ? [...d.placements, p.id] : d.placements.filter((x) => x !== p.id) })} />
              <span>{PLACEMENT_INFO[p.id].label}<span className="block text-xs text-slate-500">{p.enabled ? `Up to ${p.maxAds} at a time` : 'Switched off in Advertising Settings'}{settings.paymentRequired && p.dailyRate > 0 && ` · ${money(p.dailyRate)} / day`}</span></span>
            </label>
          ))}{!open.length && <p className="text-sm text-slate-500">No placement is open for this type.</p>}</div>
          {d.placements.includes('SHOP_CATEGORY') && <div className="mt-4"><span className="label">Category pages (none = all)</span><div className="flex flex-wrap gap-2">{cats.data?.filter((c) => !c.parentId && c.active !== false).map((c) => <label key={c.id} className="flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1 text-xs"><input type="checkbox" checked={d.categoryIds.includes(c.id)} onChange={(e) => set({ categoryIds: e.target.checked ? [...d.categoryIds, c.id] : d.categoryIds.filter((x) => x !== c.id) })} />{c.name}</label>)}</div></div>}
        </Card>
        <Card title="Schedule and contact">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts" error={errors.startAt}><Input type="datetime-local" value={toLocalInput(d.startAt)} onChange={(e) => set({ startAt: fromLocalInput(e.target.value) })} /></Field>
            <Field label="Expires" error={errors.endAt} hint={days ? `${days} day${days === 1 ? '' : 's'}${admin ? '' : ` · at most ${settings.maxDays}`}` : undefined}><Input type="datetime-local" value={toLocalInput(d.endAt)} onChange={(e) => set({ endAt: fromLocalInput(e.target.value) })} /></Field>
            <div className="flex flex-wrap gap-2 sm:col-span-2">{[7, 14, 30, 60, 90].filter((n) => admin || n <= settings.maxDays).map((n) => <Button key={n} type="button" size="sm" variant="secondary" disabled={!d.startAt} onClick={() => set({ endAt: new Date(Date.parse(d.startAt) + n * 86_400_000).toISOString() })}>{n} days</Button>)}</div>
            <Field label="Contact person"><Input value={d.contactName} maxLength={80} onChange={(e) => set({ contactName: e.target.value })} /></Field>
            <Field label="Contact phone"><Input value={d.contactPhone} maxLength={40} onChange={(e) => set({ contactPhone: e.target.value })} /></Field>
            <Field label="Contact email" error={errors.contactEmail}><Input type="email" value={d.contactEmail} onChange={(e) => set({ contactEmail: e.target.value.trim() })} /></Field>
            <Field label="Campaign budget in NPR (optional)" error={errors.budget} hint="For your records. It does not stop the campaign."><NumberInput value={d.budget ?? NaN} emptyValue={NaN} onValueChange={(n) => set({ budget: Number.isFinite(n) ? n : null })} /></Field>
            {admin && <Field label="Priority (1–100)" error={errors.priority} hint="Higher shows first"><NumberInput value={d.priority} onValueChange={(priority) => set({ priority })} /></Field>}
          </div>
          <p className="mt-3 text-xs text-slate-500">Contact details and budget are only visible to administrators{admin ? ' and the advertiser' : ''}.</p>
          {!admin && settings.paymentRequired && <div className="mt-4"><Notice tone="amber">Campaign cost: <b>{money(cost)}</b>{days > 0 && ` for ${days} days`}. {settings.paymentInstructions} Your advertisement is approved after the payment is received and recorded by our staff.</Notice></div>}
        </Card>
        {footer}
      </div>
      <div className="space-y-3 xl:sticky xl:top-32">
        <Card title="Preview" actions={preview && conf && <Button size="sm" variant="secondary" onClick={() => setFull({ kind: 'promo', promo: preview, placement: conf.id, template: conf.template })}>Full size</Button>}>
          {d.placements.length > 1 && <Select aria-label="Preview placement" className="mb-3" value={conf?.id} onChange={(e) => setShowAs(e.target.value as Placement)}>{PLACEMENTS.filter((p) => d.placements.includes(p)).map((p) => <option key={p} value={p}>{PLACEMENT_INFO[p].label}</option>)}</Select>}
          {preview && conf ? <PromoPreview p={preview} placement={conf.id} template={conf.template === 'HERO_FULL' ? 'HALF_CARDS' : conf.template} /> : <p className="text-sm text-slate-500">Choose a {d.type === 'PRODUCT' ? 'product' : 'supplier'} to see the preview.</p>}
          <p className="mt-2 text-xs text-slate-500">{days > 0 && `${date(d.startAt)} – ${date(d.endAt)}`}</p>
        </Card>
      </div>
      <PreviewDialog payload={full} onClose={() => setFull(null)} />
    </div>
  );
}
