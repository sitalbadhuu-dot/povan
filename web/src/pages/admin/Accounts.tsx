// Account & Role Management: accounts and their capabilities, applications, and what each role and dashboard offers.
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, download, qs } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, dateTime } from '../../lib/format';
import { CapabilityBadge } from '../../components/capabilities';
import { Badge, Button, Card, Empty, ErrorBox, Input, Modal, Notice, PageHeader, Pagination, Select, StatusBadge, Tabs, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { APPLICATION_LABELS, BUYER_FEATURES, BUYER_SECTIONS, MODULE_INFO, MODULES, SELLER_FEATURES, SELLER_SECTIONS, type AccountControl, type ApplicationStatus, type CapabilityView, type DashboardFeature, type ModuleKey } from '@shared/accounts';
import { SERVICE_GROUP_LABELS, type ServiceGroup } from '@shared/constructionMarket';
import { ROLE_LABELS, type Role } from '@shared/roles';
import type { Paginated, PublicUser } from '@shared/types';

type Tab = 'accounts' | 'applications' | 'modules' | 'dashboards' | 'recommendations';
export default function AdminAccounts() {
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as Tab) || 'accounts';
  return (
    <div>
      <PageHeader title="Account & Role Management" subtitle="One account per person. Switching something off or suspending it never deletes orders, products, quotations or finance records." />
      <Tabs<Tab> value={tab} onChange={(t) => setSp({ tab: t })} tabs={[{ id: 'accounts', label: 'Accounts' }, { id: 'applications', label: 'Applications' }, { id: 'modules', label: 'Modules & roles' }, { id: 'dashboards', label: 'Dashboards' }, { id: 'recommendations', label: 'Recommendations' }]} />
      {tab === 'accounts' ? <Accounts /> : tab === 'applications' ? <Applications /> : <Control tab={tab} />}
    </div>
  );
}

// ── Accounts ─────────────────────────────────────────────
type CapRow = Pick<CapabilityView, 'key' | 'label' | 'status'>;
interface AccountRow { id: string; name: string; email: string; roles: Role[]; status: string; createdAt: string; businessName?: string; application: ApplicationStatus; capabilities: CapRow[] }
function Accounts() {
  const [f, setF] = useState({ q: '', filter: '' });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const { data, loading, error, reload } = useApi<Paginated<AccountRow>>(`/admin/accounts${qs({ ...f, page, pageSize: 20 })}`);
  return (
    <Card>
      <div className="mb-4 flex flex-wrap gap-2">
        <Input value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setPage(1); }} placeholder="Name, email, phone or business" aria-label="Search accounts" className="max-w-xs" />
        <Select value={f.filter} onChange={(e) => { setF({ ...f, filter: e.target.value }); setPage(1); }} aria-label="Filter accounts" className="max-w-[220px]"><option value="">All accounts</option><option value="BUYERS">Buyers only</option><option value="SELLERS">Approved sellers</option><option value="SUSPENDED">Anything suspended</option><option value="STAFF">Platform staff</option></Select>
      </div>
      <ErrorBox message={error} onRetry={reload} />
      {loading && !data ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="No accounts found" /> : (
        <div className="overflow-x-auto"><table className="table-base min-w-[760px]"><thead><tr><th>Account</th><th>Roles</th><th>Active capabilities</th><th>Seller application</th><th>Status</th><th /></tr></thead>
          <tbody>{data.items.map((u) => <tr key={u.id}>
            <td><b className="text-navy-900">{u.name}</b><p className="text-xs text-slate-500">{u.email}{u.businessName ? ` · ${u.businessName}` : ''}</p></td>
            <td className="text-xs">{u.roles.map((r) => ROLE_LABELS[r]).join(', ')}</td>
            <td className="max-w-xs text-xs">{u.capabilities.filter((c) => c.status === 'ACTIVE').map((c) => c.label).join(', ') || '—'}{u.capabilities.some((c) => c.status === 'SUSPENDED') && <p className="text-rose-700">Suspended: {u.capabilities.filter((c) => c.status === 'SUSPENDED').map((c) => c.label).join(', ')}</p>}</td>
            <td className="text-xs">{APPLICATION_LABELS[u.application]}</td><td><StatusBadge status={u.status} /></td>
            <td><Button size="sm" variant="secondary" onClick={() => setOpen(u.id)}>Manage</Button></td></tr>)}</tbody></table></div>
      )}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      {open && <AccountModal id={open} onClose={() => { setOpen(null); reload(); }} />}
    </Card>
  );
}

interface Detail {
  user: PublicUser; vendor: { id: string; businessName: string; status: string; statusReason?: string; slug: string } | null; staff: boolean; application: ApplicationStatus; capabilities: CapabilityView[]; canSuspend: boolean;
  counts: { orders: number; sales: number; products: number; constructionRequirements: number };
  activity: { id: string; at: string; action: string; entity: string; by: string }[];
}
function AccountModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { user: me } = useAuth();
  const { data: d, loading, error, reload } = useApi<Detail>(`/admin/accounts/${id}`);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const capability = async (c: CapabilityView) => {
    const suspend = c.status !== 'SUSPENDED';
    const reason = await confirm({ title: `${suspend ? 'Suspend' : 'Restore'}: ${c.label}?`, body: suspend ? 'Only this capability stops. Existing orders and records stay. The person sees your reason.' : 'The person can use it again.', reason: suspend, danger: suspend, confirmLabel: suspend ? 'Suspend' : 'Restore' });
    if (!reason) return;
    if (await act.run(() => api.post(`/admin/accounts/${id}/capabilities`, { capability: c.key, action: suspend ? 'SUSPEND' : 'RESTORE', reason: reason === 'ok' ? '' : reason }))) { toast(suspend ? 'Capability suspended' : 'Capability restored'); reload(); }
  };
  const account = async () => {
    const suspend = d!.user.status !== 'SUSPENDED';
    const reason = await confirm({ title: `${suspend ? 'Suspend' : 'Reactivate'} ${d!.user.name}?`, body: suspend ? 'The person can no longer sign in. Their records stay.' : 'The person can sign in again.', reason: suspend, danger: suspend, confirmLabel: suspend ? 'Suspend account' : 'Reactivate' });
    if (!reason) return;
    if (await act.run(() => api.post(`/admin/users/${id}/status`, { status: suspend ? 'SUSPENDED' : 'ACTIVE', reason: reason === 'ok' ? undefined : reason }))) { toast('Account updated'); reload(); }
  };
  return (
    <>
      <Modal open onClose={onClose} title={d?.user.name ?? 'Account'} wide>
        <ErrorBox message={error ?? act.error} onRetry={reload} />
        {loading && !d ? <Skeleton as="lines" n={8} /> : d && <div className="space-y-5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p>{d.user.email}{d.user.phone ? ` · ${d.user.phone}` : ''}</p><p className="text-xs text-slate-500">{d.user.roles.map((r) => ROLE_LABELS[r]).join(', ')} · joined {date(d.user.createdAt)}{d.vendor ? ` · ${d.vendor.businessName}${d.staff ? ' (staff)' : ''}` : ''}</p></div>
            <span className="flex items-center gap-2"><StatusBadge status={d.user.status} />{id !== me?.id && (d.user.status === 'PENDING' || d.user.status === 'REJECTED' ? <Link to={`/admin/users?status=${d.user.status}`} className="text-xs font-semibold text-brand-700">Review sign-up</Link> : <Button size="sm" variant={d.user.status === 'SUSPENDED' ? 'primary' : 'danger'} onClick={account}>{d.user.status === 'SUSPENDED' ? 'Reactivate account' : 'Suspend account'}</Button>)}<Link to="/admin/users" className="text-xs font-semibold text-brand-700">Change roles</Link></span>
          </div>
          <p className="text-slate-600">{d.counts.orders} orders placed · {d.counts.sales} orders received · {d.counts.products} products · {d.counts.constructionRequirements} construction requirements</p>
          <section><h4 className="label">Capabilities</h4>
            <ul className="divide-y">{d.capabilities.map((c) => <li key={c.key} className="flex flex-wrap items-center justify-between gap-2 py-2"><span><b className="text-navy-900">{c.label}</b><span className="block text-xs text-slate-500">{c.reason ?? c.hint}</span></span><span className="flex items-center gap-2"><CapabilityBadge status={c.status} />{d.canSuspend && (c.status === 'ACTIVE' || c.status === 'SUSPENDED') && <Button size="sm" variant="secondary" busy={act.busy} onClick={() => capability(c)}>{c.status === 'SUSPENDED' ? 'Restore' : 'Suspend'}</Button>}</span></li>)}</ul>
            {!d.canSuspend && <p className="mt-2 text-xs text-slate-500">Administrator accounts and your own account are managed through roles.</p>}
          </section>
          <section><h4 className="label">Activity and audit history</h4>
            {d.activity.length ? <ul className="max-h-64 divide-y overflow-y-auto text-xs">{d.activity.map((a) => <li key={a.id} className="flex justify-between gap-3 py-1.5"><span><b>{a.action}</b> · {a.entity} · {a.by}</span><span className="shrink-0 text-slate-500">{dateTime(a.at)}</span></li>)}</ul> : <p className="text-slate-500">No recorded activity.</p>}
          </section>
        </div>}
      </Modal>
      {dialog}
    </>
  );
}

// ── Applications ─────────────────────────────────────────
interface SellerApp { vendorId: string; businessName: string; status: ApplicationStatus; vendorStatus: string; reason?: string; updatedAt: string; owner: { id: string; name: string; email: string } | null; registrationNumber: string; panVat?: string; district?: string; documents: { id: string; type: string; fileId: string; fileName: string }[] }
interface BuildApp { vendorId: string; businessName: string; sellerStatus: ApplicationStatus; verification: string; note?: string; services: ServiceGroup[]; districts: string[]; updatedAt: string; owner: { name: string; email: string } | null }
const SELLER_NEXT: Record<string, string[]> = { SUBMITTED: ['UNDER_REVIEW', 'VERIFIED', 'DOCUMENTS_REQUESTED', 'REJECTED'], UNDER_REVIEW: ['VERIFIED', 'DOCUMENTS_REQUESTED', 'REJECTED'], DOCUMENTS_REQUESTED: ['REJECTED'], VERIFIED: ['SUSPENDED'], SUSPENDED: ['VERIFIED'] };
const BUILD_NEXT: Record<string, string[]> = { PENDING: ['VERIFIED', 'REJECTED'], VERIFIED: ['SUSPENDED'], SUSPENDED: ['VERIFIED'], REJECTED: ['VERIFIED'] };
const ACTION: Record<string, string> = { UNDER_REVIEW: 'Start review', VERIFIED: 'Approve', DOCUMENTS_REQUESTED: 'Request documents', REJECTED: 'Reject', SUSPENDED: 'Suspend' };
function Applications() {
  const { data, loading, error, reload } = useApi<{ sellers: SellerApp[]; construction: BuildApp[] }>('/admin/applications');
  const [all, setAll] = useState(false);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  if (loading && !data) return <Skeleton as="form" />;
  const sellers = (data?.sellers ?? []).filter((s) => all || ['SUBMITTED', 'UNDER_REVIEW', 'ADDITIONAL_DOCUMENTS_REQUIRED'].includes(s.status));
  const builds = (data?.construction ?? []).filter((s) => all || s.verification === 'PENDING');
  const decide = async (name: string, next: string, send: (reason?: string) => Promise<unknown>) => {
    const need = ['REJECTED', 'SUSPENDED', 'DOCUMENTS_REQUESTED'].includes(next);
    const reason = await confirm({ title: `${ACTION[next]}: ${name}?`, body: next === 'DOCUMENTS_REQUESTED' ? 'List the documents that are missing or unclear.' : 'The applicant is notified.', reason: need, danger: next === 'REJECTED' || next === 'SUSPENDED', confirmLabel: ACTION[next] });
    if (!reason) return;
    if (await act.run(() => send(reason === 'ok' ? undefined : reason))) { toast('Saved'); reload(); }
  };
  const buttons = (status: string, list: string[] | undefined, run: (n: string) => void) => <div className="flex flex-wrap gap-1">{list?.map((n) => <Button key={n} size="sm" variant={n === 'VERIFIED' ? 'primary' : 'secondary'} onClick={() => run(n)}>{n === 'VERIFIED' && status === 'SUSPENDED' ? 'Restore' : ACTION[n]}</Button>)}</div>;
  return (
    <div className="space-y-6">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Show decided applications too</label>
      <ErrorBox message={error ?? act.error} onRetry={reload} />
      <Card title={`Seller applications (${sellers.length})`}>
        {!sellers.length ? <Empty title="No seller applications waiting" /> : <div className="overflow-x-auto"><table className="table-base min-w-[760px]"><thead><tr><th>Business</th><th>Registration</th><th>Documents</th><th>Status</th><th>Decision</th></tr></thead>
          <tbody>{sellers.map((s) => <tr key={s.vendorId}><td><b className="text-navy-900">{s.businessName}</b><p className="text-xs text-slate-500">{s.owner?.name} · {s.owner?.email}{s.district ? ` · ${s.district}` : ''}</p></td><td className="text-xs">{s.registrationNumber}<br />PAN/VAT {s.panVat || '—'}</td>
            <td className="text-xs">{s.documents.length ? s.documents.map((d) => <button key={d.id} className="block text-brand-700 hover:underline" onClick={() => act.run(() => download(`/files/${d.fileId}`, d.fileName))}>{d.type}</button>) : 'None'}</td>
            <td><Badge color={s.status === 'APPROVED' ? 'green' : ['REJECTED', 'SUSPENDED'].includes(s.status) ? 'red' : 'amber'}>{APPLICATION_LABELS[s.status]}</Badge>{s.reason && <p className="max-w-[200px] text-xs text-slate-500">{s.reason}</p>}<p className="text-xs text-slate-500">{date(s.updatedAt)}</p></td>
            <td>{buttons(s.vendorStatus, SELLER_NEXT[s.vendorStatus], (n) => decide(s.businessName, n, (reason) => api.post(`/vendors/${s.vendorId}/status`, { status: n, reason })))}</td></tr>)}</tbody></table></div>}
      </Card>
      <Card title={`Construction vendors, engineers and contractors (${builds.length})`}>
        {!builds.length ? <Empty title="No construction applications waiting" /> : <div className="overflow-x-auto"><table className="table-base min-w-[760px]"><thead><tr><th>Business</th><th>Services</th><th>Districts</th><th>Status</th><th>Decision</th></tr></thead>
          <tbody>{builds.map((b) => <tr key={b.vendorId}><td><b className="text-navy-900">{b.businessName}</b><p className="text-xs text-slate-500">{b.owner?.name}</p>{b.sellerStatus !== 'APPROVED' && <p className="text-xs text-amber-700">Seller application: {APPLICATION_LABELS[b.sellerStatus].toLowerCase()}</p>}</td><td className="text-xs">{b.services.map((g) => SERVICE_GROUP_LABELS[g]).join(', ')}</td><td className="text-xs">{b.districts.join(', ')}</td><td><StatusBadge status={b.verification} />{b.note && <p className="max-w-[200px] text-xs text-slate-500">{b.note}</p>}</td>
            <td>{buttons(b.verification, BUILD_NEXT[b.verification], (n) => decide(b.businessName, n, (note) => api.post(`/admin/construction/vendors/${b.vendorId}/verification`, { verification: n, note: note ?? '' })))}</td></tr>)}</tbody></table></div>}
      </Card>
      {dialog}
    </div>
  );
}

// ── Control settings ─────────────────────────────────────
function Control({ tab }: { tab: 'modules' | 'dashboards' | 'recommendations' }) {
  const { can, reloadAccount } = useAuth();
  const { data, error, reload } = useApi<{ control: AccountControl; roles: Record<ModuleKey, Role[]> }>('/admin/account-control');
  const [c, setC] = useState<AccountControl | null>(null);
  const act = useAction();
  const toast = useToast();
  useEffect(() => { if (data) setC(data.control); }, [data]);
  if (!data || !c) return error ? <ErrorBox message={error} onRetry={reload} /> : <Skeleton as="form" />;
  const locked = !can('feature:manage');
  const flip = (list: string[], key: string) => (list.includes(key) ? list.filter((x) => x !== key) : [...list, key]);
  const check = (on: boolean, text: string, change: () => void, always = false) => <label key={text} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" checked={on} disabled={locked || always} onChange={change} />{text}{always && <span className="text-xs text-slate-500">(always on)</span>}</label>;
  const features = (title: string, list: DashboardFeature[], k: 'buyerOff' | 'sellerOff') => <Card title={title}><div className="grid sm:grid-cols-2">{list.map((f) => check(!c[k].includes(f.key), f.label, () => setC({ ...c, [k]: flip(c[k], f.key) }), f.locked))}</div></Card>;
  const rec = c.recommendations;
  const recs = (title: string, on: 'buyer' | 'seller', k: 'buyerSectionsOff' | 'sellerSectionsOff', sections: Record<string, string>) => <Card title={title}>
    {check(rec[on], `Show recommendations to ${on}s`, () => setC({ ...c, recommendations: { ...rec, [on]: !rec[on] } }))}
    <div className="mt-2 border-t pt-2">{Object.entries(sections).map(([key, text]) => check(!rec[k].includes(key), text, () => setC({ ...c, recommendations: { ...rec, [k]: flip(rec[k], key) } })))}</div>
  </Card>;
  const rule = (m: ModuleKey, p: Partial<AccountControl['modules'][ModuleKey]>) => setC({ ...c, modules: { ...c.modules, [m]: { ...c.modules[m], ...p } } });
  const dirty = JSON.stringify(c) !== JSON.stringify(data.control);
  return (
    <div className="space-y-6">
      {locked && <Notice>Only a Super Admin can change these settings.</Notice>}
      {tab === 'modules' && <>
        <Notice>These rules are enforced by the server on every request. Administrators always keep access.</Notice>
        {MODULES.map((m) => <Card key={m} title={MODULE_INFO[m].label}>
          <p className="mb-2 text-sm text-slate-600">{MODULE_INFO[m].hint}</p>
          {check(c.modules[m].enabled, 'Module is on', () => rule(m, { enabled: !c.modules[m].enabled }))}
          <p className="label mt-3">Roles that may use it</p>
          <div className="flex flex-wrap gap-x-6">{data.roles[m].map((r) => check(!c.modules[m].blockedRoles.includes(r), ROLE_LABELS[r], () => rule(m, { blockedRoles: flip(c.modules[m].blockedRoles, r) as Role[] })))}</div>
        </Card>)}
      </>}
      {tab === 'dashboards' && <>
        <Notice>Sections that are off disappear from the menu and their pages do not open. To stop an action completely, use Modules & roles. Category visibility, order and images are under <Link to="/admin/catalog" className="font-semibold underline">Categories</Link>.</Notice>
        <div className="grid gap-6 xl:grid-cols-2">{features('Buyer dashboard', BUYER_FEATURES, 'buyerOff')}{features('Seller dashboard', SELLER_FEATURES, 'sellerOff')}</div>
      </>}
      {tab === 'recommendations' && <div className="grid gap-6 xl:grid-cols-2">{recs('Buyer recommendations', 'buyer', 'buyerSectionsOff', BUYER_SECTIONS)}{recs('Seller recommendations', 'seller', 'sellerSectionsOff', SELLER_SECTIONS)}</div>}
      <ErrorBox message={act.error} />
      {!locked && <div className="card sticky bottom-4 z-10 flex items-center gap-3 p-3"><Button disabled={!dirty} busy={act.busy} onClick={async () => { if (await act.run(() => api.put('/admin/account-control', c))) { toast('Settings saved'); reload(); reloadAccount(); } }}>Save changes</Button>{dirty && <Button variant="secondary" onClick={() => setC(data.control)}>Discard</Button>}</div>}
    </div>
  );
}
