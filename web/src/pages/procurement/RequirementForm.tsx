import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Eye, Paperclip, Plus, Trash2 } from 'lucide-react';
import { api, uploadFile } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { fromLocalInput, money, toLocalInput } from '../../lib/format';
import { Button, Card, ErrorBox, Field, Input, KeyValue, Modal, Notice, NumberInput, PageHeader, Select, Textarea, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { VerifyBanner } from '../account/Account';
import { FeeNotice } from '../../components/fees';
import type { Category, EvaluationWeights, Organization, Requirement } from '@shared/types';

const inDays = (d: number, h = 17) => { const x = new Date(); x.setDate(x.getDate() + d); x.setHours(h, 0, 0, 0); return x.toISOString(); };
type ItemRow = { id?: string; name: string; specifications: string; quantity: number; unit: string; estimatedUnitPrice: number; preferredBrand?: string };
const blankItem = (): ItemRow => ({ name: '', specifications: '', quantity: 1, unit: 'pcs', estimatedUnitPrice: 0, preferredBrand: '' });
const DOCS = ['Company registration', 'PAN/VAT certificate', 'Tax clearance', 'Manufacturer authorization', 'Product brochure', 'Experience letters'];

export default function RequirementForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { user } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const cats = useApi<Category[]>('/categories');
  const org = useApi<{ organization: Organization | null }>('/orgs/me');
  const existing = useApi<{ requirement: Requirement }>(id ? `/requirements/${id}` : null);
  const directory = useApi<{ id: string; businessName: string; categories: string[] }[]>('/vendors/directory');
  const act = useAction();
  const [amendment, setAmendment] = useState('');
  const [params] = useSearchParams();
  const [multi, setMulti] = useState(false);
  const [preview, setPreview] = useState(false);
  const [f, setF] = useState({
    title: '', organizationId: '', departmentId: '', categoryId: params.get('category') ?? '', subcategoryId: '', items: [blankItem(), blankItem()] as ItemRow[], preferredBrand: '', alternativeBrandsAllowed: true, minimumSpecifications: '', description: '', specifications: [{ key: '', value: '' }], quantity: 1, unit: 'pcs', estimatedUnitPrice: 0,
    budgetType: 'ESTIMATED', deliveryLocation: '', deliveryDeadline: inDays(30), bidOpeningAt: inDays(7), bidDeadline: inDays(7), warrantyRequirement: '', requiredDocuments: [] as string[],
    specialConditions: '', attachments: [] as { fileId: string; fileName: string }[], method: 'RFQ', visibility: 'CATEGORY', invitedVendorIds: [] as string[], verifiedOnly: true, allowBidEdits: true, allowWithdrawal: true,
    auction: { startAt: inDays(5, 10), endAt: inDays(7), minDecrement: 1000 }, weights: { price: 40, technical: 30, warranty: 15, delivery: 10, experience: 5 } as EvaluationWeights, directReason: '',
  });

  useEffect(() => {
    const r = existing.data?.requirement;
    if (r?.items?.length) setMulti(true);
    if (r) setF((x) => ({ ...x, ...r, subcategoryId: r.subcategoryId ?? '', items: r.items?.length ? r.items.map((i) => ({ ...i, preferredBrand: i.preferredBrand ?? '' })) : x.items, preferredBrand: r.preferredBrand ?? '', alternativeBrandsAllowed: r.alternativeBrandsAllowed ?? true, minimumSpecifications: r.minimumSpecifications ?? '', organizationId: r.organizationId ?? '', departmentId: r.departmentId ?? '', warrantyRequirement: r.warrantyRequirement ?? '', specialConditions: r.specialConditions ?? '', directReason: r.directReason ?? '', auction: r.auction ?? x.auction, specifications: r.specifications.length ? r.specifications : x.specifications }));
  }, [existing.data]);
  useEffect(() => { if (!editing && org.data?.organization) setF((x) => ({ ...x, organizationId: org.data!.organization!.id })); }, [org.data, editing]);

  const status = existing.data?.requirement.status;
  const isPublished = Boolean(status && !['DRAFT', 'REJECTED'].includes(status));
  const weightTotal = useMemo(() => Object.values(f.weights).reduce((a, b) => a + Number(b), 0), [f.weights]);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const fe = act.fieldErrors;

  const save = async (andSubmit: boolean) => {
    const body = {
      ...f, subcategoryId: f.subcategoryId || undefined, preferredBrand: f.preferredBrand || undefined, minimumSpecifications: f.minimumSpecifications || undefined,
      items: multi ? f.items.map((i) => ({ ...i, preferredBrand: i.preferredBrand || undefined })) : undefined,
      quantity: multi ? f.items.reduce((s, i) => s + Number(i.quantity || 0), 0) || 1 : f.quantity,
      organizationId: f.organizationId || undefined, departmentId: f.departmentId || undefined, specifications: f.specifications.filter((s) => s.key.trim()),
      auction: f.method === 'REVERSE_AUCTION' ? f.auction : undefined, directReason: f.method === 'DIRECT' ? f.directReason : undefined, warrantyRequirement: f.warrantyRequirement || undefined, specialConditions: f.specialConditions || undefined,
      visibility: f.method === 'DIRECT' ? 'INVITED_ONLY' : f.visibility, amendmentSummary: isPublished ? amendment : undefined,
    };
    const r = await act.run(async () => {
      const saved = editing ? await api.put<Requirement>(`/requirements/${id}`, body) : await api.post<Requirement>('/requirements', body);
      if (andSubmit) await api.post(`/requirements/${saved.id}/submit`);
      return saved;
    });
    if (r) { toast(isPublished ? 'Amendment published and vendors notified' : andSubmit ? 'Requirement submitted' : 'Draft saved'); nav(`/procurement/requirements/${r.id}`); }
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (editing && existing.loading) return <Skeleton as="formPage" />;
  const vendorsForCat = (directory.data ?? []).filter((v) => !f.categoryId || v.categories.includes(f.categoryId) || (f.subcategoryId && v.categories.includes(f.subcategoryId)));
  const tops = (cats.data ?? []).filter((c) => !c.parentId);
  const subs = (cats.data ?? []).filter((c) => c.parentId && c.parentId === f.categoryId);
  const multiTotal = f.items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.estimatedUnitPrice || 0), 0);
  const setItem = (i: number, patch: Partial<ItemRow>) => set('items', f.items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const catName = (id: string) => cats.data?.find((c) => c.id === id)?.name ?? '—';

  return (
    <div className="max-w-5xl">
      <PageHeader title={isPublished ? `Amend ${existing.data?.requirement.reference}` : editing ? 'Edit requirement' : 'Post a purchase requirement'} subtitle="Describe what you need. Matched, verified vendors will be invited to submit confidential quotations." back={editing ? `/procurement/requirements/${id}` : '/procurement/requirements'} />
      <VerifyBanner />
      {isPublished && <Notice tone="amber">This requirement is published. Changes are recorded as a numbered amendment and every participating vendor is notified. Deadlines can only be extended.</Notice>}
      <ErrorBox message={act.error} />
      <div className="mt-4 space-y-6">
        <Card title="Requirement">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Title" error={fe.title} className="md:col-span-2"><Input value={f.title} disabled={isPublished} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Supply of 10 office laptops" /></Field>
            {org.data?.organization && (
              <>
                <Field label="Organization"><Select value={f.organizationId} disabled={isPublished} onChange={(e) => set('organizationId', e.target.value)}><option value="">Personal purchase</option><option value={org.data.organization.id}>{org.data.organization.name}</option></Select></Field>
                <Field label="Requesting department" error={fe.departmentId}><Select value={f.departmentId} disabled={isPublished || !f.organizationId} onChange={(e) => set('departmentId', e.target.value)}><option value="">—</option>{org.data.organization.departments.map((d) => <option key={d.id} value={d.id}>{d.name} (remaining {money(d.budget - d.spent)})</option>)}</Select></Field>
              </>
            )}
            <Field label="Category" error={fe.categoryId}><Select value={tops.some((c) => c.id === f.categoryId) ? f.categoryId : (cats.data?.find((c) => c.id === f.categoryId)?.parentId ?? f.categoryId)} disabled={isPublished} onChange={(e) => setF((x) => ({ ...x, categoryId: e.target.value, subcategoryId: '' }))}><option value="">Choose…</option>{tops.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Subcategory (optional)"><Select value={f.subcategoryId} disabled={isPublished || !subs.length} onChange={(e) => set('subcategoryId', e.target.value)}><option value="">{subs.length ? 'Any' : '—'}</option>{subs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Procurement method" hint={{ RFQ: 'Vendors submit quotations', SEALED_BID: 'Bids hidden from everyone until opening time', REVERSE_AUCTION: 'Vendors lower prices during a live window', RFP: 'Technical + financial proposals', DIRECT: 'Single invited vendor, with justification' }[f.method]}>
              <Select value={f.method} disabled={isPublished} onChange={(e) => set('method', e.target.value)}><option value="RFQ">Request for Quotation (RFQ)</option><option value="SEALED_BID">Sealed bidding</option><option value="REVERSE_AUCTION">Reverse auction</option><option value="RFP">Request for Proposal (RFP)</option><option value="DIRECT">Direct procurement</option></Select>
            </Field>
            <Field label="Description" error={fe.description} className="md:col-span-2"><Textarea value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
          </div>
        </Card>

        <Card title="Technical specifications" actions={<Button size="sm" variant="secondary" onClick={() => set('specifications', [...f.specifications, { key: '', value: '' }])}><Plus className="h-3 w-3" />Add row</Button>}>
          <div className="space-y-2">
            {f.specifications.map((s, i) => (
              <div key={i} className="flex gap-2">
                <Input placeholder="Parameter (e.g. RAM)" value={s.key} onChange={(e) => set('specifications', f.specifications.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} className="max-w-xs" aria-label="Specification parameter" />
                <Input placeholder="Requirement (e.g. 16 GB DDR4)" value={s.value} onChange={(e) => set('specifications', f.specifications.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} aria-label="Specification value" />
                <Button variant="ghost" aria-label="Remove row" onClick={() => set('specifications', f.specifications.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Items & brand preferences" actions={!isPublished && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} />Several different items</label>}>
          {multi ? (
            <div className="space-y-3">
              {f.items.map((it, i) => (
                <div key={i} className="grid gap-2 rounded-lg border border-slate-200 p-3 md:grid-cols-12">
                  <Field label={`Item ${i + 1}`} className="md:col-span-4"><Input value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} placeholder="e.g. Office chair" /></Field>
                  <Field label="Qty" className="md:col-span-2"><NumberInput aria-label={`Item ${i + 1} quantity`} value={it.quantity} onValueChange={(n) => setItem(i, { quantity: n })} /></Field>
                  <Field label="Unit" className="md:col-span-2"><Input value={it.unit} disabled={isPublished} onChange={(e) => setItem(i, { unit: e.target.value })} /></Field>
                  <Field label="Est. unit price" className="md:col-span-2"><NumberInput aria-label={`Item ${i + 1} estimated unit price`} decimals={2} value={it.estimatedUnitPrice} disabled={isPublished} onValueChange={(n) => setItem(i, { estimatedUnitPrice: n })} /></Field>
                  <div className="flex items-end md:col-span-2">{!isPublished && f.items.length > 1 && <Button variant="ghost" aria-label={`Remove item ${i + 1}`} onClick={() => set('items', f.items.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>}</div>
                  <Field label="Specifications" className="md:col-span-8"><Input value={it.specifications} onChange={(e) => setItem(i, { specifications: e.target.value })} /></Field>
                  <Field label="Preferred brand (optional)" className="md:col-span-4"><Input value={it.preferredBrand ?? ''} onChange={(e) => setItem(i, { preferredBrand: e.target.value })} /></Field>
                </div>
              ))}
              {!isPublished && <Button size="sm" variant="secondary" onClick={() => set('items', [...f.items, blankItem()])}><Plus className="h-3 w-3" />Add item</Button>}
              <p className="text-sm text-slate-600">Estimated total: <b>{money(multiTotal)}</b></p>
              {isPublished && <p className="text-xs text-slate-500">Items cannot be added or removed after publication; quantities and specifications can be amended.</p>}
            </div>
          ) : <p className="text-sm text-slate-500">Single item: set quantity and price below. Tick “Several different items” to request quotations for a list of items in one requirement.</p>}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Preferred brand (optional)"><Input value={f.preferredBrand} onChange={(e) => set('preferredBrand', e.target.value)} placeholder="e.g. Dell" /></Field>
            <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={f.alternativeBrandsAllowed} onChange={(e) => set('alternativeBrandsAllowed', e.target.checked)} />Equivalent alternative brands are acceptable</label>
            <Field label="Minimum acceptable specifications (optional)" className="md:col-span-2"><Textarea rows={2} value={f.minimumSpecifications} onChange={(e) => set('minimumSpecifications', e.target.value)} placeholder="Offers below this will be treated as non-compliant" /></Field>
          </div>
        </Card>

        <Card title="Quantity, budget & delivery">
          <div className="grid gap-4 md:grid-cols-3">
            {!multi && <>
              <Field label="Quantity" error={fe.quantity}><NumberInput value={f.quantity} onValueChange={(n) => set('quantity', n)} /></Field>
              <Field label="Unit of measurement"><Input value={f.unit} disabled={isPublished} onChange={(e) => set('unit', e.target.value)} /></Field>
              <Field label="Estimated unit price"><NumberInput decimals={2} value={f.estimatedUnitPrice} disabled={isPublished} onValueChange={(n) => set('estimatedUnitPrice', n)} placeholder="0" /></Field>
            </>}
            <Field label="Budget type"><Select value={f.budgetType} disabled={isPublished} onChange={(e) => set('budgetType', e.target.value)}><option value="ESTIMATED">Estimated (shown to vendors)</option><option value="FIXED">Fixed ceiling (shown)</option><option value="NOT_DISCLOSED">Not disclosed to vendors</option></Select></Field>
            <Field label="Estimated total budget"><Input value={money(multi ? multiTotal : f.quantity * f.estimatedUnitPrice)} disabled /></Field>
            <Field label="Delivery location" error={fe.deliveryLocation}><Input value={f.deliveryLocation} onChange={(e) => set('deliveryLocation', e.target.value)} placeholder="Municipality, district" /></Field>
            <Field label="Bid submission deadline" error={fe.bidDeadline}><Input type="datetime-local" value={toLocalInput(f.bidDeadline)} onChange={(e) => set('bidDeadline', fromLocalInput(e.target.value))} /></Field>
            <Field label="Bid opening date & time" error={fe.bidOpeningAt}><Input type="datetime-local" value={toLocalInput(f.bidOpeningAt)} onChange={(e) => set('bidOpeningAt', fromLocalInput(e.target.value))} /></Field>
            <Field label="Delivery deadline" error={fe.deliveryDeadline}><Input type="datetime-local" value={toLocalInput(f.deliveryDeadline)} onChange={(e) => set('deliveryDeadline', fromLocalInput(e.target.value))} /></Field>
            <Field label="Warranty requirement" className="md:col-span-3"><Input value={f.warrantyRequirement} onChange={(e) => set('warrantyRequirement', e.target.value)} placeholder="e.g. Minimum 24 months onsite" /></Field>
          </div>
          {f.method === 'REVERSE_AUCTION' && (
            <div className="mt-4 grid gap-4 rounded-lg bg-brand-50 p-4 md:grid-cols-3">
              <Field label="Auction starts" error={fe.auction}><Input type="datetime-local" disabled={isPublished} value={toLocalInput(f.auction.startAt)} onChange={(e) => set('auction', { ...f.auction, startAt: fromLocalInput(e.target.value) })} /></Field>
              <Field label="Auction ends (≤ bid deadline)"><Input type="datetime-local" disabled={isPublished} value={toLocalInput(f.auction.endAt)} onChange={(e) => set('auction', { ...f.auction, endAt: fromLocalInput(e.target.value) })} /></Field>
              <Field label="Minimum decrement (NPR)"><NumberInput decimals={2} disabled={isPublished} value={f.auction.minDecrement} onValueChange={(n) => set('auction', { ...f.auction, minDecrement: n })} /></Field>
            </div>
          )}
          {f.method === 'DIRECT' && <Field label="Justification for direct procurement" error={fe.directReason} className="mt-4"><Textarea value={f.directReason} disabled={isPublished} onChange={(e) => set('directReason', e.target.value)} /></Field>}
        </Card>

        <Card title="Vendor eligibility & visibility">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Who can see and bid" error={fe.invitedVendorIds}>
              <Select value={f.method === 'DIRECT' ? 'INVITED_ONLY' : f.visibility} disabled={isPublished || f.method === 'DIRECT'} onChange={(e) => set('visibility', e.target.value)}>
                <option value="PUBLIC">Public — any eligible vendor</option><option value="CATEGORY">Vendors in this category</option><option value="LOCATION">Category vendors serving the delivery location</option><option value="VERIFIED_ONLY">Verified vendors only</option><option value="INVITED_ONLY">Invited vendors only</option>
              </Select>
            </Field>
            <div className="space-y-2 pt-5 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.verifiedOnly} disabled={isPublished} onChange={(e) => set('verifiedOnly', e.target.checked)} />Only verified vendors may bid</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.allowBidEdits} disabled={isPublished} onChange={(e) => set('allowBidEdits', e.target.checked)} />Allow vendors to revise bids before the deadline</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.allowWithdrawal} disabled={isPublished} onChange={(e) => set('allowWithdrawal', e.target.checked)} />Allow withdrawal before the deadline</label>
            </div>
            <Field label={`Manually invite vendors (${f.invitedVendorIds.length} selected)`} className="md:col-span-2" hint="Matching vendors are invited automatically on publication; add specific vendors here.">
              <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 p-2">
                {vendorsForCat.length ? vendorsForCat.map((v) => (
                  <label key={v.id} className="flex items-center gap-2 px-1 py-0.5 text-sm"><input type="checkbox" disabled={isPublished} checked={f.invitedVendorIds.includes(v.id)} onChange={(e) => set('invitedVendorIds', e.target.checked ? [...f.invitedVendorIds, v.id] : f.invitedVendorIds.filter((x) => x !== v.id))} />{v.businessName}</label>
                )) : <p className="text-xs text-slate-500">No verified vendors in this category yet.</p>}
              </div>
            </Field>
            <Field label="Required vendor documents" className="md:col-span-2">
              <div className="flex flex-wrap gap-2">
                {DOCS.map((d) => <label key={d} className={`cursor-pointer rounded-full border px-3 py-1 text-xs ${f.requiredDocuments.includes(d) ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-300 text-slate-600'}`}><input type="checkbox" className="sr-only" checked={f.requiredDocuments.includes(d)} onChange={(e) => set('requiredDocuments', e.target.checked ? [...f.requiredDocuments, d] : f.requiredDocuments.filter((x) => x !== d))} />{d}</label>)}
              </div>
            </Field>
            <Field label="Special conditions" className="md:col-span-2"><Textarea value={f.specialConditions} onChange={(e) => set('specialConditions', e.target.value)} /></Field>
            <Field label="Attachments (PDF, images, XLSX, DOCX · max 10 MB)" className="md:col-span-2">
              <div className="flex flex-wrap items-center gap-2">
                {f.attachments.map((a) => <span key={a.fileId} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs"><Paperclip className="h-3 w-3" />{a.fileName}<button aria-label="Remove attachment" onClick={() => set('attachments', f.attachments.filter((x) => x.fileId !== a.fileId))}>×</button></span>)}
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.docx" className="text-xs" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const r = await act.run(() => uploadFile(file)); if (r) set('attachments', [...f.attachments, { fileId: r.id, fileName: r.fileName }]); e.target.value = ''; }} />
              </div>
            </Field>
          </div>
        </Card>

        <Card title="Evaluation criteria (weights must total 100%)">
          <div className="grid gap-4 sm:grid-cols-5">
            {(['price', 'technical', 'warranty', 'delivery', 'experience'] as const).map((k) => (
              <Field key={k} label={`${k} %`}><NumberInput disabled={isPublished} value={f.weights[k]} onValueChange={(n) => set('weights', { ...f.weights, [k]: n })} /></Field>
            ))}
          </div>
          <p className={`mt-2 text-sm font-medium ${weightTotal === 100 ? 'text-emerald-700' : 'text-rose-600'}`}>Total: {weightTotal}%</p>
          <p className="text-xs text-slate-500">The lowest price is not automatically the winner: bids are ranked by weighted score after technical evaluation.</p>
        </Card>

        {isPublished && <Card title="Amendment summary"><Field label="What changed and why (sent to vendors)" error={fe.amendmentSummary}><Textarea value={amendment} onChange={(e) => setAmendment(e.target.value)} /></Field></Card>}

        {!isPublished && <FeeNotice kind="requirement" amount={multi ? multiTotal : f.quantity * f.estimatedUnitPrice} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setPreview(true)}><Eye className="h-4 w-4" />Preview</Button>
          {isPublished ? <Button busy={act.busy} disabled={weightTotal !== 100} onClick={() => save(false)}>Publish amendment</Button> : (
            <>
              <Button variant="secondary" busy={act.busy} disabled={weightTotal !== 100} onClick={() => save(false)}>Save draft</Button>
              <Button variant="accent" busy={act.busy} disabled={weightTotal !== 100 || !user?.emailVerified} onClick={() => save(true)}>{f.organizationId ? 'Save & submit for approval' : 'Save & submit'}</Button>
            </>
          )}
        </div>
      </div>
      <Modal wide open={preview} onClose={() => setPreview(false)} title="Preview: what suppliers will see" footer={<Button onClick={() => setPreview(false)}>Back to editing</Button>}>
        <h3 className="text-lg font-bold text-navy-900">{f.title || 'Untitled requirement'}</h3>
        <p className="mt-1 text-sm whitespace-pre-wrap text-slate-600">{f.description}</p>
        <div className="mt-4"><KeyValue items={[
          ['Category', `${catName(f.categoryId)}${f.subcategoryId ? ` / ${catName(f.subcategoryId)}` : ''}`], ['Method', f.method],
          ['Quantity', multi ? `${f.items.length} items` : `${f.quantity} ${f.unit}`], ['Budget', f.budgetType === 'NOT_DISCLOSED' ? 'Not disclosed' : money(multi ? multiTotal : f.quantity * f.estimatedUnitPrice)],
          ['Delivery to', f.deliveryLocation || '—'], ['Bids close', f.bidDeadline ? new Date(f.bidDeadline).toLocaleString() : '—'],
          ['Preferred brand', f.preferredBrand ? `${f.preferredBrand}${f.alternativeBrandsAllowed ? ' (alternatives accepted)' : ' only'}` : 'Any'], ['Warranty', f.warrantyRequirement || '—'],
        ]} /></div>
        {multi && <table className="table-base mt-4"><thead><tr><th>Item</th><th>Qty</th><th>Specifications</th></tr></thead><tbody>{f.items.map((i, k) => <tr key={k}><td>{i.name}</td><td>{i.quantity} {i.unit}</td><td>{i.specifications}{i.preferredBrand && <div className="text-xs text-slate-500">Preferred: {i.preferredBrand}</div>}</td></tr>)}</tbody></table>}
        {f.specifications.some((s) => s.key) && <table className="table-base mt-4"><tbody>{f.specifications.filter((s) => s.key).map((s, k) => <tr key={k}><th translate="no" className="w-1/3">{s.key}</th><td translate="no">{s.value}</td></tr>)}</tbody></table>}
        {f.minimumSpecifications && <p className="mt-3 text-sm"><b>Minimum specifications:</b> {f.minimumSpecifications}</p>}
      </Modal>
    </div>
  );
}
