import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, ImagePlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api, qs, uploadFile } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { money } from '../../lib/format';
import { Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, PageHeader, Pagination, Select, Spinner, StatusBadge, Tabs, Textarea, useConfirm, useToast } from '../../components/ui';
import { FeeNotice } from '../../components/fees';
import { useAuth } from '../../lib/auth';
import type { Brand, Category, Paginated, Product, Vendor } from '@shared/types';

const blank = { name: '', sku: '', description: '', brandId: '', manufacturer: '', model: '', images: [] as string[], priceTiers: [] as { minQty: number; unitPrice: number }[], minOrderQty: 1, categoryId: '', unit: 'pcs', price: 0, discountPercent: 0, taxPercent: 13, stock: 0, weightKg: 0, warranty: '', returnPolicy: '', shippingInfo: '', status: 'ACTIVE', featured: false, specifications: [] as { key: string; value: string }[] };

export function ProductEditor({ product, open, onClose, onSaved }: { product: Product | null; open: boolean; onClose: () => void; onSaved: () => void }) {
  const cats = useApi<Category[]>('/categories');
  const brands = useApi<Brand[]>('/brands');
  const [f, setF] = useState(blank);
  const [specText, setSpecText] = useState('');
  const act = useAction();
  const toast = useToast();
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const key = product?.id ?? 'new';
  if (open && loadedFor !== key) {
    setLoadedFor(key);
    setF(product ? { ...blank, ...product, brandId: product.brandId ?? '', manufacturer: product.manufacturer ?? '', model: product.model ?? '', images: product.images ?? [], priceTiers: product.priceTiers ?? [], minOrderQty: product.minOrderQty ?? 1, status: ['INACTIVE'].includes(product.status) ? 'INACTIVE' : 'ACTIVE', warranty: product.warranty ?? '', returnPolicy: product.returnPolicy ?? '', shippingInfo: product.shippingInfo ?? '', featured: Boolean(product.featured) } : blank);
    setSpecText(product ? product.specifications.map((s) => `${s.key}: ${s.value}`).join('\n') : '');
  }
  const fe = act.fieldErrors;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: ['price', 'discountPercent', 'taxPercent', 'stock', 'minOrderQty', 'weightKg'].includes(k) ? Number(e.target.value) : e.target.value });
  return (
    <Modal open={open} onClose={() => { setLoadedFor(null); onClose(); }} wide title={product ? `Edit ${product.name}` : 'Add product'} footer={<><Button variant="secondary" onClick={() => { setLoadedFor(null); onClose(); }}>Cancel</Button><Button busy={act.busy} onClick={async () => {
      const body = { ...f, brandId: f.brandId || undefined, model: f.model || undefined, manufacturer: f.manufacturer || undefined, priceTiers: f.priceTiers.filter((t) => t.minQty > 1 && t.unitPrice > 0), specifications: specText.split('\n').map((l) => l.split(':')).filter((p) => p[0]?.trim()).map(([k, ...v]) => ({ key: k.trim(), value: v.join(':').trim() })) };
      const ok = await act.run(() => (product ? api.put(`/products/${product.id}`, body) : api.post('/products', body)));
      if (ok) { toast((ok as Product).status === 'PENDING_REVIEW' ? 'Saved. The listing is waiting for admin approval.' : 'Product saved'); setLoadedFor(null); onSaved(); }
    }}>Save product</Button></>}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Product name" error={fe.name} className="md:col-span-2"><Input value={f.name} onChange={set('name')} /></Field>
        <Field label="SKU" error={fe.sku}><Input value={f.sku} onChange={set('sku')} /></Field>
        <Field label="Category" error={fe.categoryId}><Select value={f.categoryId} onChange={set('categoryId')}><option value="">Choose…</option>{cats.data?.filter((c) => c.active !== false || c.id === f.categoryId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Brand"><Select value={f.brandId} onChange={set('brandId')}><option value="">—</option>{brands.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
        <Field label="Manufacturer"><Input value={f.manufacturer} onChange={set('manufacturer')} /></Field>
        <Field label="Model"><Input value={f.model} onChange={set('model')} /></Field>
        <Field label="Minimum order quantity" error={fe.minOrderQty}><Input type="number" min={1} value={f.minOrderQty} onChange={set('minOrderQty')} /></Field>
        <Field label="Price (NPR, excl. VAT)" error={fe.price}><Input type="number" min={0} value={f.price} onChange={set('price')} /></Field>
        <Field label="Discount %"><Input type="number" min={0} max={90} value={f.discountPercent} onChange={set('discountPercent')} /></Field>
        <Field label="VAT %"><Input type="number" min={0} max={50} value={f.taxPercent} onChange={set('taxPercent')} /></Field>
        <Field label="Stock quantity" error={fe.stock}><Input type="number" min={0} value={f.stock} onChange={set('stock')} /></Field>
        <Field label="Unit"><Input value={f.unit} onChange={set('unit')} /></Field>
        <Field label="Shipping weight (kg)" hint="Per unit, used for courier rates"><Input type="number" min={0} step="0.1" value={f.weightKg} onChange={set('weightKg')} /></Field>
        <Field label="Visibility" hint={product?.status === 'PENDING_REVIEW' ? 'Waiting for admin approval' : product?.status === 'REJECTED' ? `Rejected: ${product.reviewNote ?? ''}` : 'New and materially changed listings are reviewed before they go live.'}><Select value={f.status} onChange={set('status')}><option value="ACTIVE">Published</option><option value="INACTIVE">Unpublished (hidden)</option></Select></Field>
        <div className="md:col-span-2">
          <span className="label">Bulk / wholesale pricing (optional)</span>
          <div className="space-y-2">
            {f.priceTiers.map((tier, i) => (
              <div key={i} className="flex items-center gap-2 text-sm">
                <span className="text-slate-500">From</span><Input type="number" min={2} value={tier.minQty} onChange={(e) => setF({ ...f, priceTiers: f.priceTiers.map((x, j) => (j === i ? { ...x, minQty: Number(e.target.value) } : x)) })} className="w-24" aria-label="Minimum quantity" />
                <span className="text-slate-500">{f.unit} at NPR</span><Input type="number" min={0} value={tier.unitPrice} onChange={(e) => setF({ ...f, priceTiers: f.priceTiers.map((x, j) => (j === i ? { ...x, unitPrice: Number(e.target.value) } : x)) })} className="w-32" aria-label="Unit price" />
                <span className="text-slate-500">each</span>
                <Button variant="ghost" size="sm" aria-label="Remove tier" onClick={() => setF({ ...f, priceTiers: f.priceTiers.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            {f.priceTiers.length < 5 && <Button size="sm" variant="secondary" onClick={() => setF({ ...f, priceTiers: [...f.priceTiers, { minQty: (f.priceTiers.at(-1)?.minQty ?? 1) * 5 || 10, unitPrice: Math.round((f.priceTiers.at(-1)?.unitPrice ?? f.price) * 0.95) }] })}><Plus className="h-3 w-3" />Add price tier</Button>}
            {(fe.priceTiers ?? []).length > 0 && <p className="text-xs text-rose-600">{fe.priceTiers![0]}</p>}
          </div>
        </div>
        <div className="md:col-span-2">
          <span className="label">Images (up to 10, shown in the product gallery)</span>
          <div className="flex flex-wrap gap-2">
            {f.images.map((src) => <div key={src} className="relative h-20 w-20 overflow-hidden rounded-lg border"><img src={src} alt="" className="h-full w-full object-cover" /><button aria-label="Remove image" className="absolute top-0.5 right-0.5 rounded-full bg-white/90 p-0.5" onClick={() => setF({ ...f, images: f.images.filter((x) => x !== src) })}><X className="h-3 w-3" /></button></div>)}
            {f.images.length < 10 && <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-lg border-2 border-dashed border-slate-300 text-slate-400 hover:border-brand-500"><ImagePlus className="h-5 w-5" /><input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const up = await act.run(() => uploadFile(file, 'PUBLIC')); if (up) setF((x) => ({ ...x, images: [...x.images, `/api/files/${up.id}`] })); e.target.value = ''; }} /></label>}
          </div>
        </div>
        <Field label="Description" className="md:col-span-2"><Textarea value={f.description} onChange={set('description')} /></Field>
        <Field label="Specifications" hint="One per line, e.g. RAM: 16GB" className="md:col-span-2"><Textarea value={specText} onChange={(e) => setSpecText(e.target.value)} /></Field>
        <Field label="Warranty"><Input value={f.warranty} onChange={set('warranty')} /></Field>
        <Field label="Return policy"><Input value={f.returnPolicy} onChange={set('returnPolicy')} /></Field>
        <Field label="Shipping information" className="md:col-span-2"><Input value={f.shippingInfo} onChange={set('shippingInfo')} /></Field>
      </div>
      {!product && <div className="mt-4"><FeeNotice kind="listing" /></div>}
      <ErrorBox message={act.error} />
    </Modal>
  );
}

export function ProductsTable({ mine, adding }: { mine: boolean; adding?: boolean }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const { can } = useAuth();
  const nav = useNavigate();
  const approver = !mine && can('product:approve');
  const [review, setReview] = useState<'PENDING_REVIEW' | 'ALL' | 'PUBLIC'>(approver ? 'PENDING_REVIEW' : 'PUBLIC');
  const { data, loading, error, reload } = useApi<Paginated<Product & { vendorName?: string }>>(`/products${qs({ mine: mine ? 1 : undefined, review: approver && review !== 'PUBLIC' ? review : undefined, page, q, pageSize: 15, sort: 'newest' })}`);
  const [edit, setEdit] = useState<Product | null | 'new'>(adding ? 'new' : null);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  return (
    <Card actions={mine && <Button onClick={() => setEdit('new')}><Plus className="h-4 w-4" />Add product</Button>} title={mine ? 'Catalog' : 'Products'}>
      {approver && <Tabs value={review} onChange={(v) => { setReview(v); setPage(1); }} tabs={[{ id: 'PENDING_REVIEW', label: 'Awaiting approval' }, { id: 'PUBLIC', label: 'Live in shop' }, { id: 'ALL', label: 'All listings' }]} />}
      <Input placeholder="Search products" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="mb-4 max-w-xs" aria-label="Search products" />
      <ErrorBox message={error ?? act.error} onRetry={reload} />
      {loading ? <Spinner /> : !data?.items.length ? <Empty title="No products yet">Add your first product to start selling.</Empty> : (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>Product</th><th>SKU</th>{!mine && <th>Vendor</th>}<th className="text-right">Price</th><th>Stock</th><th>Sold</th><th>Status</th><th /></tr></thead>
            <tbody>{data.items.map((p) => (
              <tr key={p.id}>
                <td><Link to={`/product/${p.slug}`} className="font-medium text-navy-900 hover:text-brand-700">{p.name}</Link></td>
                <td className="text-xs">{p.sku}</td>
                {!mine && <td className="text-xs">{p.vendorName}</td>}
                <td className="text-right">{money(p.price)}{p.discountPercent > 0 && <div className="text-xs text-emerald-700">-{p.discountPercent}%</div>}</td>
                <td><Input type="number" min={0} defaultValue={p.stock} className={`w-20 min-w-20 ${p.stock < 5 ? 'border-amber-400' : ''}`} aria-label={`Stock for ${p.name}`} onBlur={async (e) => { const stock = Number(e.target.value); if (stock !== p.stock) { const ok = await act.run(() => api.patch(`/products/${p.id}/stock`, { stock })); if (ok) { toast('Stock updated'); reload(); } } }} /></td>
                <td>{p.soldCount}</td>
                <td><StatusBadge status={p.status} />{p.status === 'REJECTED' && p.reviewNote && <p className="max-w-[180px] text-xs text-rose-600">{p.reviewNote}</p>}{Boolean(p.priceTiers?.length) && <p className="text-xs text-slate-500">{p.priceTiers!.length} bulk tier(s)</p>}</td>
                <td className="whitespace-nowrap">{approver && p.status === 'PENDING_REVIEW' && <><Button size="sm" variant="secondary" busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/products/${p.id}/review`, { decision: 'APPROVE' })); if (ok) { toast('Listing approved'); reload(); } }}><Check className="h-3.5 w-3.5" />Approve</Button><Button size="sm" variant="ghost" className="text-accent-600" onClick={async () => { const note = await confirm({ title: `Reject ${p.name}?`, body: 'Tell the seller what to fix. They can edit and resubmit.', reason: true, danger: true, confirmLabel: 'Reject' }); if (note) { const ok = await act.run(() => api.post(`/products/${p.id}/review`, { decision: 'REJECT', note })); if (ok) { toast('Listing rejected'); reload(); } } }}>Reject</Button></>}<Button size="sm" variant="ghost" aria-label="Edit" onClick={() => setEdit(p)}><Pencil className="h-4 w-4" /></Button><Button size="sm" variant="ghost" aria-label="Deactivate" onClick={async () => { if (await confirm({ title: `Hide ${p.name}?`, body: 'The product is hidden from the marketplace. Order history is kept.', danger: true, confirmLabel: 'Hide' })) { await act.run(() => api.delete(`/products/${p.id}`)); reload(); } }}><Trash2 className="h-4 w-4" /></Button></td>
              </tr>
            ))}</tbody>
          </table>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </div>
      )}
      <ProductEditor open={edit !== null} product={edit === 'new' ? null : edit} onClose={() => { setEdit(null); if (adding) nav('/vendor/products'); }} onSaved={() => { setEdit(null); if (adding) nav('/vendor/products'); else reload(); }} />
      {dialog}
    </Card>
  );
}

export default function VendorProducts({ adding }: { adding?: boolean }) {
  const me = useApi<{ vendor: Vendor | null }>('/vendors/me');
  return (
    <div>
      <PageHeader title="My products" subtitle="Manage listings, prices and stock. Edit stock inline — changes are logged." />
      {me.data?.vendor?.status !== 'VERIFIED' && !me.loading && <Notice tone="amber">Your seller account must be approved and active to list products.</Notice>}
      <div className="mt-4"><ProductsTable mine adding={adding} /></div>
    </div>
  );
}
