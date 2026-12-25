import { useEffect, useState } from 'react';
import { Check, FileText, Upload } from 'lucide-react';
import { api, download, uploadFile } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { dateTime } from '../../lib/format';
import { Button, Card, ErrorBox, Field, Input, Notice, PageHeader, Select, StatusBadge, Textarea, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { VerifyBanner } from '../account/Account';
import { LocationFields } from '../../components/nepal';
import { label } from '../../lib/format';
import { VENDOR_TYPES, type Category, type PublicUser, type Vendor, type VendorDocument } from '@shared/types';

const DOC_TYPES = ['Company registration', 'PAN/VAT certificate', 'Tax clearance', 'Manufacturer authorization', 'Bank details proof', 'Other supporting document'];

/** One form for the application, the store profile and the verification page: they are all the same vendor record. */
export default function VendorProfile({ view = 'store' }: { view?: 'application' | 'store' | 'verification' }) {
  const { user, refresh, reloadAccount } = useAuth();
  const me = useApi<{ vendor: Vendor | null; documents: VendorDocument[] }>('/vendors/me');
  const cats = useApi<Category[]>('/categories');
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [docType, setDocType] = useState(DOC_TYPES[0]);
  const [f, setF] = useState({ businessName: '', ownerName: '', authorizedRepresentative: '', email: user?.email ?? '', phone: user?.phone ?? '', address: '', province: '', district: '', municipality: '', vendorType: 'RETAILER' as string, country: 'Nepal', registrationNumber: '', panVat: '', categories: [] as string[], brands: '', serviceAreas: '', yearsInBusiness: 0, description: '', bankName: '', accountName: '', accountNumber: '' });
  useEffect(() => {
    const v = me.data?.vendor;
    if (v) setF((x) => ({ ...x, ...v, panVat: v.panVat ?? '', province: v.province ?? '', district: v.district ?? '', municipality: v.municipality ?? '', vendorType: v.vendorType ?? 'RETAILER', description: v.description ?? '', brands: v.brands.join(', '), serviceAreas: v.serviceAreas.join(', '), bankName: v.bankDetails?.bankName ?? '', accountName: v.bankDetails?.accountName ?? '', accountNumber: '' }));
  }, [me.data]);
  if (me.loading) return <Skeleton as="formPage" />;
  const v = me.data?.vendor;
  const frozen = Boolean(v && !['DRAFT', 'REJECTED', 'DOCUMENTS_REQUESTED'].includes(v.status));
  const fe = act.fieldErrors;
  const isOwner = !v || v.ownerUserId === user?.id;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    const body = {
      businessName: f.businessName, ownerName: f.ownerName, authorizedRepresentative: f.authorizedRepresentative, email: f.email, phone: f.phone, address: f.address, province: f.province || undefined, district: f.district || undefined, municipality: f.municipality || undefined, vendorType: f.vendorType, country: f.country, registrationNumber: f.registrationNumber,
      panVat: f.panVat || undefined, categories: f.categories, brands: f.brands.split(',').map((s) => s.trim()).filter(Boolean), serviceAreas: f.serviceAreas.split(',').map((s) => s.trim()).filter(Boolean), yearsInBusiness: f.yearsInBusiness,
      description: f.description || undefined, bankDetails: f.accountNumber ? { bankName: f.bankName, accountName: f.accountName, accountNumber: f.accountNumber } : undefined,
    };
    const r = await act.run(() => (v ? api.put('/vendors/me', body) : api.post('/vendors', body)));
    if (r) { toast(v ? 'Profile saved' : 'Business details saved. Now upload your documents'); await refresh(); await reloadAccount(); me.reload(); }
  };

  // Until it is submitted, an application is only a draft that administrators do not review.
  const canSubmit = Boolean(v && isOwner && ['DRAFT', 'REJECTED', 'DOCUMENTS_REQUESTED'].includes(v.status));
  const docCount = me.data?.documents.length ?? 0;
  const ready = Boolean(user?.emailVerified && v && docCount > 0);
  const submit = async () => {
    if (await confirm({ title: 'Submit for verification?', body: 'An administrator will review your business details and documents.' })) {
      const ok = await act.run(() => api.post('/vendors/me/submit'));
      if (ok) { toast('Submitted for verification'); await reloadAccount(); me.reload(); }
    }
  };
  const submitButton = <Button variant="accent" busy={act.busy} disabled={!ready} onClick={submit}>Submit for verification</Button>;
  const showSteps = view !== 'store' && isOwner && (!v || canSubmit);

  return (
    <div className="max-w-5xl">
      <PageHeader title={view === 'application' ? 'Application form' : view === 'verification' ? 'Business verification' : 'Store profile'} subtitle={v ? <span className="flex items-center gap-2">Status <StatusBadge status={v.status} /> · updated {dateTime(v.updatedAt)}</span> : 'Register your business to sell and bid.'}
        actions={canSubmit && !showSteps && submitButton} />
      {showSteps ? (
        <Card title="Send your application in 4 steps" className="mb-4">
          <ol className="space-y-2 text-sm">
            <Step done={Boolean(user?.emailVerified)} n={1} text="Verify your email address">{!user?.emailVerified && <VerifyLink />}</Step>
            <Step done={Boolean(v)} n={2} text="Fill in your business details below and save them" />
            <Step done={docCount > 0} n={3} text="Upload at least your company registration document" />
            <Step done={false} n={4} text="Press Submit for verification. Until then your application is a draft that the team cannot see." />
          </ol>
          {canSubmit && <div className="mt-4 flex flex-wrap items-center gap-3">{submitButton}{!ready && <span className="text-xs text-slate-500">Finish steps {[!user?.emailVerified && 1, !v && 2, docCount === 0 && 3].filter(Boolean).join(', ')} first.</span>}</div>}
        </Card>
      ) : <VerifyBanner />}
      {view === 'verification' && v && <Card title="Verified details" className="my-4"><dl className="grid gap-3 text-sm sm:grid-cols-2">{([['Business name', v.businessName], ['Registration number', v.registrationNumber], ['PAN / VAT', v.panVat || '—'], ['Owner', v.ownerName], ['Bank account', v.bankDetails ? `${v.bankDetails.bankName} ${v.bankDetails.accountNumberMasked}` : '—'], ['Status', label(v.status)]] as const).map(([k, x]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium text-navy-900">{x}</dd></div>)}</dl></Card>}
      {!isOwner && <Notice>You are seller staff for this business. Only the owner can change the business profile, documents and staff.</Notice>}
      {v?.status === 'REJECTED' && <Notice tone="amber">Your application was rejected: {v.statusReason}. Update your details and resubmit.</Notice>}
      {v?.status === 'DOCUMENTS_REQUESTED' && <Notice tone="amber">The verification team needs more documents: <b>{v.statusReason}</b>. Upload them below, then press <b>Submit for verification</b> again.</Notice>}
      {v?.status === 'SUSPENDED' && <Notice tone="amber">Your account is suspended: {v.statusReason}</Notice>}
      {frozen && <Notice>Verified identity fields are locked. Contact support to change your legal business details.</Notice>}
      <ErrorBox message={act.error} />
      <div className="mt-4 space-y-6">
        {view !== 'verification' && <><Card title="Business details">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Business name" error={fe.businessName}><Input value={f.businessName} onChange={set('businessName')} disabled={frozen} /></Field>
            <Field label="Registration number" error={fe.registrationNumber}><Input value={f.registrationNumber} onChange={set('registrationNumber')} disabled={frozen} /></Field>
            <Field label="Owner name" error={fe.ownerName}><Input value={f.ownerName} onChange={set('ownerName')} disabled={frozen} /></Field>
            <Field label="Authorized representative" error={fe.authorizedRepresentative}><Input value={f.authorizedRepresentative} onChange={set('authorizedRepresentative')} disabled={frozen} /></Field>
            <Field label="Business email" error={fe.email}><Input type="email" value={f.email} onChange={set('email')} disabled={frozen} /></Field>
            <Field label="Phone" hint="e.g. 9851234567 or 01-5551234" error={fe.phone}><Input value={f.phone} onChange={set('phone')} /></Field>
            <Field label="Business type"><Select value={f.vendorType} onChange={(e) => setF({ ...f, vendorType: e.target.value })} disabled={frozen}>{VENDOR_TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}</Select></Field>
            <Field label="Street / tole" error={fe.address}><Input value={f.address} onChange={set('address')} /></Field>
            <div className="md:col-span-2"><LocationFields value={{ province: f.province, district: f.district, municipality: f.municipality }} ward={false} required={false} errors={fe} onChange={(l) => setF({ ...f, province: l.province, district: l.district, municipality: l.municipality })} /></div>
            <Field label="Country"><Input value={f.country} onChange={set('country')} disabled={frozen} /></Field>
            <Field label="PAN / VAT number"><Input value={f.panVat} onChange={set('panVat')} disabled={frozen} /></Field>
            <Field label="Years in business"><Input type="number" min={0} value={f.yearsInBusiness} onChange={(e) => setF({ ...f, yearsInBusiness: Number(e.target.value) })} disabled={frozen} /></Field>
            <Field label="About your business" className="md:col-span-2"><Textarea value={f.description} onChange={set('description')} /></Field>
          </div>
        </Card>
        <Card title="What you supply">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Product categories" error={fe.categories} className="md:col-span-2">
              <div className="flex flex-wrap gap-2">{cats.data?.filter((c) => c.active !== false || f.categories.includes(c.id)).map((c) => <label key={c.id} className={`cursor-pointer rounded-full border px-3 py-1 text-xs ${f.categories.includes(c.id) ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-300 text-slate-600'}`}><input type="checkbox" className="sr-only" checked={f.categories.includes(c.id)} onChange={(e) => setF({ ...f, categories: e.target.checked ? [...f.categories, c.id] : f.categories.filter((x) => x !== c.id) })} />{c.name}</label>)}</div>
            </Field>
            <Field label="Brands supplied" hint="Comma separated"><Input value={f.brands} onChange={set('brands')} placeholder="Dell, HP, Lenovo" /></Field>
            <Field label="Service areas" error={fe.serviceAreas} hint="Comma separated districts, or 'Nationwide'"><Input value={f.serviceAreas} onChange={set('serviceAreas')} placeholder="Kathmandu, Lalitpur" /></Field>
          </div>
        </Card>
        <Card title="Bank details (for settlements)">
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Bank name"><Input value={f.bankName} onChange={set('bankName')} disabled={frozen} /></Field>
            <Field label="Account name"><Input value={f.accountName} onChange={set('accountName')} disabled={frozen} /></Field>
            <Field label="Account number" hint={v?.bankDetails ? `On file: ${v.bankDetails.accountNumberMasked}` : 'Only the last 4 digits are stored and displayed'}><Input value={f.accountNumber} onChange={set('accountNumber')} disabled={frozen} autoComplete="off" /></Field>
          </div>
        </Card>
        {isOwner && <div className="flex justify-end"><Button busy={act.busy} onClick={save}>{v ? 'Save profile' : 'Save and continue to documents'}</Button></div>}</>}

        {v && isOwner && view !== 'store' && (
          <Card title="Verification documents">
            <ul className="mb-4 divide-y text-sm">
              {me.data?.documents.length ? me.data.documents.map((d) => <li key={d.id} className="flex items-center justify-between py-2"><span className="flex items-center gap-2"><FileText className="h-4 w-4 text-slate-400" /><b>{d.type}</b> · {d.fileName}</span><button className="text-xs text-brand-700 hover:underline" onClick={() => download(`/files/${d.fileId}`, d.fileName)}>Download</button></li>) : <li className="py-2 text-slate-500">No documents uploaded yet.</li>}
            </ul>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Document type"><Select value={docType} onChange={(e) => setDocType(e.target.value)}>{DOC_TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50"><Upload className="h-4 w-4" />Upload file (PDF/JPG/PNG, max 10 MB)
                <input type="file" className="sr-only" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const ok = await act.run(async () => { const up = await uploadFile(file); await api.post('/vendors/me/documents', { type: docType, fileId: up.id }); return true; }); if (ok) { toast('Document uploaded'); me.reload(); } e.target.value = ''; }} />
              </label>
            </div>
            {canSubmit && <div className="mt-4 flex justify-end border-t pt-4">{submitButton}</div>}
          </Card>
        )}
        {view === 'store' && v && v.ownerUserId === user?.id && <StaffCard />}
      </div>
      {dialog}
    </div>
  );
}

function Step({ done, n, text, children }: { done: boolean; n: number; text: string; children?: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${done ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}`}>{done ? <Check className="h-3.5 w-3.5" /> : n}</span>
      <div className={done ? 'text-slate-500' : 'text-navy-900'}><p className={done ? '' : 'font-medium'}>{text}{done && ' (done)'}</p>{children}</div>
    </li>
  );
}

/** Sends the verification email again. Without email delivery (development only) the server returns the link itself. */
function VerifyLink() {
  const { resendVerification } = useAuth();
  const [link, setLink] = useState<string | null>(null);
  const act = useAction();
  return (
    <p className="mt-1 text-xs">
      <button className="font-semibold text-brand-700 underline" disabled={act.busy} onClick={async () => { const r = await act.run(resendVerification); if (r) setLink(r.devVerificationLink ?? ''); }}>Send the verification email</button>
      {link && <> · <a className="font-semibold text-brand-700 underline" href={link}>Open the verification link (development only)</a></>}
      {link === '' && ' · Sent. Open the link in the email.'}
      {act.error && <span className="text-rose-600"> · {act.error}</span>}
    </p>
  );
}

function StaffCard() {
  const { data, loading, error, reload } = useApi<{ id: string; name: string; email: string; status: string }[]>('/vendors/me/staff');
  const [email, setEmail] = useState('');
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  return (
    <Card title="Seller staff">
      <p className="mb-3 text-sm text-slate-600">Staff can manage your listings, orders and quotations. They cannot change your business details, bank account or staff list. The person must already have a Byapari account.</p>
      <ErrorBox message={error ?? act.error} onRetry={reload} />
      {loading ? <Skeleton as="lines" n={3} /> : data?.length ? (
        <ul className="mb-4 divide-y text-sm">{data.map((s) => <li key={s.id} className="flex items-center justify-between py-2"><span><b>{s.name}</b> <span className="text-slate-500">{s.email}</span></span><Button size="sm" variant="ghost" onClick={async () => { if (await confirm({ title: `Remove ${s.name}?`, body: 'They lose access to your vendor dashboard immediately.', danger: true, confirmLabel: 'Remove' })) { const ok = await act.run(() => api.delete(`/vendors/me/staff/${s.id}`)); if (ok) { toast('Staff member removed'); reload(); } } }}>Remove</Button></li>)}</ul>
      ) : <p className="mb-4 text-sm text-slate-500">No staff added yet.</p>}
      <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); const ok = await act.run(() => api.post('/vendors/me/staff', { email })); if (ok) { toast('Staff member added'); setEmail(''); reload(); } }}>
        <Field label="Staff email" error={act.fieldErrors.email}><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Button busy={act.busy}>Add staff</Button>
      </form>
      {dialog}
    </Card>
  );
}
export type { PublicUser };
