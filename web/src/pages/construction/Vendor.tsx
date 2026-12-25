// Vendor dashboard → Construction Requirements: join (construction profile and admin approval), browse matching
// requirements with filters and search, view details, submit / edit / withdraw a quotation, confirm or decline a
// selection, message the customer, and see the customer's contact details after confirming.
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Clock, MapPin, Search } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { date, dateTime, money } from '../../lib/format';
import { DISTRICTS, PROVINCES } from '@shared/nepal';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, NumberInput, PageHeader, Pagination, Tabs, useConfirm, useToast, cx } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { ContactCard, Messages, QuoteFigures, QuoteForm, QuoteStatus, RequirementStatus, RequirementSummary, emptyQuote, place, quoteBody, type QuoteFormValue, type RequirementView } from './common';
import {
  NEED_LABELS, SERVICE_GROUPS, SERVICE_GROUP_LABELS, VENDOR_FILTERS, type ConstructionAward, type ConstructionQuote, type ConstructionQuoteStatus, type ServiceGroup, type VendorFilter,
} from '@shared/constructionMarket';
import type { ConstructionProfile } from '@shared/construction';

const FILTER_LABELS: Record<VendorFilter, string> = {
  ALL: 'All requirements', MATERIALS: 'Materials', PROJECTS: 'Construction projects', RENOVATION: 'Renovation', ENGINEERING: 'Engineering services', CONTRACTORS: 'Contractors',
  NEARBY: 'Nearby', NEW: 'New', QUOTED: 'Quotation submitted', ACCEPTED: 'Accepted', CLOSED: 'Closed',
};

interface ProfileResp { vendor: { id: string; businessName: string; status: string; district?: string } | null; profile: ConstructionProfile | null }

function ProfileForm({ data, onSaved }: { data: ProfileResp; onSaved: () => void }) {
  const p = data.profile;
  const [services, setServices] = useState<ServiceGroup[]>(p?.services ?? []);
  const [districts, setDistricts] = useState<string[]>(p?.serviceDistricts ?? (data.vendor?.district ? [data.vendor.district] : []));
  const [headline, setHeadline] = useState(p?.headline ?? '');
  const [years, setYears] = useState(p?.experienceYears ?? 0);
  const [pick, setPick] = useState('');
  const act = useAction();
  const toast = useToast();
  const e = act.fieldErrors;
  return (
    <div className="grid gap-4">
      <Field label="Services you offer" error={e.services}>
        <div className="grid gap-2 sm:grid-cols-2">
          {SERVICE_GROUPS.map((g) => (
            <label key={g} className={cx('flex items-center gap-2 rounded-lg border px-3 py-2 text-sm', services.includes(g) ? 'border-navy-900 bg-slate-50' : 'border-slate-200')}>
              <input type="checkbox" checked={services.includes(g)} onChange={(ev) => setServices(ev.target.checked ? [...services, g] : services.filter((x) => x !== g))} />{SERVICE_GROUP_LABELS[g]}
            </label>
          ))}
        </div>
      </Field>
      <Field label="Districts you serve" error={e.serviceDistricts} hint="Requirements in these districts are marked “Nearby”.">
        <div className="flex flex-wrap gap-2">
          {districts.map((d) => <span key={d} className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-sm">{d}<button type="button" aria-label={`Remove ${d}`} className="text-slate-500 hover:text-rose-600" onClick={() => setDistricts(districts.filter((x) => x !== d))}>×</button></span>)}
        </div>
        <div className="mt-2 flex gap-2">
          <select className="input" value={pick} onChange={(ev) => setPick(ev.target.value)} aria-label="Add district"><option value="">Add a district…</option>{PROVINCES.map((pr) => <optgroup key={pr} label={pr}>{DISTRICTS[pr].filter((d) => !districts.includes(d)).map((d) => <option key={d}>{d}</option>)}</optgroup>)}</select>
          <Button type="button" variant="secondary" disabled={!pick} onClick={() => { setDistricts([...districts, pick]); setPick(''); }}>Add</Button>
        </div>
      </Field>
      <Field label="Short description of your business" error={e.headline}><Input value={headline} onChange={(ev) => setHeadline(ev.target.value)} placeholder="e.g. Cement, rebar and bricks supplier with own delivery trucks" /></Field>
      <Field label="Years of experience" error={e.experienceYears}><NumberInput value={years} onValueChange={setYears} /></Field>
      {act.error && <ErrorBox message={act.error} />}
      <div><Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.put('/construction/vendor/profile', { services, serviceDistricts: districts, headline, experienceYears: years })); if (ok) { toast('Construction profile saved'); onSaved(); } }}>{p ? 'Save profile' : 'Send for approval'}</Button></div>
    </div>
  );
}

export function VendorConstruction() {
  const prof = useApi<ProfileResp>('/construction/vendor/profile');
  const [filter, setFilter] = useState<VendorFilter>('ALL');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [editProfile, setEditProfile] = useState(false);
  const approved = prof.data?.profile?.verification === 'VERIFIED' && prof.data.vendor?.status === 'VERIFIED';
  const list = useApi<{ items: (RequirementView & { myQuoteStatus: ConstructionQuoteStatus | null; nearby: boolean })[]; total: number; page: number; pageSize: number }>(
    approved ? `/construction/vendor/requirements?filter=${filter}&q=${encodeURIComponent(query)}&page=${page}` : null,
  );
  useEffect(() => setPage(1), [filter, query]);

  if (prof.error) return <ErrorBox message={prof.error} onRetry={prof.reload} />;
  if (prof.loading && !prof.data) return <Skeleton as="form" />;
  const d = prof.data!;
  const status = d.profile?.verification;
  return (
    <div className="space-y-5">
      <PageHeader title="Construction requirements" subtitle="Customer requirements that match your services. Customer contact details are shared after the customer selects your quotation and you confirm." actions={d.profile && <Button variant="secondary" onClick={() => setEditProfile(true)}>Construction profile</Button>} />
      {!d.vendor ? <Empty title="Register your business first">Apply as a seller with this account to receive construction requirements. <Link className="font-semibold text-brand-700 underline" to="/account/sell">Become a seller</Link></Empty>
        : !d.profile ? (
          <Card title="Join the construction marketplace">
            <p className="mb-4 text-sm text-slate-600">Tell us what you offer. Our team checks your business, then you start receiving matching requirements.</p>
            {d.vendor.status !== 'VERIFIED' && <div className="mb-4"><Notice tone="amber">Your business is not verified yet. Complete your <Link className="underline" to="/vendor/profile">business profile</Link> — construction approval follows business verification.</Notice></div>}
            <ProfileForm data={d} onSaved={prof.reload} />
          </Card>
        ) : !approved ? (
          <Card>
            {status === 'PENDING' && <Notice tone="amber">Your construction profile is waiting for admin approval. You will get a notification when it is approved.</Notice>}
            {status === 'REJECTED' && <Notice tone="amber">Your construction profile was not approved{d.profile.verificationNote ? `: ${d.profile.verificationNote}` : ''}. Update it and send it again.</Notice>}
            {status === 'SUSPENDED' && <Notice tone="amber">Your construction profile is suspended{d.profile.verificationNote ? `: ${d.profile.verificationNote}` : ''}. Contact support.</Notice>}
            {status === 'VERIFIED' && d.vendor.status !== 'VERIFIED' && <Notice tone="amber">Your business verification is not active, so construction requirements are hidden.</Notice>}
            {status !== 'SUSPENDED' && <div className="mt-4"><ProfileForm data={d} onSaved={prof.reload} /></div>}
          </Card>
        ) : (
          <>
            <div className="-mx-1 overflow-x-auto px-1"><Tabs value={filter} onChange={setFilter} tabs={VENDOR_FILTERS.map((f) => ({ id: f, label: FILTER_LABELS[f] }))} /></div>
            <form className="flex gap-2" onSubmit={(ev) => { ev.preventDefault(); setQuery(q); }}>
              <Input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Search by title, category or location" aria-label="Search requirements" />
              <Button><Search className="h-4 w-4" />Search</Button>
            </form>
            {list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : list.loading && !list.data ? <Skeleton as="rows" /> : !list.data?.items.length ? (
              <Empty title="No requirements here yet">New requirements that match your services appear here, and you get a notification for each one.</Empty>
            ) : (
              <div className="grid gap-3">
                {list.data.items.map((r) => (
                  <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-navy-900">{r.title}</p>
                        <p className="text-xs text-slate-500"><span className="font-mono">{r.ref}</span> · {NEED_LABELS[r.needType].label} · {r.category}</p>
                      </div>
                      <div className="flex flex-wrap gap-1">{r.nearby && <Badge color="teal">Nearby</Badge>}{r.myQuoteStatus ? <QuoteStatus status={r.myQuoteStatus} vendorSide /> : <RequirementStatus status={r.status} />}</div>
                    </div>
                    <p className="mt-2 line-clamp-2 text-sm text-slate-600">{r.description}</p>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{place(r.location)}</span>
                      {r.quantity !== undefined && <span>{r.quantity} {r.unit}</span>}
                      {r.budget !== undefined && <span>Budget {money(r.budget)}</span>}
                      <span>Needed {r.requiredDate ? date(r.requiredDate) : 'flexible'}</span>
                      <span>Posted {date(r.createdAt)}</span>
                      {r.quoteDeadline && <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />Quote by {dateTime(r.quoteDeadline)}</span>}
                      {r.attachments.length > 0 && <span>{r.attachments.length} attachment{r.attachments.length === 1 ? '' : 's'}</span>}
                    </div>
                    <div className="mt-3"><Link to={`/vendor/construction/${r.id}`}><Button size="sm">View details</Button></Link></div>
                  </div>
                ))}
                <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
              </div>
            )}
          </>
        )}
      <Modal open={editProfile} onClose={() => setEditProfile(false)} title="Construction profile" wide>
        <Notice>Changing your services sends the profile for approval again. Districts and description can be changed freely.</Notice>
        <div className="mt-4"><ProfileForm data={d} onSaved={() => { setEditProfile(false); prof.reload(); list.reload(); }} /></div>
      </Modal>
    </div>
  );
}

interface VendorDetail { viewer: 'VENDOR'; requirement: RequirementView; myQuote: (ConstructionQuote & { fileUrl?: string }) | null; award: ConstructionAward | null; canQuote: boolean; contactAvailable: boolean }

export function VendorRequirementDetail() {
  const { id } = useParams();
  const { data, error, loading, reload } = useApi<VendorDetail>(`/construction/requirements/${id}`);
  const [form, setForm] = useState<QuoteFormValue | null>(null);
  const [editing, setEditing] = useState(false);
  const [agree, setAgree] = useState(false);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading && !data) return <Skeleton as="detail" />;
  if (!data) return null;
  const r = data.requirement;
  const mine = data.myQuote;
  const canEdit = mine?.status === 'SUBMITTED' && r.status === 'OPEN';
  const startForm = () => {
    setForm(mine && mine.status !== 'WITHDRAWN' ? { ...mine, validUntil: mine.validUntil.slice(0, 10), fileName: mine.fileId ? 'Quotation PDF' : undefined } : emptyQuote(r));
    setEditing(true);
  };
  const save = async () => {
    const isEdit = mine && mine.status === 'SUBMITTED';
    const ok = await act.run(() => (isEdit ? api.put(`/construction/quotes/${mine!.id}`, quoteBody(form!)) : api.post(`/construction/requirements/${r.id}/quotes`, quoteBody(form!))));
    if (ok) { toast(isEdit ? 'Quotation updated' : 'Quotation sent to the customer'); setEditing(false); reload(); }
  };

  return (
    <div className="space-y-5">
      <PageHeader title={r.title} subtitle={<span className="font-mono">{r.ref}</span>} back="/vendor/construction" actions={
        <Button variant="ghost" onClick={async () => { const reason = await confirm({ title: 'Report this requirement', body: 'Tell our team if this requirement looks like spam, is misleading or breaks the rules.', reason: true, confirmLabel: 'Send report' }); if (reason) { const ok = await act.run(() => api.post(`/construction/requirements/${r.id}/report`, { reason })); if (ok) toast('Report sent to our team'); } }}>Report</Button>
      } />
      {act.error && !editing && <ErrorBox message={act.error} />}
      {mine?.status === 'SELECTED' && (
        <Card title="The customer selected your quotation">
          <p className="text-sm text-slate-600">Confirm that the price and terms are still valid and that you are available. When you confirm, you receive the customer’s contact details and project address, and they receive yours.</p>
          <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={agree} onChange={(ev) => setAgree(ev.target.checked)} />I confirm the price of {money(mine.total)}, my availability and the quotation terms.</label>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button busy={act.busy} disabled={!agree} onClick={async () => { const ok = await act.run(() => api.post(`/construction/quotes/${mine.id}/confirm`, { confirm: true })); if (ok) { toast('Project confirmed. Contact details are now available.'); reload(); } }}>Confirm project</Button>
            <Button variant="secondary" onClick={async () => { const reason = await confirm({ title: 'Decline this project?', body: 'The customer will be able to select another quotation.', reason: true, danger: true, confirmLabel: 'Decline' }); if (reason) { const ok = await act.run(() => api.post(`/construction/quotes/${mine.id}/decline`, { reason })); if (ok) { toast('Declined'); reload(); } } }}>Decline</Button>
          </div>
        </Card>
      )}
      {data.contactAvailable && <ContactCard requirementId={r.id} title="Customer contact details" />}
      {mine?.status === 'CONFIRMED' && !data.contactAvailable && <Notice tone="amber">You confirmed this project. Contact sharing is temporarily unavailable; please check again later.</Notice>}

      <RequirementSummary r={r} extra={!data.contactAvailable && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">The customer’s name, phone, email and exact address are private until they select your quotation and you confirm.</p>} />

      <Card title="Your quotation" actions={mine && <QuoteStatus status={mine.status} vendorSide />}>
        {editing && form ? (
          <div className="space-y-4">
            <QuoteForm value={form} onChange={setForm} errors={act.fieldErrors} />
            {act.error && <ErrorBox message={act.error} />}
            <div className="flex gap-2"><Button busy={act.busy} onClick={save}>{mine?.status === 'SUBMITTED' ? 'Save changes' : 'Submit quotation'}</Button><Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button></div>
          </div>
        ) : mine && mine.status !== 'WITHDRAWN' ? (
          <div className="space-y-3">
            <QuoteFigures q={mine} />
            {mine.revisions.length > 0 && <p className="text-xs text-slate-500">Revised {mine.revisions.length} time{mine.revisions.length === 1 ? '' : 's'}; earlier versions are kept.</p>}
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={startForm}>Edit quotation</Button>
                <Button size="sm" variant="ghost" onClick={async () => { if (await confirm({ title: 'Withdraw your quotation?', body: 'The customer will no longer see it. You can send a new one while the requirement is open.', danger: true, confirmLabel: 'Withdraw' })) { const ok = await act.run(() => api.post(`/construction/quotes/${mine.id}/withdraw`)); if (ok) { toast('Quotation withdrawn'); reload(); } } }}>Withdraw</Button>
              </div>
            )}
          </div>
        ) : data.canQuote ? (
          <div className="text-sm text-slate-600">{mine?.status === 'WITHDRAWN' && <p className="mb-2">You withdrew your earlier quotation.</p>}<Button onClick={startForm}>Submit quotation</Button></div>
        ) : <p className="text-sm text-slate-500">This requirement is no longer receiving quotations.</p>}
      </Card>

      {mine && <Card title="Questions from the customer"><Messages requirementId={r.id} canPost={!['CANCELLED', 'CLOSED', 'SUSPENDED'].includes(r.status)} /></Card>}
      {dialog}
    </div>
  );
}
