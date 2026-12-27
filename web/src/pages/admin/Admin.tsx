import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Boxes, Building2, ClipboardList, DollarSign, ShieldCheck, ShoppingBag, Users } from 'lucide-react';
import { api, download, qs, uploadFile } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, dateTime, label, money } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, KeyValue, Modal, Notice, PageHeader, Pagination, Select, Stat, StatusBadge, Tabs, Textarea, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { SetPasswordDialog } from '../../components/password';
import { EmailServiceCard } from './EmailService';
import { ConstructionSettingsEditor } from '../construction/Admin';
import { CouponManager } from './Coupons';
import { ProductsTable } from '../vendor/Products';
import { OrdersTable } from '../account/Orders';
import { ROLES, ROLE_LABELS, type Role } from '@shared/roles';
import { VENDOR_STATUSES, type AuditLog, type Brand, type Category, type Organization, type Paginated, type PlatformSettings, type PublicUser, type UserStatus, type Vendor, type VendorDocument } from '@shared/types';

interface Summary { marketplace?: { orders: number; revenue: number; paid: number; commission: number; products: number; lowStock: number; outOfStock: number; vendors: number; pendingVendors: number; users: number; pendingUsers?: number; organizations: number; byStatus: Record<string, number>; salesByDay: [string, number][]; pendingProducts?: number; pendingPayments?: number; openTickets?: number; pendingOrgVerifications?: number }; procurement?: { requirements: number; open: number; awarded: number; bidsReceived: number; spend: number; savings: number } }

export function AdminOverview() {
  const { data, loading } = useApi<Summary>('/reports/summary');
  if (loading) return <Skeleton as="statsPage" />;
  const m = data?.marketplace;
  const p = data?.procurement;
  const max = Math.max(1, ...(m?.salesByDay.map((d) => d[1]) ?? [1]));
  return (
    <div>
      <PageHeader title="Admin dashboard" subtitle="Platform-wide overview" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Gross order value" value={money(m?.revenue ?? 0)} hint={`${money(m?.paid ?? 0)} paid`} icon={<DollarSign className="h-5 w-5" />} />
        <Stat label="Commission earned" value={money(m?.commission ?? 0)} hint="On delivered orders" icon={<DollarSign className="h-5 w-5" />} />
        <Stat label="Orders" value={m?.orders ?? 0} icon={<ShoppingBag className="h-5 w-5" />} />
        <Stat label="Users / organizations" value={`${m?.users ?? 0} / ${m?.organizations ?? 0}`} hint={<Link to="/admin/users?status=PENDING" className="text-brand-700">{m?.pendingUsers ?? 0} awaiting approval</Link>} icon={<Users className="h-5 w-5" />} />
        <Stat label="Vendors" value={m?.vendors ?? 0} hint={<Link to="/admin/vendors" className="text-brand-700">{m?.pendingVendors ?? 0} awaiting verification</Link>} icon={<ShieldCheck className="h-5 w-5" />} />
        <Stat label="Products" value={m?.products ?? 0} hint={`${m?.lowStock ?? 0} low · ${m?.outOfStock ?? 0} out of stock`} icon={<Boxes className="h-5 w-5" />} />
        <Stat label="Requirements" value={p?.requirements ?? 0} hint={`${p?.open ?? 0} open · ${p?.awarded ?? 0} awarded`} icon={<ClipboardList className="h-5 w-5" />} />
        <Stat label="Procurement spend" value={money(p?.spend ?? 0)} hint={`${(p?.savings ?? 0) >= 0 ? 'Saved' : 'Over'} ${money(Math.abs(p?.savings ?? 0))} vs estimates`} icon={<Building2 className="h-5 w-5" />} />
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {([['Listings awaiting approval', m?.pendingProducts, '/admin/products'], ['Payments awaiting confirmation', m?.pendingPayments, '/finance/payments'], ['Open tickets & disputes', m?.openTickets, '/admin/support'], ['Organizations awaiting verification', m?.pendingOrgVerifications, '/admin/organizations']] as const).map(([t, v, to]) => (
          <Link key={t} to={to} className="card flex items-center justify-between p-4 text-sm hover:shadow-md"><span className="text-slate-600">{t}</span><b className={v ? 'text-rose-700' : 'text-navy-900'}>{v ?? 0}</b></Link>
        ))}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Sales (last 14 active days)">
          {m?.salesByDay.length ? <div className="flex h-48 items-end gap-2" role="img" aria-label="Daily sales bar chart">{m.salesByDay.map(([d, v]) => <div key={d} className="flex flex-1 flex-col items-center gap-1"><div className="w-full rounded-t bg-brand-600" style={{ height: `${(v / max) * 160}px` }} title={`${d}: ${money(v)}`} /><span className="text-xs text-slate-500">{d.slice(5)}</span></div>)}</div> : <Empty title="No sales yet" />}
        </Card>
        <Card title="Orders by status"><ul className="space-y-2 text-sm">{Object.entries(m?.byStatus ?? {}).map(([k, v]) => <li key={k} className="flex items-center justify-between"><StatusBadge status={k} /><b>{v}</b></li>)}</ul></Card>
      </div>
    </div>
  );
}

const USER_TABS: [UserStatus | '', string][] = [['', 'All'], ['PENDING', 'Waiting for approval'], ['ACTIVE', 'Active'], ['REJECTED', 'Rejected'], ['SUSPENDED', 'Suspended']];
/** The questions asked before an admin changes someone's access. */
const ACCESS: Record<'APPROVE' | 'REJECT' | 'SUSPEND' | 'REACTIVATE', { status: UserStatus; title: string; body: string; button: string; done: string; danger?: boolean }> = {
  APPROVE: { status: 'ACTIVE', title: 'Approve', body: 'They can use the site straight away.', button: 'Approve', done: 'Approved' },
  REJECT: { status: 'REJECTED', title: 'Reject', body: 'They cannot use the site and will see your reason. You can still approve them later.', button: 'Reject', done: 'Sign-up rejected', danger: true },
  SUSPEND: { status: 'SUSPENDED', title: 'Suspend', body: 'They are signed out now and cannot sign in.', button: 'Suspend', done: 'Account suspended', danger: true },
  REACTIVATE: { status: 'ACTIVE', title: 'Reactivate', body: 'They can sign in again.', button: 'Reactivate', done: 'Account reactivated' },
};

export function AdminUsers() {
  const { user: me, config } = useAuth();
  const canSetPasswords = config?.authMode === 'local' && Boolean(me?.roles.includes('SUPER_ADMIN'));
  const [passwordFor, setPasswordFor] = useState<PublicUser | null>(null);
  const [sp, setSp] = useSearchParams();
  const status = USER_TABS.find(([s]) => s === sp.get('status'))?.[0] ?? '';
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const { data, loading, error, reload } = useApi<Paginated<PublicUser> & { waiting: number }>(`/admin/users${qs({ page, q, role, status })}`);
  const [edit, setEdit] = useState<PublicUser | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const change = async (u: PublicUser, what: keyof typeof ACCESS) => {
    const a = ACCESS[what];
    const reason = await confirm({ title: `${a.title} ${u.name}?`, body: a.body, reason: a.danger, danger: a.danger, confirmLabel: a.button });
    if (!reason) return;
    if (await act.run(() => api.post(`/admin/users/${u.id}/status`, { status: a.status, reason: a.danger ? reason : undefined }))) toast(a.done);
    reload();
  };
  return (
    <div>
      <PageHeader title="Users & roles" subtitle="New accounts can shop once their email is verified. Approve them here for the rest of the site. Role changes and suspensions sign the person out everywhere." />
      <Tabs<UserStatus | ''> value={status} onChange={(s) => { setSp(s ? { status: s } : {}); setPage(1); }} tabs={USER_TABS.map(([id, name]) => ({ id, label: id === 'PENDING' && data?.waiting ? <>{name} <span className="ml-1 rounded-full bg-accent-600 px-2 py-0.5 text-sm text-on-accent">{data.waiting}</span></> : name }))} />
      <Card>
        <div className="mb-4 flex flex-wrap gap-2"><Input placeholder="Search name or email" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="max-w-xs" aria-label="Search users" /><Select value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }} className="max-w-xs" aria-label="Filter by role"><option value="">All roles</option>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</Select></div>
        <ErrorBox message={error ?? act.error} onRetry={reload} />
        {loading ? <Skeleton as="table" /> : (
          <div className="overflow-x-auto">
            {!data?.items.length ? <Empty title={status === 'PENDING' ? 'Nobody is waiting for approval' : 'No users found'} /> : <table className="table-base"><thead><tr><th>User</th><th>Roles</th><th>Email verified</th><th>Joined</th><th>Status</th><th /></tr></thead>
              <tbody>{data?.items.map((u) => (
                <tr key={u.id}><td><p className="font-medium">{u.name}</p><p className="text-xs text-slate-500">{u.email}{u.phone ? ` · ${u.phone}` : ''}</p></td><td><div className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={r} color={r.includes('ADMIN') ? 'navy' : 'teal'}>{ROLE_LABELS[r]}</Badge>)}</div></td><td>{u.emailVerified ? 'Yes' : 'No'}</td><td className="text-xs whitespace-nowrap">{date(u.createdAt)}</td><td><StatusBadge status={u.status} />{u.status !== 'ACTIVE' && u.statusReason && <p className="mt-1 max-w-[220px] text-xs text-slate-500">{u.statusReason}</p>}</td>
                  <td><div className="flex justify-end gap-1 whitespace-nowrap">{u.id === me?.id && config?.authMode === 'local' && <Link to="/account/profile" className="text-sm font-semibold text-brand-700">Change my password</Link>}{u.id !== me?.id && <><Button size="sm" variant="ghost" onClick={() => { setEdit(u); setRoles(u.roles); }}>Roles</Button>{canSetPasswords && <Button size="sm" variant="ghost" onClick={() => setPasswordFor(u)}>Password</Button>}{(u.status === 'ACTIVE' ? ['SUSPEND'] as const : u.status === 'SUSPENDED' ? ['REACTIVATE'] as const : u.status === 'REJECTED' ? ['APPROVE'] as const : ['REJECT', 'APPROVE'] as const).map((w) => <Button key={w} size="sm" variant={w === 'APPROVE' ? 'primary' : 'ghost'} onClick={() => change(u, w)}>{ACCESS[w].button}</Button>)}</>}</div></td></tr>
              ))}</tbody>
            </table>}
            {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
          </div>
        )}
      </Card>
      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} title={`Roles — ${edit?.name}`} footer={<Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.patch(`/admin/users/${edit!.id}/roles`, { roles })); if (ok) { toast('Roles updated'); setEdit(null); reload(); } }}>Save roles</Button>}>
        <div className="grid grid-cols-2 gap-2">{ROLES.map((r) => <label key={r} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={roles.includes(r)} onChange={(e) => setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))} />{ROLE_LABELS[r]}</label>)}</div>
        <ErrorBox message={act.error} />
      </Modal>
      {passwordFor && <SetPasswordDialog user={passwordFor} onClose={() => setPasswordFor(null)} />}
      {dialog}
    </div>
  );
}

export function AdminOrgs() {
  const { can } = useAuth();
  const [verification, setVerification] = useState('');
  const { data, loading, error, reload } = useApi<Organization[]>(`/orgs${qs({ verification })}`);
  const [view, setView] = useState<Organization | null>(null);
  const [note, setNote] = useState('');
  const act = useAction();
  const toast = useToast();
  const decide = async (decision: 'VERIFIED' | 'REJECTED') => {
    const ok = await act.run(() => api.post(`/orgs/${view!.id}/verification/decision`, { decision, note: note || undefined }));
    if (ok) { toast(decision === 'VERIFIED' ? 'Organization verified' : 'Verification rejected'); setView(null); setNote(''); reload(); }
  };
  return (
    <div>
      <PageHeader title="Organizations" subtitle="Organizations submit registration documents to get a verified badge. Verification is a manual check of the uploaded documents." />
      <Tabs value={verification} onChange={setVerification} tabs={[{ id: '', label: 'All' }, { id: 'SUBMITTED', label: 'Awaiting verification' }, { id: 'VERIFIED', label: 'Verified' }, { id: 'UNVERIFIED', label: 'Unverified' }, { id: 'REJECTED', label: 'Rejected' }]} />
      <Card>{error ? <ErrorBox message={error} onRetry={reload} /> : loading ? <Skeleton as="table" /> : !data?.length ? <Empty title="No organizations" /> : (
        <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Name</th><th>Type</th><th>Location</th><th>Contact</th><th>Departments</th><th className="text-right">Total budget</th><th>Verification</th><th /></tr></thead>
          <tbody>{data.map((o) => <tr key={o.id}><td className="font-medium">{o.name}<p className="text-xs text-slate-500">PAN/VAT {o.panVat ?? '—'}</p></td><td>{label(o.type)}</td><td className="text-xs">{[o.municipality, o.district, o.province].filter(Boolean).join(', ') || o.address}</td><td className="text-xs">{o.contactPerson ?? '—'}<br />{o.email}</td><td>{o.departments.length}</td><td className="text-right">{money(o.departments.reduce((s, d) => s + d.budget, 0))}</td><td><StatusBadge status={o.verificationStatus ?? 'UNVERIFIED'} /></td><td><Button size="sm" variant="ghost" onClick={() => { setView(o); setNote(''); }}>{o.verificationStatus === 'SUBMITTED' && can('vendor:verify') ? 'Review' : 'View'}</Button></td></tr>)}</tbody>
        </table></div>
      )}</Card>
      <Modal open={Boolean(view)} onClose={() => setView(null)} title={view?.name ?? ''} wide>
        {view && <div className="space-y-4">
          <KeyValue items={[['Type', label(view.type)], ['Registration no.', view.registrationNumber ?? '—'], ['PAN/VAT', view.panVat ?? '—'], ['Contact person', view.contactPerson ?? '—'], ['Email', view.email], ['Phone', view.phone ?? '—'], ['Address', [view.ward ? `Ward ${view.ward}` : '', view.municipality, view.district, view.province].filter(Boolean).join(', ') || view.address], ['Verification', <StatusBadge key="v" status={view.verificationStatus ?? 'UNVERIFIED'} />], ...(view.verificationNote ? [['Last note', view.verificationNote] as [string, string]] : [])]} />
          <div><p className="label">Documents</p>{view.documents?.length ? <ul className="space-y-1 text-sm">{view.documents.map((d) => <li key={d.fileId}><button className="text-brand-700 hover:underline" onClick={() => download(`/files/${d.fileId}`, d.fileName)}>{label(d.type)} — {d.fileName}</button></li>)}</ul> : <p className="text-sm text-slate-500">No documents submitted.</p>}</div>
          {view.verificationStatus === 'SUBMITTED' && can('vendor:verify') && <>
            <Field label="Note to the organization" hint="Required when rejecting."><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <ErrorBox message={act.error} />
            <div className="flex gap-2"><Button variant="accent" busy={act.busy} onClick={() => decide('VERIFIED')}>Verify</Button><Button variant="secondary" busy={act.busy} onClick={() => decide('REJECTED')}>Reject</Button></div>
          </>}
        </div>}
      </Modal>
    </div>
  );
}

const WAITING = 'SUBMITTED,UNDER_REVIEW,DOCUMENTS_REQUESTED';

export function AdminVendors() {
  const [status, setStatus] = useState(WAITING);
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<Paginated<Vendor & { ownerEmailVerified?: boolean }>>(`/vendors${qs({ status, page })}`);
  const [view, setView] = useState<string | null>(null);
  const detail = useApi<{ vendor: Vendor; documents: VendorDocument[] }>(view ? `/vendors/${view}` : null);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const setVendorStatus = async (v: Vendor, next: string) => {
    const needReason = ['REJECTED', 'SUSPENDED', 'DOCUMENTS_REQUESTED'].includes(next);
    const reason = await confirm({ title: `${next === 'DOCUMENTS_REQUESTED' ? 'Request documents from' : label(next) + ':'} ${v.businessName}?`, body: next === 'DOCUMENTS_REQUESTED' ? 'List exactly which documents are missing or unclear. The vendor can upload them and resubmit.' : 'The vendor will be notified by email and in-app.', reason: needReason, danger: ['REJECTED', 'SUSPENDED'].includes(next) });
    if (!reason) return;
    const ok = await act.run(() => api.post(`/vendors/${v.id}/status`, { status: next, reason: reason === 'ok' ? undefined : reason }));
    if (ok) { toast(`Vendor ${label(next).toLowerCase()}`); reload(); detail.reload(); }
  };
  const actions: Record<string, string[]> = { SUBMITTED: ['UNDER_REVIEW', 'VERIFIED', 'DOCUMENTS_REQUESTED', 'REJECTED'], UNDER_REVIEW: ['VERIFIED', 'DOCUMENTS_REQUESTED', 'REJECTED'], DOCUMENTS_REQUESTED: ['REJECTED'], VERIFIED: ['SUSPENDED'], SUSPENDED: ['VERIFIED'] };
  const actionLabel = (n: string) => (n === 'UNDER_REVIEW' ? 'Start review' : n === 'VERIFIED' ? 'Verify' : n === 'DOCUMENTS_REQUESTED' ? 'Request documents' : label(n));
  return (
    <div>
      <PageHeader title="Vendor verification" subtitle="Only verified vendors may list products and take part in official bidding by default." />
      <Tabs value={status} onChange={(s) => { setStatus(s); setPage(1); }} tabs={[{ id: WAITING, label: 'Waiting for decision' }, ...VENDOR_STATUSES.map((s) => ({ id: s as string, label: s === 'DRAFT' ? 'Not submitted (drafts)' : label(s) })), { id: '', label: 'All' }]} />
      {status === 'DRAFT' && <Notice>Drafts were saved but not sent. The applicant must verify their email, upload a document and press Submit for verification before you can decide.</Notice>}
      <Card>
        <ErrorBox message={error ?? act.error} onRetry={reload} />
        {loading ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="No vendors in this state" /> : (
          <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Business</th><th>Registration</th><th>Categories</th><th>Service areas</th><th>Updated</th><th>Status</th><th /></tr></thead>
            <tbody>{data.items.map((v) => <tr key={v.id}><td><button className="font-medium text-navy-900 hover:text-brand-700" onClick={() => setView(v.id)}>{v.businessName}</button><p className="text-xs text-slate-500">{v.ownerName} · {v.email}</p></td><td className="text-xs">{v.registrationNumber}<br />PAN {v.panVat ?? '—'}</td><td className="text-xs">{v.categories.length}</td><td className="text-xs">{v.serviceAreas.join(', ')}</td><td className="text-xs">{dateTime(v.updatedAt)}</td><td><StatusBadge status={v.status} />{v.status === 'DRAFT' && <p className="mt-1 text-xs text-slate-500">Not sent yet{v.ownerEmailVerified === false ? ' · email not verified' : ''}</p>}</td><td className="space-x-1 whitespace-nowrap">{actions[v.status]?.map((n) => <Button key={n} size="sm" variant={n === 'VERIFIED' ? 'accent' : n === 'REJECTED' || n === 'SUSPENDED' ? 'secondary' : 'primary'} onClick={() => setVendorStatus(v, n)}>{actionLabel(n)}</Button>)}</td></tr>)}</tbody>
          </table></div>
        )}
        {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </Card>
      <Modal open={Boolean(view)} onClose={() => setView(null)} title={detail.data?.vendor.businessName ?? 'Vendor'} wide>
        {detail.loading ? <Skeleton as="lines" n={6} /> : detail.data && <div className="space-y-4">
          <KeyValue items={[['Status', <StatusBadge key="s" status={detail.data.vendor.status} />], ['Owner', detail.data.vendor.ownerName], ['Representative', detail.data.vendor.authorizedRepresentative], ['Email', detail.data.vendor.email], ['Phone', detail.data.vendor.phone], ['Business type', detail.data.vendor.vendorType ? label(detail.data.vendor.vendorType) : '—'], ['Location', [detail.data.vendor.municipality, detail.data.vendor.district, detail.data.vendor.province].filter(Boolean).join(', ') || '—'], ['Address', detail.data.vendor.address], ...(detail.data.vendor.statusReason ? [['Last review note', detail.data.vendor.statusReason] as [string, string]] : []),['Registration no.', detail.data.vendor.registrationNumber], ['PAN/VAT', detail.data.vendor.panVat], ['Brands', detail.data.vendor.brands.join(', ')], ['Service areas', detail.data.vendor.serviceAreas.join(', ')], ['Bank', detail.data.vendor.bankDetails ? `${detail.data.vendor.bankDetails.bankName} ${detail.data.vendor.bankDetails.accountNumberMasked}` : '—'], ['Years in business', detail.data.vendor.yearsInBusiness]]} />
          <div><p className="label">Documents</p>{detail.data.documents.length ? <ul className="space-y-1 text-sm">{detail.data.documents.map((d) => <li key={d.id}><button className="text-brand-700 hover:underline" onClick={() => download(`/files/${d.fileId}`, d.fileName)}>{d.type} — {d.fileName}</button></li>)}</ul> : <p className="text-sm text-slate-500">No documents uploaded{detail.data.vendor.sample ? ' (sample vendor)' : ''}.</p>}</div>
          <div className="flex gap-2">{actions[detail.data.vendor.status]?.map((n) => <Button key={n} size="sm" onClick={() => setVendorStatus(detail.data!.vendor, n)}>{actionLabel(n)}</Button>)}</div>
        </div>}
      </Modal>
      {dialog}
    </div>
  );
}

export function AdminCatalog() {
  const cats = useApi<Category[]>('/categories');
  const brands = useApi<Brand[]>('/brands');
  const [cat, setCat] = useState({ name: '', parentId: '' });
  const [brand, setBrand] = useState('');
  const [editCat, setEditCat] = useState<{ id: string; name: string; parentId: string; sortOrder: number; description: string; active: boolean; featured: boolean; recommendToBuyers: boolean; recommendToSellers: boolean; imageFileId: string } | null>(null);
  const act = useAction();
  const toast = useToast();
  const all = cats.data ?? [];
  const bySort = (a: Category, b: Category) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name);
  const ordered = all.filter((c) => !c.parentId).sort(bySort).flatMap((t) => [t, ...all.filter((c) => c.parentId === t.id).sort(bySort)]);
  return (
    <div>
      <PageHeader title="Categories, brands & coupons" />
      <ErrorBox message={act.error} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Categories">
          <ul className="mb-4 max-h-[480px] space-y-1 overflow-y-auto text-sm">{ordered.map((c) => <li key={c.id} className={`flex items-center justify-between gap-2 ${c.parentId ? 'pl-4 text-slate-600' : 'font-medium'}`}><span className="truncate">{c.sortOrder ?? '–'}. {c.name}{c.active === false && <span className="ml-2 text-xs font-normal text-rose-700">hidden</span>}{c.featured && <span className="ml-2 text-xs font-normal text-brand-700">featured</span>}</span><span className="flex shrink-0 gap-2"><button className="text-xs text-brand-700" onClick={() => setEditCat({ id: c.id, name: c.name, parentId: c.parentId ?? '', sortOrder: c.sortOrder ?? 0, description: c.description ?? '', active: c.active !== false, featured: Boolean(c.featured), recommendToBuyers: c.recommendToBuyers !== false, recommendToSellers: c.recommendToSellers !== false, imageFileId: c.imageFileId ?? '' })}>edit</button><button className="text-xs text-rose-600" onClick={async () => { const ok = await act.run(() => api.delete(`/categories/${c.id}`)); if (ok) { cats.reload(); toast('Category deleted'); } }}>delete</button></span></li>)}</ul>
          <div className="space-y-2"><Input placeholder="New category" value={cat.name} onChange={(e) => setCat({ ...cat, name: e.target.value })} /><Select value={cat.parentId} onChange={(e) => setCat({ ...cat, parentId: e.target.value })}><option value="">Top level</option>{cats.data?.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.id}>Under {c.name}</option>)}</Select><Button size="sm" onClick={async () => { const ok = await act.run(() => api.post('/categories', { name: cat.name, parentId: cat.parentId || undefined })); if (ok) { setCat({ name: '', parentId: '' }); cats.reload(); toast('Category added'); } }}>Add category</Button></div>
        </Card>
        <Card title="Brands">
          <div className="mb-4 flex flex-wrap gap-1">{brands.data?.map((b) => <Badge key={b.id} color="teal">{b.name}</Badge>)}</div>
          <div className="flex gap-2"><Input placeholder="New brand" value={brand} onChange={(e) => setBrand(e.target.value)} /><Button size="sm" onClick={async () => { const ok = await act.run(() => api.post('/brands', { name: brand })); if (ok) { setBrand(''); brands.reload(); } }}>Add</Button></div>
        </Card>
      </div>
      <CouponManager />
      <Modal open={Boolean(editCat)} onClose={() => setEditCat(null)} title="Edit category" footer={<Button busy={act.busy} onClick={async () => { const c = editCat!; const ok = await act.run(() => api.put(`/categories/${c.id}`, { name: c.name, parentId: c.parentId || undefined, sortOrder: c.sortOrder, description: c.description || undefined, active: c.active, featured: c.featured, recommendToBuyers: c.recommendToBuyers, recommendToSellers: c.recommendToSellers, imageFileId: c.imageFileId })); if (ok) { toast('Category saved'); setEditCat(null); cats.reload(); } }}>Save</Button>}>
        {editCat && <div className="space-y-3">
          <Field label="Name"><Input value={editCat.name} onChange={(e) => setEditCat({ ...editCat, name: e.target.value })} /></Field>
          <Field label="Parent"><Select value={editCat.parentId} onChange={(e) => setEditCat({ ...editCat, parentId: e.target.value })}><option value="">Top level</option>{all.filter((c) => !c.parentId && c.id !== editCat.id).sort(bySort).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Display order" hint="Lower numbers are shown first in menus and on the home page."><Input type="number" min={0} value={editCat.sortOrder} onChange={(e) => setEditCat({ ...editCat, sortOrder: Number(e.target.value) })} /></Field>
          <Field label="Description"><Textarea rows={2} value={editCat.description} onChange={(e) => setEditCat({ ...editCat, description: e.target.value })} /></Field>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            {([['active', 'Visible to shoppers'], ['featured', 'Featured (shown first)'], ['recommendToBuyers', 'Recommend to buyers'], ['recommendToSellers', 'Recommend to sellers']] as const).map(([k, text]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={editCat[k]} onChange={(e) => setEditCat({ ...editCat, [k]: e.target.checked })} />{text}</label>)}
          </div>
          <div><span className="label">Image</span><div className="flex items-center gap-3">{editCat.imageFileId && <img src={`/api/files/${editCat.imageFileId}`} alt="" className="h-16 w-24 rounded-lg object-cover" />}<input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Category image" className="text-sm" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const up = await act.run(() => uploadFile(file, 'PUBLIC')); if (up) setEditCat((x) => x && { ...x, imageFileId: up.id }); e.target.value = ''; }} />{editCat.imageFileId && <button type="button" className="text-xs text-rose-600" onClick={() => setEditCat({ ...editCat, imageFileId: '' })}>Remove</button>}</div></div>
          <ErrorBox message={act.error} />
        </div>}
      </Modal>
    </div>
  );
}

export function AdminProducts() {
  return <div><PageHeader title="Products & inventory" subtitle="All marketplace listings across vendors." /><ProductsTable mine={false} /></div>;
}
export function AdminOrders() {
  return <div><PageHeader title="All orders" /><OrdersTable scope="all" /></div>;
}

interface Outbox { smtpConfigured: boolean; smsConfigured: boolean; counts: Record<string, number>; recent: { id: string; status: string; channel: string; subject: string; error?: string; createdAt: string }[] }

function OutboxCard() {
  const { data, loading, error, reload } = useApi<Outbox>('/admin/outbox');
  return (
    <Card title="Email / SMS delivery" actions={<Button size="sm" variant="ghost" onClick={reload}>Refresh</Button>}>
      <ErrorBox message={error} onRetry={reload} />
      {loading ? <Skeleton as="lines" n={4} /> : data && <div className="space-y-3 text-sm">
        <div className="flex flex-wrap gap-2">
          <Badge color={data.smtpConfigured ? 'green' : 'amber'}>Email: {data.smtpConfigured ? 'connected' : 'not connected'}</Badge>
          <Badge color="amber">SMS: no provider connected</Badge>
          {Object.entries(data.counts).map(([k, v]) => <Badge key={k} color={k === 'SENT' ? 'green' : k === 'FAILED' ? 'red' : 'gray'}>{label(k)}: {v}</Badge>)}
        </div>
        {!data.smtpConfigured && <Notice>Emails stay queued until an email service is connected in <Link to="/admin/settings" className="font-semibold underline">System settings</Link>.</Notice>}
        {data.recent.length ? <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Queued</th><th>Channel</th><th>Subject</th><th>Status</th></tr></thead><tbody>{data.recent.map((o) => <tr key={o.id}><td className="text-xs whitespace-nowrap">{dateTime(o.createdAt)}</td><td className="text-xs">{o.channel}</td><td className="max-w-xs truncate" title={o.error}>{o.subject}{o.error && <p className="text-xs text-rose-600">{o.error}</p>}</td><td><StatusBadge status={o.status} /></td></tr>)}</tbody></table></div> : <Empty title="Outbox is empty" />}
      </div>}
    </Card>
  );
}

export function AdminNotifications() {
  const { can } = useAuth();
  const [f, setF] = useState({ title: '', body: '', role: '' });
  const act = useAction();
  const toast = useToast();
  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="Notifications" subtitle="In-app announcements are delivered immediately. Email is sent once an email service is connected; SMS and push have no provider connected." />
      {can('settings:manage') && <OutboxCard />}
      <Card title="Broadcast announcement">
        <div className="space-y-3">
          <Field label="Audience"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="">All users</option>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</Select></Field>
          <Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Message"><Textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
          <Notice>Never include confidential bid details in announcements.</Notice>
          <ErrorBox message={act.error} />
          <Button busy={act.busy} onClick={async () => { const r = await act.run(() => api.post<{ sent: number }>('/admin/broadcast', { ...f, role: f.role || undefined })); if (r) { toast(`Sent to ${r.sent} users`); setF({ title: '', body: '', role: '' }); } }}>Send</Button>
        </div>
      </Card>
    </div>
  );
}

export function AdminAudit() {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ action: '', actor: '', entityId: '' });
  const { data, loading, error, reload } = useApi<Paginated<AuditLog>>(`/admin/audit-logs${qs({ page, ...filters, pageSize: 25 })}`);
  return (
    <div>
      <PageHeader title="Audit logs" subtitle="Immutable record of security-relevant and business actions. There is no API to edit or delete entries." />
      <Card>
        <div className="mb-4 flex flex-wrap gap-2">
          <Input placeholder="Action prefix (e.g. bid.)" value={filters.action} onChange={(e) => { setFilters({ ...filters, action: e.target.value }); setPage(1); }} className="max-w-xs" aria-label="Action" />
          <Input placeholder="Actor email" value={filters.actor} onChange={(e) => { setFilters({ ...filters, actor: e.target.value }); setPage(1); }} className="max-w-xs" aria-label="Actor" />
          <Input placeholder="Entity ID" value={filters.entityId} onChange={(e) => { setFilters({ ...filters, entityId: e.target.value }); setPage(1); }} className="max-w-xs" aria-label="Entity ID" />
        </div>
        <ErrorBox message={error} onRetry={reload} />
        {loading ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="No log entries" /> : (
          <div className="overflow-x-auto">
            <table className="table-base"><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Entity</th><th>Details</th><th>IP</th></tr></thead>
              <tbody>{data.items.map((a) => <tr key={a.id}><td className="text-xs whitespace-nowrap">{dateTime(a.createdAt)}</td><td className="text-xs">{a.actorEmail ?? a.actorId}</td><td><Badge color="navy">{a.action}</Badge></td><td className="text-xs">{a.entity}/{a.entityId}</td><td className="max-w-md truncate font-mono text-xs" title={JSON.stringify(a.details)}>{a.details ? JSON.stringify(a.details) : ''}</td><td className="text-xs">{a.ip}</td></tr>)}</tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
        )}
      </Card>
    </div>
  );
}

export function AdminSettings() {
  const { can, user } = useAuth();
  const { data, loading, error, reload } = useApi<PlatformSettings>('/admin/settings');
  const [s, setS] = useState<PlatformSettings | null>(null);
  const act = useAction();
  const toast = useToast();
  useEffect(() => { if (data) setS(data); }, [data]);
  if (loading || !s) return error ? <ErrorBox message={error} onRetry={reload} /> : <Skeleton as="formPage" />;
  const editable = can('settings:manage');
  const w = s.defaultWeights;
  const total = w.price + w.technical + w.warranty + w.delivery + w.experience;
  return (
    <div className="max-w-4xl">
      <PageHeader title="System settings" subtitle={editable ? 'Changes are audit-logged.' : 'Read-only: only super admins can change settings.'} />
      {user?.roles.includes('SUPER_ADMIN') && <EmailServiceCard />}
      <fieldset disabled={!editable} className="space-y-6">
        <Card title="Brand" actions={user?.roles.includes('SUPER_ADMIN') && <Link to="/admin/theme" className="more">Change site theme</Link>}>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Platform name"><Input value={s.platformName} onChange={(e) => setS({ ...s, platformName: e.target.value })} /></Field>
            <Field label="Tagline" className="md:col-span-2"><Input value={s.tagline} onChange={(e) => setS({ ...s, tagline: e.target.value })} /></Field>
            <Field label="Currency"><Input value={s.currency} maxLength={3} onChange={(e) => setS({ ...s, currency: e.target.value.toUpperCase() })} /></Field>
            <Field label="Marketplace commission %"><Input type="number" value={s.commissionPercent} onChange={(e) => setS({ ...s, commissionPercent: Number(e.target.value) })} /></Field>
          </div>
        </Card>
        <Card title="Shipping">
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Standard fee"><Input type="number" value={s.shipping.standard} onChange={(e) => setS({ ...s, shipping: { ...s.shipping, standard: Number(e.target.value) } })} /></Field>
            <Field label="Express fee"><Input type="number" value={s.shipping.express} onChange={(e) => setS({ ...s, shipping: { ...s.shipping, express: Number(e.target.value) } })} /></Field>
            <Field label="Free standard shipping over"><Input type="number" value={s.shipping.freeOver} onChange={(e) => setS({ ...s, shipping: { ...s.shipping, freeOver: Number(e.target.value) } })} /></Field>
          </div>
        </Card>
        <Card title="Procurement defaults">
          <div className="grid gap-4 sm:grid-cols-5">{(['price', 'technical', 'warranty', 'delivery', 'experience'] as const).map((k) => <Field key={k} label={`${k} %`}><Input type="number" value={w[k]} onChange={(e) => setS({ ...s, defaultWeights: { ...w, [k]: Number(e.target.value) } })} /></Field>)}</div>
          <p className={`mt-1 text-sm ${total === 100 ? 'text-emerald-700' : 'text-rose-600'}`}>Total {total}%</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="'Closing soon' window (hours)"><Input type="number" value={s.closingSoonHours} onChange={(e) => setS({ ...s, closingSoonHours: Number(e.target.value) })} /></Field>
            <Field label="Award approval threshold (NPR)" hint="Awards above NPR 1,000,000 for organizations need two approval levels."><Input type="number" value={s.awardApprovalThreshold} onChange={(e) => setS({ ...s, awardApprovalThreshold: Number(e.target.value) })} /></Field>
          </div>
        </Card>
        <Card title="Tax, listings & returns">
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Default VAT %" hint="Nepal VAT is 13%."><Input type="number" min={0} max={30} value={s.vatPercent} onChange={(e) => setS({ ...s, vatPercent: Number(e.target.value) })} /></Field>
            <Field label="Return window (days)"><Input type="number" min={0} max={60} value={s.returnWindowDays} onChange={(e) => setS({ ...s, returnWindowDays: Number(e.target.value) })} /></Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={s.productApprovalRequired} onChange={(e) => setS({ ...s, productApprovalRequired: e.target.checked })} />New listings need admin approval</label>
          </div>
        </Card>
        <Card title="Bank transfer details">
          <Field label="Account customers pay into" hint="Shown at checkout and on the order page to customers who choose Bank Transfer. Include bank, branch, account name and account number.">
            <Textarea rows={4} maxLength={1000} value={s.bankTransferDetails ?? ''} onChange={(e) => setS({ ...s, bankTransferDetails: e.target.value })} placeholder={'Bank: …\nBranch: …\nAccount name: …\nAccount number: …'} />
          </Field>
          {!s.bankTransferDetails?.trim() && s.paymentMethods.BANK_TRANSFER.enabled && <p className="mt-2 text-sm text-amber-700">Bank Transfer is enabled but no account details are set: customers will be told to contact support.</p>}
        </Card>
        <Card title="Online payment time limit">
          <Field label="Cancel unpaid eSewa / Khalti orders after (minutes)" hint="Between 15 and 1440. Every 5 minutes the server asks the gateway about older unpaid checkouts. It cancels the order and releases the stock only when the gateway confirms the payment was not made; if the gateway says it was paid, the order is marked paid instead. Payments still unresolved after a day are sent to finance to check.">
            <Input type="number" min={15} max={1440} value={s.onlinePaymentExpiryMinutes ?? 30} onChange={(e) => setS({ ...s, onlinePaymentExpiryMinutes: Number(e.target.value) })} />
          </Field>
        </Card>
        <Card title="Platform fees">
          <p className="mb-3 text-xs text-slate-500">Fees are shown to sellers, vendors and buyers before they confirm. Set a fee to 0 to switch it off. Fees are displayed to users before they list, post or quote, and the award fee is written into purchase-order terms. There is no billing integration: nothing is charged automatically.</p>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Listing fee (NPR per product)"><Input type="number" min={0} value={s.fees.listingFee} onChange={(e) => setS({ ...s, fees: { ...s.fees, listingFee: Number(e.target.value) } })} /></Field>
            <Field label="Procurement service fee %"><Input type="number" min={0} max={20} step="0.1" value={s.fees.procurementServiceFeePercent} onChange={(e) => setS({ ...s, fees: { ...s.fees, procurementServiceFeePercent: Number(e.target.value) } })} /></Field>
            <Field label="Award fee % (charged to winning vendor)"><Input type="number" min={0} max={20} step="0.1" value={s.fees.awardFeePercent} onChange={(e) => setS({ ...s, fees: { ...s.fees, awardFeePercent: Number(e.target.value) } })} /></Field>
            <Field label="Seller subscription (NPR / month)"><Input type="number" min={0} value={s.fees.sellerSubscriptionMonthly} onChange={(e) => setS({ ...s, fees: { ...s.fees, sellerSubscriptionMonthly: Number(e.target.value) } })} /></Field>
            <Field label="Vendor subscription (NPR / month)"><Input type="number" min={0} value={s.fees.vendorSubscriptionMonthly} onChange={(e) => setS({ ...s, fees: { ...s.fees, vendorSubscriptionMonthly: Number(e.target.value) } })} /></Field>
          </div>
        </Card>
        <Card title="Notifications & support contacts">
          <div className="grid gap-4 md:grid-cols-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.notifications.email} onChange={(e) => setS({ ...s, notifications: { ...s.notifications, email: e.target.checked } })} />Send email notifications</label>
            <label className="flex items-center gap-2 text-sm text-slate-500"><input type="checkbox" checked={s.notifications.sms} disabled title="No SMS provider is connected" onChange={() => undefined} />SMS (no provider connected)</label>
            <span />
            <Field label="Support email"><Input type="email" value={s.support.email} onChange={(e) => setS({ ...s, support: { ...s.support, email: e.target.value } })} /></Field>
            <Field label="Support phone"><Input value={s.support.phone} onChange={(e) => setS({ ...s, support: { ...s.support, phone: e.target.value } })} /></Field>
            <Field label="Support hours"><Input value={s.support.hours} onChange={(e) => setS({ ...s, support: { ...s.support, hours: e.target.value } })} /></Field>
          </div>
        </Card>
        <Card title="Home page banners"><p className="text-sm text-slate-600">Banners moved to <Link to="/admin/homepage/banners" className="font-semibold text-brand-700">Banner Management</Link>.</p></Card>
        <Card title="Policies">
          <p className="mb-3 text-xs text-slate-500">Shown on the public Terms, Privacy and Returns pages. Plain text; blank lines start new paragraphs. Have these reviewed by a lawyer before launch.</p>
          <div className="space-y-3">
            {(['terms', 'privacy', 'returns'] as const).map((k) => <Field key={k} label={k === 'terms' ? 'Terms of use' : k === 'privacy' ? 'Privacy policy' : 'Returns & refunds policy'}><Textarea rows={6} value={s.policies[k]} onChange={(e) => setS({ ...s, policies: { ...s.policies, [k]: e.target.value } })} /></Field>)}
          </div>
        </Card>
        <Card title="Payment methods">
          <ul className="space-y-2">{Object.entries(s.paymentMethods).map(([k, m]) => (
            <li key={k} className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-sm">
              <span><b>{m.label}</b>{!m.configured && <span className="ml-2 text-xs text-slate-500">Needs gateway credentials + adapter implementation</span>}</span>
              <label className="flex items-center gap-2"><input type="checkbox" checked={m.enabled} disabled={!m.configured} onChange={(e) => setS({ ...s, paymentMethods: { ...s.paymentMethods, [k]: { ...m, enabled: e.target.checked } } })} />Enabled</label>
            </li>
          ))}</ul>
        </Card>
        <ErrorBox message={act.error} />
        {editable && <Button busy={act.busy} disabled={total !== 100} onClick={async () => { const ok = await act.run(() => api.put('/admin/settings', { ...s, paymentMethods: Object.fromEntries(Object.entries(s.paymentMethods).map(([k, m]) => [k, { enabled: m.enabled }])) })); if (ok) toast('Settings saved'); }}>Save settings</Button>}
      </fieldset>
      {can('construction:manage') && (
        <section className="mt-10 space-y-3">
          <h2 className="text-[26px] font-bold text-navy-900">Construction marketplace: banner and navigation tab</h2>
          <p className="text-sm text-slate-500">Upload the construction banner, set its text and button, and manage the Construction tab. Changes are saved in the database and published immediately. Service categories and featured vendors are under <Link className="text-brand-700 underline" to="/admin/construction?tab=landing">Construction management</Link>.</p>
          <ConstructionSettingsEditor compact />
        </section>
      )}
    </div>
  );
}
