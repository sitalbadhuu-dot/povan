// Admin → Construction Management: overview and quick feature switches, all requirements and quotations,
// construction vendor approval, reported requirements, landing page (banner, tab, categories, featured vendors)
// and the construction activity log. The banner/tab editor is also shown in System settings.
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, dateTime, money } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Notice, NumberInput, PageHeader, Pagination, Select, Stat, StatusBadge, Tabs, Textarea, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { ImageUpload, QuoteStatus, RequirementStatus, place } from './common';
import { toBody, toDraft, useFeatureSave, type Overview } from '../admin/Features';
import {
  NEED_LABELS, NEED_TYPES, REQUIREMENT_STATUS_LABELS, SERVICE_GROUP_LABELS,
  type ConstructionCategoryCard, type ConstructionQuote, type ConstructionRequirement, type ConstructionRequirementStatus, type ConstructionSiteSettings,
} from '@shared/constructionMarket';
import type { ConstructionProfile } from '@shared/construction';

type SettingsView = Omit<ConstructionSiteSettings, 'banner' | 'categories'> & {
  banner: ConstructionSiteSettings['banner'] & { desktopImageUrl?: string; mobileImageUrl?: string };
  categories: (ConstructionCategoryCard & { imageUrl?: string })[];
};

const strip = (s: SettingsView) => ({
  banner: { ...s.banner, desktopImageUrl: undefined, mobileImageUrl: undefined },
  nav: s.nav, quoteDays: s.quoteDays, featuredVendorIds: s.featuredVendorIds,
  categories: s.categories.map(({ imageUrl: _u, ...c }) => c),
});

/** Banner, navigation tab and service categories. Saved in the database and live as soon as it is saved. */
export function ConstructionSettingsEditor({ compact }: { compact?: boolean }) {
  const { can } = useAuth();
  const { data, error, loading, reload } = useApi<SettingsView>(can('construction:manage') ? '/admin/construction/settings' : null);
  const [s, setS] = useState<SettingsView | null>(null);
  const act = useAction();
  const toast = useToast();
  useEffect(() => { if (data) setS(structuredClone(data)); }, [data]);
  if (!can('construction:manage')) return null;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading || !s) return <Skeleton as="form" />;
  const b = s.banner;
  const setB = (patch: Partial<SettingsView['banner']>) => setS({ ...s, banner: { ...s.banner, ...patch } });
  const setCat = (i: number, patch: Partial<SettingsView['categories'][number]>) => setS({ ...s, categories: s.categories.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const move = (i: number, d: -1 | 1) => {
    const list = [...s.categories];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setS({ ...s, categories: list.map((c, k) => ({ ...c, sortOrder: k + 1 })) });
  };
  const e = act.fieldErrors;
  const save = async () => {
    const res = await act.run(() => api.put<SettingsView>('/admin/construction/settings', strip(s)));
    if (res) { toast('Construction settings published'); setS(structuredClone(res)); }
  };

  return (
    <div className="space-y-5">
      <Card title="Construction banner" actions={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={b.enabled} onChange={(ev) => setB({ enabled: ev.target.checked })} />Show banner</label>}>
        <div className="grid gap-4 lg:grid-cols-2">
          <ImageUpload label="Desktop banner image" hint="Wide image, about 1920 × 640 px. PNG, JPEG or WEBP, up to 5 MB." fileId={b.desktopImageFileId} url={b.desktopImageUrl}
            onChange={(id, url) => setB({ desktopImageFileId: id, desktopImageUrl: url })} />
          <ImageUpload label="Mobile banner image (optional)" hint="Taller image, about 800 × 800 px. The desktop image is used if empty." aspect="aspect-square max-w-60" fileId={b.mobileImageFileId} url={b.mobileImageUrl}
            onChange={(id, url) => setB({ mobileImageFileId: id, mobileImageUrl: url })} />
          <Field label="Heading" error={e.banner}><Input value={b.heading} onChange={(ev) => setB({ heading: ev.target.value })} maxLength={160} /></Field>
          <Field label="Description"><Textarea rows={2} value={b.description} onChange={(ev) => setB({ description: ev.target.value })} maxLength={400} /></Field>
          <Field label="Button label"><Input value={b.buttonLabel} onChange={(ev) => setB({ buttonLabel: ev.target.value })} placeholder="Post Your Requirement" /></Field>
          <Field label="Button destination" hint="A site path such as /construction/post, or an https:// address"><Input value={b.buttonLink} onChange={(ev) => setB({ buttonLink: ev.target.value })} /></Field>
          <Field label="Second button label (optional)"><Input value={b.secondaryLabel} onChange={(ev) => setB({ secondaryLabel: ev.target.value })} placeholder="Explore Construction Vendors" /></Field>
          <Field label="Second button destination"><Input value={b.secondaryLink} onChange={(ev) => setB({ secondaryLink: ev.target.value })} /></Field>
        </div>
        <p className="mt-5 mb-2 text-xs font-semibold text-slate-500">Preview</p>
        <div className="relative overflow-hidden rounded-xl bg-navy-900 text-white">
          {b.desktopImageUrl && <img src={b.desktopImageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />}
          <div className="absolute inset-0 bg-gradient-to-r from-navy-950/90 via-navy-900/70 to-navy-900/30" />
          <div className="relative max-w-xl p-6 sm:p-8">
            <p className="text-xl font-black sm:text-2xl">{b.heading || 'Heading'}</p>
            <p className="mt-2 text-sm text-slate-200">{b.description}</p>
            <div className="mt-4 flex gap-2"><span className="btn btn-red btn-sm">{b.buttonLabel || 'Button'}</span>{b.secondaryLabel && <span className="rounded-lg border border-white/40 px-4 py-2 text-sm">{b.secondaryLabel}</span>}</div>
          </div>
          {!b.enabled && <div className="absolute inset-0 grid place-items-center bg-white/60 text-sm font-semibold text-navy-900">Banner hidden</div>}
        </div>
      </Card>

      <Card title="Construction tab in the main navigation">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" checked={s.nav.enabled} onChange={(ev) => setS({ ...s, nav: { ...s.nav, enabled: ev.target.checked } })} />Show the tab (it is also hidden whenever the construction marketplace is switched off)</label>
          <Field label="Tab name" error={e.nav}><Input value={s.nav.label} onChange={(ev) => setS({ ...s, nav: { ...s.nav, label: ev.target.value } })} maxLength={30} /></Field>
          <Field label="Position" hint="0 = first. Home is 0, Shop Products 1, Categories 2…"><NumberInput value={s.nav.position} onValueChange={(v) => setS({ ...s, nav: { ...s.nav, position: Math.max(0, Math.min(20, Math.round(v))) } })} /></Field>
          <Field label="Days vendors have to quote" hint="0 = no deadline"><NumberInput value={s.quoteDays} onValueChange={(v) => setS({ ...s, quoteDays: Math.max(0, Math.min(90, Math.round(v))) })} /></Field>
        </div>
      </Card>

      {!compact && (
        <Card title="Service categories on the landing page" actions={s.categories.length < 12 && <Button size="sm" variant="ghost" onClick={() => setS({ ...s, categories: [...s.categories, { id: `cat-${Date.now().toString(36)}`, name: 'New category', description: '', needType: 'OTHER', visible: false, sortOrder: s.categories.length + 1 }] })}><Plus className="h-3.5 w-3.5" />Add category</Button>}>
          {e.categories && <ErrorBox message={e.categories.join(' ')} />}
          <div className="space-y-4">
            {s.categories.map((c, i) => (
              <div key={c.id} className="grid gap-3 rounded-lg border border-slate-200 p-3 md:grid-cols-[200px_1fr]">
                <ImageUpload label="Image" aspect="aspect-[16/9]" fileId={c.imageFileId} url={c.imageUrl} onChange={(id, url) => setCat(i, { imageFileId: id, imageUrl: url })} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Name"><Input value={c.name} onChange={(ev) => setCat(i, { name: ev.target.value })} /></Field>
                  <Field label="Opens the form at"><Select value={c.needType} onChange={(ev) => setCat(i, { needType: ev.target.value as typeof c.needType })}>{NEED_TYPES.map((n) => <option key={n} value={n}>{NEED_LABELS[n].label}</option>)}</Select></Field>
                  <Field label="Description" className="sm:col-span-2"><Textarea rows={2} value={c.description} onChange={(ev) => setCat(i, { description: ev.target.value })} /></Field>
                  <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={c.visible} onChange={(ev) => setCat(i, { visible: ev.target.checked })} />Visible</label>
                    <Button size="sm" variant="ghost" aria-label="Move up" onClick={() => move(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
                    <Button size="sm" variant="ghost" aria-label="Move down" onClick={() => move(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
                    <Button size="sm" variant="ghost" onClick={() => setS({ ...s, categories: s.categories.filter((_, j) => j !== i) })}><Trash2 className="h-3.5 w-3.5" />Remove</Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {act.error && <ErrorBox message={act.error} />}
      <div className="flex flex-wrap items-center gap-3">
        <Button busy={act.busy} onClick={save}>Save and publish</Button>
        <Link to="/construction" target="_blank" className="inline-flex items-center gap-1 text-sm text-brand-700">Open the construction page <ExternalLink className="h-3.5 w-3.5" /></Link>
        {s.updatedAt && <span className="text-xs text-slate-500">Last published {dateTime(s.updatedAt)}</span>}
      </div>
    </div>
  );
}

const QUICK = [
  ['construction', 'Whole construction module'],
  ['construction.requirementPosting', 'Customer requirement posting'],
  ['construction.anonymousBidding', 'Customer privacy (required for quotations)'],
  ['construction.vendorBidding', 'Vendor quotation submission'],
  ['construction.bidRevisions', 'Vendors can edit quotations'],
  ['construction.contactReveal', 'Contact sharing after confirmation'],
] as const;

function QuickSwitches() {
  const data = useApi<Overview>('/admin/features');
  const act = useAction();
  const { confirm, dialog } = useConfirm();
  const { save } = useFeatureSave(data.reload, confirm, act);
  if (data.error) return <ErrorBox message={data.error} onRetry={data.reload} />;
  if (!data.data) return <Skeleton as="form" />;
  const rows = new Map(data.data.features.map((f) => [f.key, f]));
  return (
    <Card title="Feature switches" actions={<Link to="/admin/features" className="text-sm text-brand-700">All feature settings</Link>}>
      {!data.data.canManage && <div className="mb-3"><Notice tone="amber">View only. A Super Admin can make you a feature manager.</Notice></div>}
      {data.data.emergency.active && <div className="mb-3"><Notice tone="amber">The emergency stop is active: every construction feature is paused.</Notice></div>}
      <ul className="divide-y">
        {QUICK.map(([key, text]) => {
          const row = rows.get(key);
          if (!row) return null;
          return (
            <li key={key} className="flex items-center justify-between gap-3 py-2.5">
              <div>
                <p className="text-sm font-medium text-navy-900">{text}</p>
                <p className="text-xs text-slate-500">{row.status.active ? 'Active' : row.flag.enabled ? `Waiting${row.status.blockedBy ? ` – needs ${rows.get(row.status.blockedBy)?.label ?? row.status.blockedBy}` : ''}` : 'Off'}</p>
              </div>
              <button type="button" role="switch" aria-checked={row.flag.enabled} aria-label={text} disabled={!data.data!.canManage || act.busy}
                onClick={() => save(row, toBody({ ...toDraft(row.flag), enabled: !row.flag.enabled }))}
                className={`relative h-6 w-11 rounded-full transition disabled:opacity-50 ${row.flag.enabled ? 'bg-emerald-600' : 'bg-slate-300'}`}>
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${row.flag.enabled ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-slate-500">Switching something off never deletes requirements, quotations, projects or financial records.</p>
      {act.error && <ErrorBox message={act.error} />}
      {dialog}
    </Card>
  );
}

type Tab = 'overview' | 'requirements' | 'projects' | 'quotes' | 'vendors' | 'reports' | 'landing' | 'activity';

export function AdminConstruction() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'overview';
  const setTab = (t: Tab) => setParams({ tab: t });
  return (
    <div className="space-y-5">
      <PageHeader title="Construction management" subtitle="Requirements, quotations, construction vendors, landing page and switches for the construction marketplace." />
      <div className="-mx-1 overflow-x-auto px-1">
        <Tabs value={tab} onChange={setTab} tabs={[
          { id: 'overview', label: 'Overview' }, { id: 'requirements', label: 'Requirements' }, { id: 'projects', label: 'Active & completed' }, { id: 'quotes', label: 'Quotations' },
          { id: 'vendors', label: 'Construction vendors' }, { id: 'reports', label: 'Reports & disputes' }, { id: 'landing', label: 'Landing page' }, { id: 'activity', label: 'Activity log' },
        ]} />
      </div>
      {tab === 'overview' && <OverviewTab />}
      {tab === 'requirements' && <RequirementsTab />}
      {tab === 'projects' && <RequirementsTab fixed="PROJECTS" />}
      {tab === 'reports' && <RequirementsTab reported />}
      {tab === 'quotes' && <QuotesTab />}
      {tab === 'vendors' && <VendorsTab />}
      {tab === 'landing' && <ConstructionSettingsEditor />}
      {tab === 'activity' && <ActivityTab />}
    </div>
  );
}

function OverviewTab() {
  const { data, error, reload } = useApi<{ open: number; confirming: number; active: number; completed: number; total: number; quotes: number; reported: number; vendorsPending: number; vendorsApproved: number }>('/admin/construction/summary');
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
      <div className="space-y-5">
        {error ? <ErrorBox message={error} onRetry={reload} /> : !data ? <Skeleton as="stats" /> : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Receiving quotations" value={data.open} />
            <Stat label="Waiting for vendor" value={data.confirming} />
            <Stat label="Active projects" value={data.active} hint={`${data.completed} completed`} />
            <Stat label="Quotations" value={data.quotes} />
            <Stat label="Vendors approved" value={data.vendorsApproved} />
            <Stat label="Vendors waiting for approval" value={data.vendorsPending} />
            <Stat label="Open reports" value={data.reported} />
            <Stat label="All requirements" value={data.total} />
          </div>
        )}
        <Card title="How the construction marketplace works">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
            <li>Vendors fill in a construction profile (services and districts). You approve them on <b>Construction vendors</b> after their business is verified.</li>
            <li>Customers post requirements from the <b>Construction</b> tab. Matching approved vendors are notified.</li>
            <li>Vendors send quotations. Customers compare, ask questions and accept one.</li>
            <li>The vendor confirms. Only then are contact details and the exact address shared. Every step is in the activity log.</li>
          </ol>
        </Card>
      </div>
      <QuickSwitches />
    </div>
  );
}

type AdminReq = ConstructionRequirement & { awardedVendor?: string };

function RequirementsTab({ fixed, reported }: { fixed?: string; reported?: boolean }) {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const url = `/admin/construction/requirements?status=${fixed ?? status}&q=${encodeURIComponent(query)}&page=${page}${reported ? '&reported=1' : ''}`;
  const { data, error, loading, reload } = useApi<{ items: AdminReq[]; total: number; page: number; pageSize: number }>(url);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const run = async (fn: () => Promise<unknown>, msg: string) => { if (await act.run(fn)) { toast(msg); reload(); } };
  return (
    <Card>
      <form className="mb-4 flex flex-wrap gap-2" onSubmit={(ev) => { ev.preventDefault(); setQuery(q); setPage(1); }}>
        {!fixed && !reported && <Select aria-label="Status" className="max-w-56" value={status} onChange={(ev) => { setStatus(ev.target.value); setPage(1); }}><option value="">All statuses</option>{(Object.keys(REQUIREMENT_STATUS_LABELS) as ConstructionRequirementStatus[]).map((s) => <option key={s} value={s}>{REQUIREMENT_STATUS_LABELS[s]}</option>)}</Select>}
        <Input aria-label="Search" className="max-w-xs" value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="ID, title, category or district" />
        <Button variant="secondary">Search</Button>
      </form>
      {act.error && <ErrorBox message={act.error} />}
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Skeleton as="table" /> : !data?.items.length ? <Empty title={reported ? 'No open reports' : 'No requirements'} /> : (
        <>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>ID</th><th>Requirement</th><th>Location</th><th>Quotes</th><th>Status</th><th>Posted</th><th className="text-right">Actions</th></tr></thead>
              <tbody>{data.items.map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs">{r.ref}</td>
                  <td><p className="font-medium">{r.title}</p><p className="text-xs text-slate-500">{NEED_LABELS[r.needType].label} · {r.category}{r.awardedVendor ? ` · Vendor: ${r.awardedVendor}` : ''}</p>
                    {r.reports.filter((p) => !p.resolved).map((p, i) => <p key={i} className="mt-1 text-xs text-rose-700">Reported by {p.role.toLowerCase()}: {p.reason}</p>)}
                  </td>
                  <td className="text-xs">{place(r.location)}</td>
                  <td>{r.quoteCount}</td>
                  <td><RequirementStatus status={r.status} /></td>
                  <td className="text-xs whitespace-nowrap">{date(r.createdAt)}</td>
                  <td className="text-right whitespace-nowrap">
                    <Link to={`/admin/construction/requirements/${r.id}`}><Button size="sm" variant="ghost">View</Button></Link>
                    {r.status === 'SUSPENDED'
                      ? <Button size="sm" variant="ghost" onClick={() => run(() => api.post(`/admin/construction/requirements/${r.id}/restore`), 'Requirement restored')}>Restore</Button>
                      : <Button size="sm" variant="ghost" onClick={async () => { const reason = await confirm({ title: `Suspend ${r.ref}?`, body: 'Vendors who have not quoted stop seeing it. The customer is notified. Nothing is deleted.', reason: true, danger: true, confirmLabel: 'Suspend' }); if (reason) run(() => api.post(`/admin/construction/requirements/${r.id}/suspend`, { reason }), 'Requirement suspended'); }}>Suspend</Button>}
                    {r.reports.some((p) => !p.resolved) && <Button size="sm" variant="ghost" onClick={() => run(() => api.post(`/admin/construction/requirements/${r.id}/resolve-reports`), 'Reports marked as handled')}>Mark handled</Button>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          {reported && <p className="mt-3 text-xs text-slate-500">Payment or work disputes between a customer and vendor are handled as support tickets under <Link className="underline" to="/admin/support">Tickets & disputes</Link>.</p>}
        </>
      )}
      {dialog}
    </Card>
  );
}

function QuotesTab() {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<{ items: (ConstructionQuote & { requirement: { id: string; ref: string; title: string } | null; vendorName?: string })[]; total: number; page: number; pageSize: number }>(`/admin/construction/quotes?page=${page}`);
  return (
    <Card>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="No quotations yet" /> : (
        <>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Requirement</th><th>Vendor</th><th>Offered</th><th>Total</th><th>Status</th><th>Submitted</th></tr></thead>
              <tbody>{data.items.map((q) => (
                <tr key={q.id}>
                  <td>{q.requirement ? <Link className="text-brand-700 hover:underline" to={`/admin/construction/requirements/${q.requirement.id}`}><span className="font-mono text-xs">{q.requirement.ref}</span> {q.requirement.title}</Link> : '—'}</td>
                  <td>{q.vendorName}</td>
                  <td className="text-xs">{q.offering}</td>
                  <td className="font-semibold">{money(q.total)}{q.revisions.length > 0 && <span className="ml-1 text-xs font-normal text-slate-500">(revised {q.revisions.length}×)</span>}</td>
                  <td><QuoteStatus status={q.status} /></td>
                  <td className="text-xs whitespace-nowrap">{dateTime(q.createdAt)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </Card>
  );
}

function VendorsTab() {
  const [verification, setVerification] = useState('PENDING');
  const { data, error, loading, reload } = useApi<{ profile: ConstructionProfile; vendor: { id: string; businessName: string; status: string; district?: string; slug: string } | null; featured: boolean }[]>(`/admin/construction/vendors?verification=${verification}`);
  const settings = useApi<SettingsView>('/admin/construction/settings');
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const decide = async (vendorId: string, v: 'VERIFIED' | 'REJECTED' | 'SUSPENDED', name: string) => {
    let note = '';
    if (v !== 'VERIFIED') {
      const r = await confirm({ title: `${v === 'REJECTED' ? 'Reject' : 'Suspend'} ${name}?`, body: v === 'SUSPENDED' ? 'The vendor stops seeing construction requirements. Their existing quotations and projects are kept.' : 'The vendor can update the profile and apply again.', reason: true, danger: true, confirmLabel: v === 'REJECTED' ? 'Reject' : 'Suspend' });
      if (!r) return;
      note = r;
    }
    if (await act.run(() => api.post(`/admin/construction/vendors/${vendorId}/verification`, { verification: v, note }))) { toast('Saved'); reload(); }
  };
  const toggleFeatured = async (vendorId: string, on: boolean) => {
    const s = settings.data;
    if (!s) return;
    const featuredVendorIds = on ? [...new Set([...s.featuredVendorIds, vendorId])] : s.featuredVendorIds.filter((x) => x !== vendorId);
    if (await act.run(() => api.put('/admin/construction/settings', strip({ ...s, featuredVendorIds })))) { toast(on ? 'Vendor featured on the construction page' : 'Removed from featured'); settings.reload(); reload(); }
  };
  return (
    <Card>
      <Tabs value={verification} onChange={setVerification} tabs={[{ id: 'PENDING', label: 'Waiting for approval' }, { id: 'VERIFIED', label: 'Approved' }, { id: 'REJECTED', label: 'Rejected' }, { id: 'SUSPENDED', label: 'Suspended' }, { id: '', label: 'All' }]} />
      {act.error && <ErrorBox message={act.error} />}
      <div className="mt-4">
        {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Skeleton as="table" /> : !data?.length ? <Empty title="No construction vendors here" /> : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Vendor</th><th>Services</th><th>Districts</th><th>Business</th><th>Construction</th><th className="text-right">Actions</th></tr></thead>
              <tbody>{data.map(({ profile: p, vendor: v, featured }) => (
                <tr key={p.id}>
                  <td><p className="font-medium">{v?.businessName ?? p.vendorId}</p><p className="text-xs text-slate-500">{p.headline} · {p.experienceYears} yrs</p>{featured && <Badge color="amber">Featured</Badge>}</td>
                  <td className="text-xs">{(p.services ?? []).map((s) => SERVICE_GROUP_LABELS[s]).join(', ')}</td>
                  <td className="max-w-48 truncate text-xs" title={p.serviceDistricts.join(', ')}>{p.serviceDistricts.join(', ')}</td>
                  <td>{v && <StatusBadge status={v.status} />}</td>
                  <td><StatusBadge status={p.verification} />{p.verificationNote && <p className="text-xs text-slate-500">{p.verificationNote}</p>}</td>
                  <td className="text-right whitespace-nowrap">
                    {p.verification !== 'VERIFIED' && <Button size="sm" variant="ghost" onClick={() => decide(p.vendorId, 'VERIFIED', v?.businessName ?? '')}>Approve</Button>}
                    {p.verification === 'PENDING' && <Button size="sm" variant="ghost" onClick={() => decide(p.vendorId, 'REJECTED', v?.businessName ?? '')}>Reject</Button>}
                    {p.verification === 'VERIFIED' && <Button size="sm" variant="ghost" onClick={() => toggleFeatured(p.vendorId, !featured)}>{featured ? 'Unfeature' : 'Feature'}</Button>}
                    {p.verification === 'VERIFIED' && <Button size="sm" variant="ghost" onClick={() => decide(p.vendorId, 'SUSPENDED', v?.businessName ?? '')}>Suspend</Button>}
                    {v && <Link to="/admin/vendors"><Button size="sm" variant="ghost">Business</Button></Link>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500">A vendor’s business must be verified on <Link className="underline" to="/admin/vendors">Vendor verification</Link> before it can be approved for construction.</p>
      {dialog}
    </Card>
  );
}

function ActivityTab() {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<{ items: { id: string; action: string; createdAt: string; actorEmail?: string; actorId: string; entity: string; entityId: string; details?: unknown }[]; total: number; page: number; pageSize: number }>(`/admin/construction/activity?page=${page}`);
  return (
    <Card>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="No activity yet" /> : (
        <>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Details</th></tr></thead>
              <tbody>{data.items.map((a) => (
                <tr key={a.id}>
                  <td className="text-xs whitespace-nowrap">{dateTime(a.createdAt)}</td>
                  <td className="text-xs">{a.actorEmail ?? a.actorId}</td>
                  <td><Badge color="navy">{a.action}</Badge></td>
                  <td className="text-xs">{a.entity}/{a.entityId}</td>
                  <td className="max-w-md truncate font-mono text-xs" title={JSON.stringify(a.details)}>{a.details ? JSON.stringify(a.details) : ''}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </Card>
  );
}
